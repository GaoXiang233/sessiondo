import { clearAllData, getConversation, listConversations, listMessages, putMessages, upsertConversation } from "../db/sessiondoDb";
import { normalizeForId, stableId } from "../shared/hash";
import type { CaptureSnapshot, ConversationRecord, MessageRecord, RuntimeMessage } from "../shared/types";

function now(): number {
  return Date.now();
}

async function readChatGptTokenViaScripting(tabId: number): Promise<{ token: string | null; origin: string } | null> {
  try {
    if (!chrome.scripting?.executeScript) return null;
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      func: async () => {
        const origin = location.origin;
        const remixToken =
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (window as any)?.__remixContext?.state?.loaderData?.root?.clientBootstrap?.session?.accessToken ?? null;
        if (typeof remixToken === "string" && remixToken.length > 20) return { token: remixToken, origin };

        try {
          const resp = await fetch("/api/auth/session", { credentials: "include" });
          if (!resp.ok) return { token: null, origin };
          const data = (await resp.json()) as unknown;
          const token = data && typeof data === "object" && data !== null && "accessToken" in data ? (data as any).accessToken : null;
          return { token: typeof token === "string" && token.length > 20 ? token : null, origin };
        } catch {
          return { token: null, origin };
        }
      }
    });
    const first = Array.isArray(results) ? results[0]?.result : null;
    if (!first || typeof first !== "object") return null;
    const rec = first as { token?: unknown; origin?: unknown };
    const origin = typeof rec.origin === "string" && rec.origin.startsWith("http") ? rec.origin : "";
    if (!origin) return null;
    const token = typeof rec.token === "string" && rec.token.length > 20 ? rec.token : null;
    return { token, origin };
  } catch {
    return null;
  }
}

function toConversationId(snapshot: CaptureSnapshot): string {
  const normalizedTitle = normalizeForId(snapshot.title || "未命名对话");
  const normalizedUrl = normalizeForId(snapshot.sourceUrl || "");
  return stableId("c", [snapshot.platform, normalizedTitle, normalizedUrl]);
}

function toMessageId(conversationId: string, message: { role: string; createdAt: number }): string {
  // 注意：不要把 content 放进 ID，避免流式更新导致重复插入；同一 createdAt/role 的消息应覆盖更新 content。
  return stableId("m", [conversationId, message.role, String(message.createdAt)]);
}

function normalizePreviewText(input: string): string {
  const normalized = input.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\s+/g, " ").trim();
  return normalized;
}

function pickPreview(messages: Array<{ role: string; content: string }>): { role: string; preview: string } | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (!m || !m.content) continue;
    if (String(m.role).toLowerCase() === "assistant") {
      return { role: m.role, preview: m.content };
    }
  }
  const last = messages[messages.length - 1];
  if (!last || !last.content) return null;
  return { role: last.role, preview: last.content };
}

function toPreviewText(messages: CaptureSnapshot["messages"]): { role: string; preview: string } | null {
  const picked = pickPreview(messages.map((m) => ({ role: m.role, content: m.content })));
  if (!picked) return null;
  const normalized = normalizePreviewText(picked.preview);
  if (!normalized) return null;
  return { role: picked.role, preview: normalized.length > 180 ? `${normalized.slice(0, 180)}…` : normalized };
}

function resolveConversationCreatedAt(existing: ConversationRecord | undefined, snapshot: CaptureSnapshot): number {
  if (existing?.createdAt) return existing.createdAt;

  const candidate = snapshot.messages[0]?.createdAt;
  // 防止 content script 用“序号”当 createdAt 导致显示为 1970 年
  const MIN_REASONABLE_TIMESTAMP = 946684800000; // 2000-01-01
  if (typeof candidate === "number" && Number.isFinite(candidate) && candidate >= MIN_REASONABLE_TIMESTAMP) {
    return candidate;
  }
  return snapshot.capturedAt ?? now();
}

