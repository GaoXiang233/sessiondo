import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY, getSettings } from "../shared/settings";
import { parseChatGptConversation } from "../platforms/chatgpt";
import { parseClaudeConversation } from "../platforms/claude";
import { parseDeepSeekConversation } from "../platforms/deepseek";
import { parseGeminiConversation } from "../platforms/gemini";
import { CHATGPT_CLOUD_TOKEN_STORAGE_KEY, type ChatGptCloudTokenRecord } from "../shared/chatgptCloud";
import type { CaptureSnapshot, MessageRole, Platform, RuntimeMessage } from "../shared/types";

const BADGE_ID = "sessiondo-badge";
const LEGACY_BADGE_ID = "chat-memo-badge";

function detectPlatform(): Platform | null {
  const host = location.hostname;
  if (host === "chatgpt.com" || host.endsWith(".chatgpt.com")) return "chatgpt";
  if (host === "chat.openai.com" || host.endsWith(".chat.openai.com")) return "chatgpt";
  if (host === "claude.ai" || host.endsWith(".claude.ai")) return "claude";
  if (host === "gemini.google.com") return "gemini";
  if (host === "chat.deepseek.com") return "deepseek";
  return null;
}

function setBadgeText(root: HTMLElement, subText: string) {
  const sub = root.querySelector<HTMLElement>("[data-sub]");
  if (!sub) return;
  if (sub.textContent === subText) return;
  sub.textContent = subText;
}

function getOrCreateBadge(): HTMLButtonElement {
  const existing = document.getElementById(BADGE_ID) as HTMLButtonElement | null;
  if (existing) return existing;

  const legacy = document.getElementById(LEGACY_BADGE_ID) as HTMLButtonElement | null;
  if (legacy) {
    legacy.id = BADGE_ID;
    return legacy;
  }

  const root = document.createElement("button");
  root.id = BADGE_ID;
  root.type = "button";
  root.style.position = "fixed";
  root.style.top = "12px";
  root.style.right = "12px";
  root.style.zIndex = "2147483647";
  root.style.padding = "8px 10px";
  root.style.background = "rgba(0,0,0,0.75)";
  root.style.color = "#fff";
  root.style.fontSize = "12px";
  root.style.borderRadius = "999px";
  root.style.backdropFilter = "blur(6px)";
  root.style.fontFamily = "system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif";
  root.style.border = "1px solid rgba(255,255,255,0.18)";
  root.style.cursor = "pointer";
  root.style.display = "flex";
  root.style.alignItems = "center";
  root.style.gap = "8px";
  root.style.boxShadow = "0 10px 30px rgba(0,0,0,0.25)";

  root.innerHTML = `
    <span style="display:inline-flex;align-items:center;gap:6px">
      <span style="width:8px;height:8px;border-radius:999px;background:#2ed573;display:inline-block"></span>
      <span style="font-weight:700">sessiondo</span>
    </span>
    <span data-sub style="opacity:0.85">点击打开</span>
  `;

  root.addEventListener("click", async () => {
    try {
      const msg: RuntimeMessage = { type: "OPEN_PANEL" };
      await chrome.runtime.sendMessage(msg);
    } catch {
      // ignore
    }
  });

  document.documentElement.appendChild(root);
  return root;
}

function removeBadge() {
  document.getElementById(BADGE_ID)?.remove();
  document.getElementById(LEGACY_BADGE_ID)?.remove();
}

let lastTokenSyncAt = 0;
let tokenSyncInFlight: Promise<void> | null = null;

async function requestChatGptAccessToken(): Promise<{ token: string | null; origin: string | null }> {
  try {
    const msg: RuntimeMessage = { type: "GET_CHATGPT_TOKEN" };
    const resp = (await chrome.runtime.sendMessage(msg)) as unknown;
    if (!resp || typeof resp !== "object") return { token: null, origin: null };
    const obj = resp as { ok?: boolean; token?: unknown; origin?: unknown };
    if (!obj.ok) return { token: null, origin: null };
    const token = typeof obj.token === "string" && obj.token.length > 20 ? obj.token : null;
    const origin = typeof obj.origin === "string" && obj.origin.startsWith("http") ? obj.origin : null;
    return { token, origin };
  } catch {
    return { token: null, origin: null };
  }
}

async function syncChatGptAccessTokenIfNeeded(force: boolean = false) {
  const nowMs = Date.now();
  if (!force && nowMs - lastTokenSyncAt < 30_000) return;
  if (tokenSyncInFlight) return;

  tokenSyncInFlight = (async () => {
    try {
      lastTokenSyncAt = nowMs;
      const { token, origin } = await requestChatGptAccessToken();
      if (!token || !origin) return;
      const record: ChatGptCloudTokenRecord = { token, capturedAt: Date.now(), origin };
      await chrome.storage.local.set({ [CHATGPT_CLOUD_TOKEN_STORAGE_KEY]: record });
    } catch {
      // ignore
    }
  })();

  try {
    await tokenSyncInFlight;
  } finally {
    tokenSyncInFlight = null;
  }
}