async function ingestSnapshot(
  snapshot: CaptureSnapshot
): Promise<{ conversationId: string; inserted: number; updated: number; metaChanged: boolean; changed: boolean }> {
  const conversationId = toConversationId(snapshot);

  const existing = await getConversation(conversationId);
  const createdAt = resolveConversationCreatedAt(existing, snapshot);

  const existingMessages = await listMessages(conversationId);
  const existingById = new Map(existingMessages.map((m) => [m.id, m] as const));

  const toUpsert: MessageRecord[] = [];
  let inserted = 0;
  let updated = 0;
  for (const m of snapshot.messages) {
    const id = toMessageId(conversationId, m);
    const prev = existingById.get(id);
    if (!prev) {
      inserted += 1;
    } else if (prev.content !== m.content || prev.role !== m.role) {
      updated += 1;
    } else {
      continue;
    }
    toUpsert.push({
      id,
      conversationId,
      role: m.role,
      content: m.content,
      createdAt: m.createdAt
    });
  }

  if (toUpsert.length > 0) {
    await putMessages(toUpsert);
  }

  const nextTitle = snapshot.title || existing?.title || "未命名对话";
  const nextSourceUrl = snapshot.sourceUrl || existing?.sourceUrl || "";
  const metaChanged = Boolean(existing && (existing.title !== nextTitle || existing.sourceUrl !== nextSourceUrl));
  const changed = !existing || metaChanged || inserted > 0 || updated > 0;
  const preview = toPreviewText(snapshot.messages);

  const conversation: ConversationRecord = {
    id: conversationId,
    platform: snapshot.platform,
    title: nextTitle,
    sourceUrl: nextSourceUrl,
    createdAt,
    // 关键：只有在“真实变化”时才更新时间，避免列表抖动与 UI 闪烁
    updatedAt: changed ? snapshot.capturedAt ?? now() : existing?.updatedAt ?? snapshot.capturedAt ?? now(),
    messageCount: snapshot.messages.length || existing?.messageCount || 0,
    lastMessagePreview: preview?.preview ?? existing?.lastMessagePreview ?? "",
    lastMessageRole: (preview?.role as ConversationRecord["lastMessageRole"]) ?? existing?.lastMessageRole ?? "system",
    isFavorite: existing?.isFavorite ?? false,
    note: existing?.note ?? "",
    tagIds: existing?.tagIds ?? []
  };

  if (changed) {
    await upsertConversation(conversation);
  }

  return { conversationId, inserted, updated, metaChanged, changed };
}

chrome.runtime.onMessage.addListener((message: RuntimeMessage, sender, sendResponse) => {
  (async () => {
    if (!message || typeof message !== "object") return;

    if (message.type === "PING") {
      sendResponse({ ok: true, now: now() });
      return;
    }

    if (message.type === "OPEN_PANEL") {
      const windowId = sender?.tab?.windowId;
      if (typeof windowId !== "number") {
        sendResponse({ ok: false, error: "无法获取 windowId" });
        return;
      }
      try {
        await chrome.sidePanel?.open?.({ windowId });
        sendResponse({ ok: true });
      } catch (e) {
        try {
          await chrome.runtime.openOptionsPage();
          sendResponse({ ok: true, fallback: "options", error: e instanceof Error ? e.message : String(e) });
        } catch (e2) {
          sendResponse({ ok: false, error: e2 instanceof Error ? e2.message : String(e2) });
        }
      }
      return;
    }

    if (message.type === "GET_CHATGPT_TOKEN") {
      const tabId = sender?.tab?.id;
      if (typeof tabId !== "number") {
        sendResponse({ ok: false, error: "无法获取 tabId" });
        return;
      }
      const rec = await readChatGptTokenViaScripting(tabId);
      if (!rec || !rec.token) {
        sendResponse({ ok: false, error: "未读取到 ChatGPT 授权（请确认已登录并刷新页面）" });
        return;
      }
      sendResponse({ ok: true, token: rec.token, origin: rec.origin });
      return;
    }

    if (message.type === "CAPTURE_SNAPSHOT") {
      const result = await ingestSnapshot(message.payload);
      sendResponse({ ok: true, result });
      if (result.changed) {
        try {
          await chrome.runtime.sendMessage({ type: "DB_UPDATED", conversationId: result.conversationId, result });
        } catch {
          // ignore
        }
      }
      return;
    }
  })().catch((err) => {
    sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
  });
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  console.log("[sessiondo] 已安装/更新");
  try {
    chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true });
  } catch {
    // ignore
  }
});

// 兼容兜底：若浏览器未开启 openPanelOnActionClick，点击扩展图标时手动打开侧边栏。
chrome.action?.onClicked?.addListener?.((tab) => {
  const windowId = tab?.windowId;
  if (typeof windowId !== "number") return;
  try {
    void chrome.sidePanel?.open?.({ windowId });
  } catch {
    // ignore
  }
});

chrome.runtime.onMessageExternal?.addListener?.(() => {});

// 方便在 Service Worker 控制台手动清库（不对 UI 暴露）
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).SESSIONDO_DEBUG = { listConversations, listMessages, clearAllData };