function extractFallbackMessages(): Array<{ role: MessageRole; content: string; createdAt: number }> {
  // 不做“页面标题”兜底写入，避免把非对话页面也记录到本地库
  return [];
}

function extractPlatformSnapshot(platform: Platform): { title: string; messages: Array<{ role: MessageRole; content: string; createdAt: number }> } {
  if (platform === "chatgpt") {
    const parsed = parseChatGptConversation(document);
    if (parsed) {
      return { title: parsed.title || "未命名对话", messages: parsed.messages };
    }
  }
  if (platform === "claude") {
    const parsed = parseClaudeConversation(document);
    if (parsed) {
      return { title: parsed.title || "未命名对话", messages: parsed.messages };
    }
  }
  if (platform === "gemini") {
    const parsed = parseGeminiConversation(document);
    if (parsed) {
      return { title: parsed.title || "未命名对话", messages: parsed.messages };
    }
  }
  if (platform === "deepseek") {
    const parsed = parseDeepSeekConversation(document);
    if (parsed) {
      return { title: parsed.title || "未命名对话", messages: parsed.messages };
    }
  }
  return { title: document.title || "未命名对话", messages: extractFallbackMessages() };
}

type ExtractedSnapshot = { title: string; messages: Array<{ role: MessageRole; content: string; createdAt: number }> };

async function sendSnapshot(platform: Platform, extracted?: ExtractedSnapshot) {
  const used = extracted ?? extractPlatformSnapshot(platform);
  const snapshot: CaptureSnapshot = {
    platform,
    sourceUrl: location.href,
    title: used.title,
    capturedAt: Date.now(),
    messages: used.messages
  };
  const msg: RuntimeMessage = { type: "CAPTURE_SNAPSHOT", payload: snapshot };
  try {
    const resp = (await chrome.runtime.sendMessage(msg)) as unknown;
    const ok = Boolean(resp && typeof resp === "object" && (resp as { ok?: boolean }).ok);
    if (!ok) return { ok: false, changed: false, inserted: 0, updated: 0 };
    const result = (resp as { result?: { inserted?: number; updated?: number; changed?: boolean } }).result;
    return {
      ok: true,
      changed: Boolean(result?.changed),
      inserted: Number(result?.inserted || 0),
      updated: Number(result?.updated || 0)
    };
  } catch {
    return { ok: false, changed: false, inserted: 0, updated: 0 };
  }
}

const platform = detectPlatform();
if (!platform) {
  // not supported
} else {
  const activePlatform: Platform = platform;
  let didShowError = false;
  let scheduledTimer: number | null = null;
  let lastCaptureAt = 0;

  async function applyCurrentSettings() {
    const settings = await getSettings();
    if (activePlatform === "chatgpt" && settings.enabledPlatforms.chatgpt) {
      void syncChatGptAccessTokenIfNeeded();
    }
    const enabledBySettings = settings.autoCaptureEnabled && settings.enabledPlatforms[activePlatform];

    if (!enabledBySettings) {
      removeBadge();
      return;
    }

    const badge = settings.floatingBadgeEnabled ? getOrCreateBadge() : null;
    if (!settings.floatingBadgeEnabled) removeBadge();

    const nowMs = Date.now();
    if (nowMs - lastCaptureAt < 1500) return;
    lastCaptureAt = nowMs;

    const extracted = extractPlatformSnapshot(activePlatform);
    if (!extracted.messages || extracted.messages.length === 0) {
      // 没有检测到可保存的对话内容时，不写库
      if (badge) setBadgeText(badge, "未检测到对话 · 点击打开");
      return;
    }

    const result = await sendSnapshot(activePlatform, extracted);
    if (badge && result.ok) {
      didShowError = false;
      setBadgeText(badge, "已记录 · 点击打开");
    } else if (badge && !didShowError) {
      didShowError = true;
      setBadgeText(badge, "记录失败（检查权限）");
    }
  }

  void applyCurrentSettings();

  // MVP：统一增量触发（DOM 更新后延迟再采集一次），避免频繁写库
  const observer = new MutationObserver(() => {
    if (scheduledTimer != null) window.clearTimeout(scheduledTimer);
    scheduledTimer = window.setTimeout(() => void applyCurrentSettings(), 2000);
  });
  observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    if (!changes[SETTINGS_STORAGE_KEY]) return;
    void applyCurrentSettings();
  });

  // 若从未写入过设置，初始化默认值，避免 UI 读取到空值
  void (async () => {
    const current = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
    if (current[SETTINGS_STORAGE_KEY] == null) {
      await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: DEFAULT_SETTINGS });
    }
  })();
}
