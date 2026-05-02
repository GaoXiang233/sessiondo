import {
  clearAllData,
  createTag,
  deleteTag,
  deleteConversations,
  getConversation,
  listConversations,
  listMessages,
  listTags,
  patchConversation,
  putMessages,
  renameTag,
  upsertConversation
} from "../db/sessiondoDb";
import JSZip from "jszip";
import type { BulkExportFormat } from "../shared/bulkExport";
import { addConversationExportToZip, createBulkExportZip, makeBulkExportZipFileName } from "../shared/bulkExport";
import { CHATGPT_CLOUD_TOKEN_STORAGE_KEY, type ChatGptCloudTokenRecord } from "../shared/chatgptCloud";
import { chatGptConversationToRecords, type ChatGptConversationRaw } from "../shared/chatgptTransform";
import {
  conversationToJson,
  conversationToMarkdown,
  conversationToText,
  formatToContent,
  formatToMimeType,
  makeExportFileName
} from "../shared/export";
import { normalizeForId, stableId } from "../shared/hash";
import { matchConversation, normalizeForSearch } from "../shared/search";
import { applyTheme, getSettings, setupThemeListener, updateSettings } from "../shared/settings";
import type { ExportFormat, SortDirection, SortField, ThemeMode, FilterType } from "../shared/settings";
import type { ConversationRecord, MessageRecord, Platform, TagRecord } from "../shared/types";

const ui = {
  tabConversations: document.getElementById("tab-conversations") as HTMLButtonElement,
  tabSettings: document.getElementById("tab-settings") as HTMLButtonElement,
  viewConversations: document.getElementById("view-conversations") as HTMLDivElement,
  viewSettings: document.getElementById("view-settings") as HTMLDivElement,
  list: document.getElementById("list") as HTMLDivElement,
  detail: document.getElementById("detail") as HTMLDivElement,
  status: document.getElementById("status") as HTMLDivElement,
  btnBack: document.getElementById("btn-back") as HTMLButtonElement,
  statTotal: document.getElementById("stat-total") as HTMLSpanElement,
  statToday: document.getElementById("stat-today") as HTMLSpanElement,
  sourceLocal: document.getElementById("source-local") as HTMLButtonElement,
  sourceChatgptCloud: document.getElementById("source-chatgpt-cloud") as HTMLButtonElement,
  sourceChatgptRefresh: document.getElementById("source-chatgpt-refresh") as HTMLButtonElement,
  cloudHint: document.getElementById("cloud-hint") as HTMLDivElement,
  search: document.getElementById("search") as HTMLInputElement,
  bulk: document.getElementById("bulk") as HTMLDivElement,
  bulkCount: document.getElementById("bulk-count") as HTMLSpanElement,
  bulkSelectAll: document.getElementById("bulk-select-all") as HTMLButtonElement,
  bulkClear: document.getElementById("bulk-clear") as HTMLButtonElement,
  bulkDelete: document.getElementById("bulk-delete") as HTMLButtonElement,
  bulkExportMd: document.getElementById("bulk-export-md") as HTMLButtonElement,
  bulkExportJson: document.getElementById("bulk-export-json") as HTMLButtonElement,
  bulkExportTxt: document.getElementById("bulk-export-txt") as HTMLButtonElement,
  btnRefresh: document.getElementById("btn-refresh") as HTMLButtonElement,
  btnSeed: document.getElementById("btn-seed") as HTMLButtonElement,
  btnClear: document.getElementById("btn-clear") as HTMLButtonElement,
  setAutoCapture: document.getElementById("set-auto-capture") as HTMLInputElement,
  setFloatingBadge: document.getElementById("set-floating-badge") as HTMLInputElement,
  setExportFormat: document.getElementById("set-export-format") as HTMLSelectElement,
  platforms: document.getElementById("platforms") as HTMLDivElement,
  tagNewName: document.getElementById("tag-new-name") as HTMLInputElement,
  btnTagAdd: document.getElementById("tag-add") as HTMLButtonElement,
  tagList: document.getElementById("tag-list") as HTMLDivElement,
  btnTheme: document.getElementById("btn-theme") as HTMLButtonElement,
  themeMenu: document.getElementById("theme-menu") as HTMLDivElement,
  themeIcon: document.getElementById("theme-icon") as HTMLSpanElement,
  sortSelect: document.getElementById("sort-select") as HTMLSelectElement,
  sortDirToggle: document.getElementById("sort-dir-toggle") as HTMLButtonElement,
  toastContainer: document.getElementById("toast-container") as HTMLDivElement,
  setTheme: document.getElementById("set-theme") as HTMLSelectElement,
  setFilenamePattern: document.getElementById("set-filename-pattern") as HTMLSelectElement,
  customFilenameRow: document.getElementById("custom-filename-row") as HTMLDivElement,
  customFilenamePattern: document.getElementById("custom-filename-pattern") as HTMLInputElement
};

function setStatus(text: string) {
  ui.status.textContent = text;
}

const LOG_PREFIX = "[sessiondo]";

function logInfo(...args: unknown[]): void {
  console.info(`${LOG_PREFIX} [INFO]`, ...args);
}

function logWarn(...args: unknown[]): void {
  console.warn(`${LOG_PREFIX} [WARN]`, ...args);
}

function logError(...args: unknown[]): void {
  console.error(`${LOG_PREFIX} [ERROR]`, ...args);
}

function formatError(e: unknown): { message: string; stack?: string; details?: string } {
  if (e instanceof Error) {
    return {
      message: e.message,
      stack: e.stack,
      details: `${e.name}: ${e.message}`
    };
  }
  if (typeof e === "string") {
    return { message: e, details: e };
  }
  try {
    return {
      message: String(e),
      details: JSON.stringify(e, null, 2)
    };
  } catch {
    return { message: String(e), details: String(e) };
  }
}

function getChromeLastError(): string | null {
  if (chrome.runtime.lastError) {
    return chrome.runtime.lastError.message ?? "Unknown chrome.runtime.lastError";
  }
  return null;
}

function refreshBulkBar() {
  const count = selectedConversationIds.size;
  const isCloud = dataSource === "chatgpt_cloud";
  ui.bulk.classList.toggle("hidden", count === 0);
  ui.bulkCount.textContent = String(count);
  ui.bulkClear.disabled = count === 0;
  ui.bulkDelete.classList.toggle("hidden", isCloud);
  ui.bulkDelete.disabled = count === 0 || isCloud;
  ui.bulkExportMd.disabled = count === 0;
  ui.bulkExportJson.disabled = count === 0;
  ui.bulkExportTxt.disabled = count === 0;
  ui.bulkSelectAll.disabled = lastVisibleConversationIds.length === 0;
}

let toastTimer: number | null = null;

function showToast(message: string, type: "success" | "error" | "warning" | "info" = "info") {
  if (toastTimer != null) {
    window.clearTimeout(toastTimer);
    toastTimer = null;
  }

  const existing = ui.toastContainer?.querySelector(".toast");
  if (existing) existing.remove();

  if (!ui.toastContainer) return;

  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  const icon = document.createElement("div");
  icon.className = "toast-icon";
  toast.appendChild(icon);
  const text = document.createElement("span");
  text.textContent = message;
  toast.appendChild(text);

  ui.toastContainer.appendChild(toast);

  toastTimer = window.setTimeout(() => {
    toast.style.animation = "toastIn 200ms ease-out reverse";
    window.setTimeout(() => toast.remove(), 200);
  }, 3000);
}

function updateThemeIcon(themeMode: ThemeMode) {
  if (!ui.themeIcon) return;
  if (themeMode === "light") {
    ui.themeIcon.textContent = "☀️";
  } else if (themeMode === "dark") {
    ui.themeIcon.textContent = "🌙";
  } else {
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    ui.themeIcon.textContent = prefersDark ? "🌙" : "☀️";
  }
}

async function setThemeMode(themeMode: ThemeMode) {
  await updateSettings({ themeMode });
  applyTheme(themeMode);
  updateThemeIcon(themeMode);
  if (ui.setTheme) {
    ui.setTheme.value = themeMode;
  }
  showToast(`已切换为${themeMode === "light" ? "浅色" : themeMode === "dark" ? "深色" : "跟随系统"}主题`, "info");
}

function sortConversations(conversations: ConversationRecord[]): ConversationRecord[] {
  return [...conversations].sort((a, b) => {
    let comparison = 0;

    switch (currentSortField) {
      case "updatedAt":
        comparison = (a.updatedAt || 0) - (b.updatedAt || 0);
        break;
      case "createdAt":
        comparison = (a.createdAt || 0) - (b.createdAt || 0);
        break;
      case "title":
        comparison = (a.title || "").localeCompare(b.title || "", "zh-CN");
        break;
      case "messageCount":
        comparison = (a.messageCount || 0) - (b.messageCount || 0);
        break;
    }

    return currentSortDirection === "desc" ? -comparison : comparison;
  });
}

function filterConversations(conversations: ConversationRecord[]): ConversationRecord[] {
  if (currentFilter === "all") return conversations;

  return conversations.filter((c) => {
    if (currentFilter === "favorite") {
      return c.isFavorite;
    }
    return c.platform === currentFilter;
  });
}

function updateSortUI() {
  if (!ui.sortSelect) return;
  const value = `${currentSortField}:${currentSortDirection}`;
  ui.sortSelect.value = value;
}

function parseSortValue(value: string): { field: SortField; direction: SortDirection } {
  const [field, direction] = value.split(":");
  return {
    field: (field as SortField) || "updatedAt",
    direction: (direction as SortDirection) || "desc"
  };
}

function formatTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

let selectedConversationId: string | null = null;
let selectedConversationIds: Set<string> = new Set();
let cachedConversations: ConversationRecord[] = [];
let cachedTags: TagRecord[] = [];
let cachedMessages: Map<string, MessageRecord[]> = new Map();
let listRenderToken = 0;
let listRenderTimer: number | null = null;
let lastVisibleConversationIds: string[] = [];

type DataSource = "local" | "chatgpt_cloud";
let dataSource: DataSource = "local";

type ChatGptCloudConversationItem = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
};

let cachedChatgptCloudConversations: ChatGptCloudConversationItem[] = [];
let chatgptCloudLoading: Promise<void> | null = null;
let chatgptCloudOrigin: string | null = null;

let currentSortField: SortField = "updatedAt";
let currentSortDirection: SortDirection = "desc";
let currentFilter: FilterType = "all";
let currentFilenamePattern: string = "sessiondo_{platform}_{date}_{title}";

function platformLabel(p: Platform): string {
  if (p === "chatgpt") return "ChatGPT";
  if (p === "claude") return "Claude";
  if (p === "gemini") return "Gemini";
  if (p === "deepseek") return "DeepSeek";
  return p;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>\"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[c] ?? c);
}

function safeHttpUrl(input: string): string | null {
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

function safeHostname(input: string): string {
  const url = safeHttpUrl(input);
  if (!url) return "";
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

type ActiveView = "conversations" | "settings";

let activeView: ActiveView = "conversations";

type ConversationsMode = "list" | "detail";
let conversationsMode: ConversationsMode = "list";

function setConversationsMode(mode: ConversationsMode) {
  conversationsMode = mode;
  const showDetail = mode === "detail";
  ui.viewConversations.classList.toggle("show-detail", showDetail);
  ui.btnBack.classList.toggle("hidden", !showDetail);
  if (!showDetail) {
    // 返还滚动焦点给列表
    ui.list.focus?.();
  }
}

function setActiveView(view: ActiveView) {
  activeView = view;
  const isConversations = view === "conversations";
  ui.viewConversations.classList.toggle("hidden", !isConversations);
  ui.viewSettings.classList.toggle("hidden", isConversations);
  ui.tabConversations.classList.toggle("active", isConversations);
  ui.tabSettings.classList.toggle("active", !isConversations);

  // 与标签一致：在设置页不强制刷新对话列表
  if (!isConversations) {
    setConversationsMode("list");
    void refreshSettingsUI();
  }
}

function setDataSource(next: DataSource) {
  if (dataSource === next) return;
  dataSource = next;

  ui.sourceLocal.classList.toggle("active", next === "local");
  ui.sourceChatgptCloud.classList.toggle("active", next === "chatgpt_cloud");
  ui.sourceChatgptRefresh.classList.toggle("hidden", next !== "chatgpt_cloud");
  ui.cloudHint.classList.add("hidden");
  ui.search.placeholder = next === "chatgpt_cloud" ? "搜索云端对话标题…" : "搜索对话标题或内容…";
  setStatus(next === "chatgpt_cloud" ? "切换到 ChatGPT 云端…" : "切换到本地…");

  selectedConversationIds = new Set();
  refreshBulkBar();

  setConversationsMode("list");
  selectedConversationId = null;
  ui.detail.className = "empty";
  ui.detail.textContent = "请选择一个对话。";
  refreshStats();
  scheduleRenderList();

  if (next === "chatgpt_cloud" && cachedChatgptCloudConversations.length === 0) {
    void refreshChatgptCloudList();
  }
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function highlightHtml(text: string, keywordRaw: string): string {
  const kw = keywordRaw.trim();
  if (!kw) return escapeHtml(text);
  const re = new RegExp(`(${escapeRegExp(kw)})`, "ig");
  return text
    .split(re)
    .map((part, idx) => (idx % 2 === 1 ? `<mark>${escapeHtml(part)}</mark>` : escapeHtml(part)))
    .join("");
}

function formatRelativeTime(ms: number): string {
  const diff = Date.now() - ms;
  if (!Number.isFinite(diff)) return formatTime(ms);
  if (diff < 60_000) return "刚刚";
  if (diff < 60 * 60_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 24 * 60 * 60_000) return `${Math.floor(diff / (60 * 60_000))} 小时前`;
  if (diff < 7 * 24 * 60 * 60_000) return `${Math.floor(diff / (24 * 60 * 60_000))} 天前`;
  return formatTime(ms).slice(0, 10);
}

function normalizePreviewText(input: string): string {
  return input.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\s+/g, " ").trim();
}

function pickPreviewFromMessages(messages: MessageRecord[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (!m?.content) continue;
    if (m.role === "assistant") return m.content;
  }
  return messages[messages.length - 1]?.content || "";
}

function toPreviewText(input: string): string {
  const normalized = normalizePreviewText(input);
  if (!normalized) return "";
  return normalized.length > 180 ? `${normalized.slice(0, 180)}…` : normalized;
}

function normalizeEpochMs(input: number): number {
  if (!Number.isFinite(input)) return 0;
  if (input <= 0) return 0;
  if (input < 1e12) return Math.round(input * 1000);
  return Math.round(input);
}

async function getChatgptCloudTokenRecord(): Promise<ChatGptCloudTokenRecord | null> {
  try {
    const stored = (await chrome.storage.local.get(CHATGPT_CLOUD_TOKEN_STORAGE_KEY)) as Record<string, unknown>;
    const raw = stored[CHATGPT_CLOUD_TOKEN_STORAGE_KEY] as unknown;
    if (!raw || typeof raw !== "object") return null;
    const rec = raw as Partial<ChatGptCloudTokenRecord>;
    if (typeof rec.token !== "string" || rec.token.length < 20) return null;
    if (typeof rec.origin !== "string" || !rec.origin.startsWith("http")) return null;
    return { token: rec.token, origin: rec.origin, capturedAt: typeof rec.capturedAt === "number" ? rec.capturedAt : 0 };
  } catch {
    return null;
  }
}

type ChatGptConversationsApiItem = { id: string; title?: string | null; create_time?: number; update_time?: number };
type ChatGptConversationsApiResponse = { items: ChatGptConversationsApiItem[]; total: number | null };

async function fetchChatgptApiJson<T>(origin: string, token: string, pathWithQuery: string): Promise<T> {
  const base = origin.replace(/\/$/, "");
  const url = `${base}${pathWithQuery}`;
  const resp = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      "X-Authorization": `Bearer ${token}`
    }
  });
  if (!resp.ok) {
    if (resp.status === 401 || resp.status === 403) {
      throw new Error(`ChatGPT 授权失效（${resp.status}）：请刷新 chatgpt.com 并确保已登录后重试。`);
    }
    throw new Error(`ChatGPT 请求失败：${resp.status}`);
  }
  return (await resp.json()) as T;
}

async function fetchAllChatgptConversations(origin: string, token: string, maxConversations: number = 5000): Promise<ChatGptCloudConversationItem[]> {
  const limit = 50;
  let offset = 0;
  const result: ChatGptCloudConversationItem[] = [];

  while (result.length < maxConversations) {
    const data = await fetchChatgptApiJson<ChatGptConversationsApiResponse>(
      origin,
      token,
      `/backend-api/conversations?offset=${offset}&limit=${limit}`
    );
    const items = Array.isArray(data?.items) ? data.items : [];
    if (items.length === 0) break;

    for (const item of items) {
      if (!item?.id) continue;
      const title = String(item.title || "未命名对话");
      result.push({
        id: String(item.id),
        title,
        createdAt: normalizeEpochMs(Number(item.create_time || 0)) || 0,
        updatedAt: normalizeEpochMs(Number(item.update_time || 0)) || 0
      });
      if (result.length >= maxConversations) break;
    }

    if (data.total != null && offset + limit >= data.total) break;
    offset += limit;
  }

  return result.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

async function refreshChatgptCloudList(options?: { force?: boolean }) {
  if (chatgptCloudLoading && !options?.force) {
    await chatgptCloudLoading;
    return;
  }

  chatgptCloudLoading = (async () => {
    setStatus("读取 ChatGPT 云端列表…");
    const record = await getChatgptCloudTokenRecord();
    if (!record) {
      cachedChatgptCloudConversations = [];
      chatgptCloudOrigin = null;
      if (dataSource === "chatgpt_cloud") {
        ui.cloudHint.classList.remove("hidden");
        await renderListAsync();
      }
      setStatus("未检测到 ChatGPT 授权：请打开 chatgpt.com 并登录后刷新一次页面。");
      return;
    }

    const origin = record.origin.replace(/\/$/, "");
    const originPattern = `${origin}/*`;
    const granted = await permissionsContains([originPattern]);
    if (!granted) {
      cachedChatgptCloudConversations = [];
      chatgptCloudOrigin = null;
      if (dataSource === "chatgpt_cloud") {
        ui.cloudHint.classList.remove("hidden");
        await renderListAsync();
      }
      setStatus(`未授予 ${safeHostname(origin)} 权限：请到设置页为 ChatGPT 授权后重试。`);
      return;
    }

    ui.cloudHint.classList.add("hidden");
    chatgptCloudOrigin = origin;
    try {
      const items = await fetchAllChatgptConversations(origin, record.token);
      cachedChatgptCloudConversations = items;
      refreshStats();
      if (dataSource === "chatgpt_cloud") {
        await renderListAsync();
        setStatus(`就绪：云端 ${items.length} 个对话`);
      } else {
        setStatus("已加载云端列表");
      }
    } catch (e) {
      cachedChatgptCloudConversations = [];
      chatgptCloudOrigin = origin;
      if (dataSource === "chatgpt_cloud") {
        ui.cloudHint.classList.remove("hidden");
        await renderListAsync();
      }
      setStatus(e instanceof Error ? e.message : String(e));
    }
  })();

  try {
    await chatgptCloudLoading;
  } finally {
    chatgptCloudLoading = null;
  }
}

let summariesHydrating = false;
async function hydrateConversationSummaries() {
  if (summariesHydrating) return;
  if (ui.search.value.trim()) return;
  summariesHydrating = true;
  try {
    let updatedAny = false;
    let hydrated = 0;
    const MAX = 80;

    for (const c of cachedConversations) {
      if (ui.search.value.trim()) break;
      if (hydrated >= MAX) break;

      const needsCount = typeof c.messageCount !== "number" || c.messageCount <= 0;
      const needsPreview = !c.lastMessagePreview;
      if (!needsCount && !needsPreview) continue;

      const msgs = await getMessagesCached(c.id);
      if (needsCount) c.messageCount = msgs.length;
      if (needsPreview) c.lastMessagePreview = toPreviewText(pickPreviewFromMessages(msgs));

      hydrated += 1;
      updatedAny = true;
    }

    if (updatedAny && !ui.search.value.trim()) {
      await renderListAsync();
    }
  } finally {
    summariesHydrating = false;
  }
}

function scheduleRenderList() {
  if (listRenderTimer != null) window.clearTimeout(listRenderTimer);
  listRenderTimer = window.setTimeout(() => {
    listRenderTimer = null;
    void renderListAsync();
  }, 200);
}

async function getMessagesCached(conversationId: string): Promise<MessageRecord[]> {
  const cached = cachedMessages.get(conversationId);
  if (cached) return cached;
  const msgs = await listMessages(conversationId);
  cachedMessages.set(conversationId, msgs);
  return msgs;
}

async function renderChatgptCloudListAsync() {
  const token = ++listRenderToken;
  const keywordRaw = ui.search.value || "";
  const keywordNorm = keywordRaw.trim() ? normalizeForSearch(keywordRaw) : "";

  const items = cachedChatgptCloudConversations.filter((c) => {
    if (token !== listRenderToken) return false;
    if (!keywordNorm) return true;
    return normalizeForSearch(c.title || "").includes(keywordNorm);
  });

  if (token !== listRenderToken) return;

  ui.list.classList.toggle("is-empty", items.length === 0);

  if (items.length === 0) {
    ui.list.innerHTML = `<div class="empty">暂无结果。</div>`;
    lastVisibleConversationIds = [];
    refreshBulkBar();
    return;
  }

  const origin = chatgptCloudOrigin || "https://chatgpt.com";
  lastVisibleConversationIds = items.map((c) => c.id);

  ui.list.innerHTML = items
    .map((c) => {
      const isSelected = selectedConversationIds.has(c.id);
      const cls = `conv-card${isSelected ? " selected" : ""}`;
      const titleText = c.title || "未命名对话";
      const titleHtml = highlightHtml(titleText, keywordRaw);
      const previewText = `云端对话 · ${safeHostname(origin)}`;
      const previewHtml = highlightHtml(previewText, keywordRaw);
      const relative = c.updatedAt ? formatRelativeTime(c.updatedAt) : "";
      const checked = isSelected ? "checked" : "";
      const url = `${origin.replace(/\/$/, "")}/c/${encodeURIComponent(c.id)}`;

      return `<div class="${cls}" data-id="${escapeHtml(c.id)}">
         <label class="conv-select" title="勾选用于批量导出">
           <input type="checkbox" class="conv-select-input" data-id="${escapeHtml(c.id)}" ${checked} />
         </label>
         <h3 class="conv-title">${titleHtml}</h3>
         <div class="conv-preview">${previewHtml}</div>
         <div class="conv-meta">
           <span class="badge">ChatGPT</span>
           <span class="meta-right">
             <span>云端</span>
             <a class="chip cloud-open" href="${escapeHtml(url)}" target="_blank" rel="noreferrer">打开</a>
             <span>${escapeHtml(relative)}</span>
           </span>
         </div>
       </div>`;
    })
    .join("");

  for (const el of Array.from(ui.list.querySelectorAll<HTMLDivElement>(".conv-card"))) {
    const cb = el.querySelector<HTMLInputElement>("input.conv-select-input");
    const link = el.querySelector<HTMLAnchorElement>("a.cloud-open");
    const label = el.querySelector<HTMLLabelElement>("label.conv-select");
    cb?.addEventListener("click", (e) => e.stopPropagation());
    label?.addEventListener("click", (e) => e.stopPropagation());
    link?.addEventListener("click", (e) => e.stopPropagation());
    cb?.addEventListener("change", () => {
      const id = cb.dataset.id;
      if (!id) return;
      if (cb.checked) selectedConversationIds.add(id);
      else selectedConversationIds.delete(id);
      el.classList.toggle("selected", cb.checked);
      refreshBulkBar();
    });

    el.addEventListener("click", () => {
      if (!link) return;
      // 云端列表：点击卡片默认打开对话；勾选用于导出请使用复选框
      const opened = window.open(link.href, "_blank", "noopener,noreferrer");
      if (!opened) link.click();
    });
  }

  refreshBulkBar();
}

async function renderListAsync() {
  if (dataSource === "chatgpt_cloud") {
    await renderChatgptCloudListAsync();
    return;
  }

  const token = ++listRenderToken;
  const keywordRaw = ui.search.value || "";
  const keywordNorm = keywordRaw.trim() ? normalizeForSearch(keywordRaw) : "";

  const filteredConversations = filterConversations(cachedConversations);
  const sortedConversations = sortConversations(filteredConversations);

  const items: Array<{ conv: ConversationRecord; match: ReturnType<typeof matchConversation> | null; preview: string }> = [];

  for (const c of sortedConversations) {
    if (token !== listRenderToken) return;

    if (!keywordNorm) {
      items.push({ conv: c, match: null, preview: c.lastMessagePreview || "" });
      continue;
    }

    const titleMatch = matchConversation(keywordRaw, c, []);
    if (titleMatch) {
      items.push({ conv: c, match: titleMatch, preview: c.lastMessagePreview || titleMatch.snippet || "" });
      continue;
    }

    const msgs = await getMessagesCached(c.id);
    const m = matchConversation(keywordRaw, c, msgs);
    if (m) {
      const fallbackPreview = msgs.length > 0 ? msgs[msgs.length - 1]?.content || "" : "";
      items.push({ conv: c, match: m, preview: c.lastMessagePreview || m.snippet || fallbackPreview });
    }
  }

  if (token !== listRenderToken) return;

  ui.list.classList.toggle("is-empty", items.length === 0);

  if (items.length === 0) {
    ui.list.innerHTML = `<div class="empty">暂无结果。</div>`;
    lastVisibleConversationIds = [];
    refreshBulkBar();
    return;
  }

  lastVisibleConversationIds = items.map(({ conv }) => conv.id);

  ui.list.innerHTML = items
    .map(({ conv, preview }) => {
      const isActive = conv.id === selectedConversationId;
      const isSelected = selectedConversationIds.has(conv.id);
      const cls = `conv-card${isActive ? " active" : ""}${isSelected ? " selected" : ""}`;
      const titleText = conv.title || "未命名对话";
      const titleHtml = highlightHtml(titleText, keywordRaw);
      const previewText = preview || "";
      const previewHtml = highlightHtml(previewText, keywordRaw);
      const count = typeof conv.messageCount === "number" && conv.messageCount > 0 ? `${conv.messageCount} 条` : "";
      const relative = conv.updatedAt ? formatRelativeTime(conv.updatedAt) : "";
      const favorite = conv.isFavorite ? `<span>收藏</span>` : "";
      const checked = isSelected ? "checked" : "";

      return `<div class="${cls}" data-id="${conv.id}">
         <label class="conv-select" title="勾选用于批量导出">
           <input type="checkbox" class="conv-select-input" data-id="${conv.id}" ${checked} />
         </label>
         <h3 class="conv-title">${titleHtml}</h3>
         <div class="conv-preview">${previewHtml || escapeHtml(safeHostname(conv.sourceUrl))}</div>
         <div class="conv-meta">
           <span class="badge">${platformLabel(conv.platform)}</span>
           <span class="meta-right">
             ${count ? `<span>${escapeHtml(count)}</span>` : ""}
             ${favorite}
             <span>${escapeHtml(relative)}</span>
           </span>
         </div>
       </div>`;
    })
    .join("");

  for (const el of Array.from(ui.list.querySelectorAll<HTMLDivElement>(".conv-card"))) {
    const cb = el.querySelector<HTMLInputElement>("input.conv-select-input");
    cb?.addEventListener("click", (e) => e.stopPropagation());
    cb?.addEventListener("change", () => {
      const id = cb.dataset.id;
      if (!id) return;
      if (cb.checked) selectedConversationIds.add(id);
      else selectedConversationIds.delete(id);
      el.classList.toggle("selected", cb.checked);
      refreshBulkBar();
    });

    el.addEventListener("click", () => {
      const id = el.dataset.id;
      if (!id) return;
      selectedConversationId = id;
      const prev = ui.list.querySelector<HTMLDivElement>(".conv-card.active");
      prev?.classList.remove("active");
      el.classList.add("active");
      setConversationsMode("detail");
      void renderDetail(id);
    });
  }

  if (!keywordNorm) void hydrateConversationSummaries();

  // 不在列表渲染阶段频繁刷状态，避免“就绪/读取中”闪烁
  refreshBulkBar();
}

function renderMessageContentHtml(content: string): string {
  const raw = (content || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const re = /```([a-z0-9_+-]*)\n([\s\S]*?)```/gi;
  const parts: string[] = [];
  let last = 0;
  let m: RegExpExecArray | null;

  while ((m = re.exec(raw)) != null) {
    const before = raw.slice(last, m.index);
    if (before) {
      parts.push(`<div style="white-space:pre-wrap;word-break:break-word">${escapeHtml(before)}</div>`);
    }

    const codeText = (m[2] || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trimEnd();
    parts.push(
      `<pre class="code-block"><button class="copy-btn" type="button">复制</button><code>${escapeHtml(codeText)}</code></pre>`
    );

    last = m.index + m[0].length;
  }

  const after = raw.slice(last);
  if (after) {
    parts.push(`<div style="white-space:pre-wrap;word-break:break-word">${escapeHtml(after)}</div>`);
  }

  if (parts.length === 0) {
    return `<div style="white-space:pre-wrap;word-break:break-word">${escapeHtml(raw)}</div>`;
  }
  return parts.join("");
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      ta.style.top = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function wireCopyButtons(root: HTMLElement) {
  for (const btn of Array.from(root.querySelectorAll<HTMLButtonElement>("button.copy-btn"))) {
    btn.addEventListener("click", async () => {
      const code = btn.parentElement?.querySelector("code")?.textContent ?? "";
      const ok = await copyToClipboard(code);
      const prev = btn.textContent;
      btn.textContent = ok ? "已复制" : "复制失败";
      window.setTimeout(() => {
        btn.textContent = prev || "复制";
      }, 900);
    });
  }
}

function downloadTextFile(filename: string, mime: string, content: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    chrome.downloads.download({ url, filename, saveAs: true }, () => {
      URL.revokeObjectURL(url);
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message));
      else resolve();
    });
  });
}

function downloadBlobFile(filename: string, blob: Blob): Promise<void> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    chrome.downloads.download({ url, filename, saveAs: true }, () => {
      URL.revokeObjectURL(url);
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message));
      else resolve();
    });
  });
}

async function exportSelectedChatgptCloudConversations(format: BulkExportFormat) {
  const ids = Array.from(selectedConversationIds);
  if (ids.length === 0) return;

  const record = await getChatgptCloudTokenRecord();
  if (!record) {
    ui.cloudHint.classList.remove("hidden");
    setStatus("未检测到 ChatGPT 授权：请先打开 chatgpt.com 并登录后刷新一次页面。");
    return;
  }

  try {
    const zip = new JSZip();
    const filenameMap = new Map<string, number>();

    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      setStatus(`拉取云端对话：${i + 1}/${ids.length}`);
      const raw = await fetchChatgptApiJson<ChatGptConversationRaw>(
        record.origin,
        record.token,
        `/backend-api/conversation/${encodeURIComponent(id)}`
      );
      const { conversation, messages } = chatGptConversationToRecords(raw, record.origin);
      addConversationExportToZip(zip, filenameMap, conversation, messages, format);
    }

    setStatus("打包中…");
    const blob = await zip.generateAsync({
      type: "blob",
      compression: "DEFLATE",
      compressionOptions: { level: 9 }
    });
    await downloadBlobFile(makeBulkExportZipFileName(format, ids.length), blob);
    setStatus(`已开始下载（云端 ${ids.length} 个对话）`);
  } catch (e) {
    setStatus(e instanceof Error ? e.message : String(e));
  }
}

async function exportSelectedConversations(format: BulkExportFormat) {
  if (dataSource === "chatgpt_cloud") {
    await exportSelectedChatgptCloudConversations(format);
    return;
  }

  const ids = Array.from(selectedConversationIds);
  if (ids.length === 0) return;

  try {
    setStatus(`导出中：0/${ids.length}`);

    const items: Array<{ conversation: ConversationRecord; messages: MessageRecord[] }> = [];
    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      setStatus(`读取对话：${i + 1}/${ids.length}`);
      const conversation = await getConversation(id);
      if (!conversation) continue;
      const messages = await listMessages(id);
      items.push({ conversation, messages });
    }

    if (items.length === 0) {
      setStatus("没有可导出的对话。");
      return;
    }

    setStatus("打包中…");
    const zip = createBulkExportZip(items, format);
    const blob = await zip.generateAsync({
      type: "blob",
      compression: "DEFLATE",
      compressionOptions: { level: 9 }
    });
    await downloadBlobFile(makeBulkExportZipFileName(format, items.length), blob);
    setStatus(`已开始下载（${items.length} 个对话）`);
  } catch (e) {
    setStatus(e instanceof Error ? e.message : String(e));
  }
}

async function deleteSelectedConversations() {
  if (dataSource === "chatgpt_cloud") {
    setStatus("云端列表不支持删除（仅用于导出）。");
    return;
  }

  const ids = Array.from(selectedConversationIds);
  if (ids.length === 0) return;

  const ok = confirm(
    `确认删除已选 ${ids.length} 个对话的本地记录？\n\n提示：如果当前站点页面仍在打开且“自动采集”开启，可能会再次写入。`
  );
  if (!ok) return;

  try {
    setStatus("删除中…");
    await deleteConversations(ids);
    selectedConversationIds = new Set();

    if (selectedConversationId && ids.includes(selectedConversationId)) {
      selectedConversationId = null;
      setConversationsMode("list");
    }

    await refresh();
    setStatus("已删除");
  } catch (e) {
    setStatus(e instanceof Error ? e.message : String(e));
  }
}

async function renderDetail(conversationId: string) {
  const conversation = await getConversation(conversationId);
  if (!conversation) {
    ui.detail.className = "empty";
    ui.detail.textContent = "对话不存在。";
    return;
  }
  const conversationSnapshot = conversation;
  const messages = await getMessagesCached(conversationId);

  const safeUrl = safeHttpUrl(conversation.sourceUrl);
  const tags = cachedTags.length ? cachedTags : await listTags();
  const selectedTagIds = new Set(conversation.tagIds ?? []);
  const tagsHtml =
    tags.length === 0
      ? `<div class="note">暂无标签，可在下方新建。</div>`
      : tags
          .map((t) => {
            const checked = selectedTagIds.has(t.id) ? "checked" : "";
            return `<label class="field" style="border-top:none;padding:6px 0">
              <input type="checkbox" class="conv-tag" data-tag-id="${t.id}" ${checked} />
              <span>${escapeHtml(t.name)}</span>
            </label>`;
          })
          .join("");

  ui.detail.className = "";
  ui.detail.innerHTML = `
    <h2 style="margin:0 0 10px 0">${escapeHtml(conversation.title || "未命名对话")}</h2>
    <div class="row" style="margin-bottom:12px">
      <span class="chip">${platformLabel(conversation.platform)}</span>
      <span class="chip">${formatTime(conversation.createdAt)} ~ ${formatTime(conversation.updatedAt)}</span>
      ${safeUrl ? `<a class="chip" href="${escapeHtml(safeUrl)}" target="_blank" rel="noreferrer">打开原对话</a>` : ""}
    </div>
    <div class="row" style="margin-bottom:12px">
      <button id="btn-favorite" type="button">${conversation.isFavorite ? "已收藏" : "收藏"}</button>
      <button id="btn-delete" class="danger" type="button">删除</button>
      <button id="btn-export-md" type="button">导出 Markdown</button>
      <button id="btn-export-json" type="button">导出 JSON</button>
      <button id="btn-export-txt" type="button">导出 TXT</button>
    </div>
    <div>
      ${messages
        .map((m) => {
          const role = escapeHtml(m.role === "assistant" ? "AI" : m.role === "user" ? "用户" : "系统");
          const cls = m.role === "assistant" ? "msg msg-assistant" : m.role === "user" ? "msg msg-user" : "msg";
          return `<div class="${cls}">
            <div class="role">${role}</div>
            ${renderMessageContentHtml(m.content || "")}
          </div>`;
        })
        .join("")}
    </div>

    <div style="margin-top:14px">
      <h3 style="margin:0 0 8px 0;font-size:14px;color:var(--text)">标签</h3>
      <div id="conv-tags">${tagsHtml}</div>
      <div class="row" style="gap:8px;margin-top:10px">
        <input id="conv-new-tag" type="text" placeholder="新标签名（回车或点按钮）" style="flex:1" />
        <button id="btn-conv-add-tag" type="button">新建并勾选</button>
      </div>
    </div>

    <div style="margin-top:14px">
      <h3 style="margin:0 0 8px 0;font-size:14px;color:var(--text)">备注</h3>
      <textarea id="conv-note" placeholder="写点备注，便于回溯…"></textarea>
      <div class="row" style="margin-top:10px">
        <button id="btn-save-note" type="button">保存备注</button>
        <span class="note">提示：也会在失焦时自动保存。</span>
      </div>
    </div>
  `;

  wireCopyButtons(ui.detail);

  const btnFav = ui.detail.querySelector<HTMLButtonElement>("#btn-favorite");
  btnFav?.addEventListener("click", async () => {
    await patchConversation(conversationId, { isFavorite: !conversationSnapshot.isFavorite });
    setStatus("已更新");
    await refresh({ silent: true });
  });

  const btnDelete = ui.detail.querySelector<HTMLButtonElement>("#btn-delete");
  btnDelete?.addEventListener("click", async () => {
    const ok = confirm(
      `确认删除该对话的本地记录？\n\n提示：如果当前站点页面仍在打开且“自动采集”开启，可能会再次写入。`
    );
    if (!ok) return;
    try {
      setStatus("删除中…");
      await deleteConversations([conversationId]);
      selectedConversationIds.delete(conversationId);
      selectedConversationId = null;
      setConversationsMode("list");
      await refresh();
      setStatus("已删除");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    }
  });

  const btnExportMd = ui.detail.querySelector<HTMLButtonElement>("#btn-export-md");
  const btnExportJson = ui.detail.querySelector<HTMLButtonElement>("#btn-export-json");
  const btnExportTxt = ui.detail.querySelector<HTMLButtonElement>("#btn-export-txt");

  async function exportSingle(format: ExportFormat) {
    try {
      const content = formatToContent(format, conversationSnapshot, messages);
      const mimeType = formatToMimeType(format);
      const filename = makeExportFileName(conversationSnapshot, format, currentFilenamePattern);
      await downloadTextFile(filename, mimeType, content);
      const formatLabel = format === "md" ? "Markdown" : format === "json" ? "JSON" : "TXT";
      setStatus(`已开始下载（${formatLabel}）`);
      showToast(`导出成功：${filename}`, "success");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
      showToast("导出失败", "error");
    }
  }

  btnExportMd?.addEventListener("click", () => void exportSingle("md"));
  btnExportJson?.addEventListener("click", () => void exportSingle("json"));
  btnExportTxt?.addEventListener("click", () => void exportSingle("txt"));

  const noteEl = ui.detail.querySelector<HTMLTextAreaElement>("#conv-note");
  const btnSaveNote = ui.detail.querySelector<HTMLButtonElement>("#btn-save-note");
  if (noteEl) noteEl.value = conversationSnapshot.note ?? "";

  async function saveNote() {
    if (!noteEl) return;
    await patchConversation(conversationId, { note: noteEl.value });
    setStatus("已保存备注");
    await refresh({ silent: true });
  }

  btnSaveNote?.addEventListener("click", () => void saveNote());
  noteEl?.addEventListener("blur", () => void saveNote());

  for (const el of Array.from(ui.detail.querySelectorAll<HTMLInputElement>("input.conv-tag"))) {
    el.addEventListener("change", async () => {
      const checked = new Set<string>();
      for (const cb of Array.from(ui.detail.querySelectorAll<HTMLInputElement>("input.conv-tag"))) {
        const id = cb.dataset.tagId;
        if (!id) continue;
        if (cb.checked) checked.add(id);
      }
      await patchConversation(conversationId, { tagIds: Array.from(checked) });
      setStatus("已更新标签");
      await refresh({ silent: true });
    });
  }

  const inputNewTag = ui.detail.querySelector<HTMLInputElement>("#conv-new-tag");
  const btnAddTag = ui.detail.querySelector<HTMLButtonElement>("#btn-conv-add-tag");

  async function createAndSelectTag() {
    const name = inputNewTag?.value ?? "";
    const trimmed = name.trim();
    if (!trimmed) return;
    try {
      const tag = await createTag(trimmed);
      const next = Array.from(new Set([...(conversationSnapshot.tagIds ?? []), tag.id]));
      await patchConversation(conversationId, { tagIds: next });
      if (inputNewTag) inputNewTag.value = "";
      setStatus("已创建标签");
      await refresh({ silent: true });
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    }
  }

  btnAddTag?.addEventListener("click", () => void createAndSelectTag());
  inputNewTag?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void createAndSelectTag();
    }
  });
}

function startOfToday(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function refreshStats() {
  const list = dataSource === "chatgpt_cloud" ? cachedChatgptCloudConversations : cachedConversations;
  const total = list.length;
  const todayStart = startOfToday();
  const today = list.filter((c) => (c.createdAt || 0) >= todayStart).length;
  ui.statTotal.textContent = String(total);
  ui.statToday.textContent = String(today);
}

async function refresh(options?: { silent?: boolean }) {
  const silent = Boolean(options?.silent);
  if (!silent) setStatus("读取数据中…");

  cachedConversations = await listConversations();
  cachedTags = await listTags();
  cachedMessages = new Map();
  if (dataSource === "local") {
    const alive = new Set(cachedConversations.map((c) => c.id));
    for (const id of Array.from(selectedConversationIds)) {
      if (!alive.has(id)) selectedConversationIds.delete(id);
    }
  }
  refreshStats();

  if (selectedConversationId && !cachedConversations.some((c) => c.id === selectedConversationId)) {
    selectedConversationId = null;
    ui.detail.className = "empty";
    ui.detail.textContent = "请选择一个对话。";
    setConversationsMode("list");
  }

  await renderListAsync();
  if (selectedConversationId) await renderDetail(selectedConversationId);

  if (!silent) setStatus(`就绪：${cachedConversations.length} 个对话`);
  refreshBulkBar();
}

async function seedData() {
  const platform: Platform = "chatgpt";
  const title = "示例对话";
  const sourceUrl = "https://chatgpt.com/";
  const now = Date.now();
  const conversationId = stableId("c", [platform, normalizeForId(title), sourceUrl]);
  const conversation: ConversationRecord = {
    id: conversationId,
    platform,
    title,
    sourceUrl,
    createdAt: now - 1000 * 60 * 10,
    updatedAt: now,
    messageCount: 2,
    lastMessagePreview: "可以用 Manifest V3 + content script 监听页面 DOM 变化，并把对话增量写入 IndexedDB。",
    lastMessageRole: "assistant",
    isFavorite: false,
    note: "",
    tagIds: []
  };
  await upsertConversation(conversation);

  const messages: MessageRecord[] = [
    {
      id: stableId("m", [conversationId, "user", String(conversation.createdAt), "我想做一个浏览器插件，自动保存多AI对话。"]),
      conversationId,
      role: "user",
      content: "我想做一个浏览器插件，自动保存多AI对话。",
      createdAt: conversation.createdAt
    },
    {
      id: stableId("m", [conversationId, "assistant", String(conversation.createdAt + 2000), "可以用 Manifest V3 + content script..."]),
      conversationId,
      role: "assistant",
      content: "可以用 Manifest V3 + content script 监听页面 DOM 变化，并把对话增量写入 IndexedDB。",
      createdAt: conversation.createdAt + 2000
    }
  ];
  await putMessages(messages);
  await refresh();
}

ui.btnRefresh.addEventListener("click", () => void refresh());
ui.btnSeed.addEventListener("click", () => void seedData());
ui.btnClear.addEventListener("click", async () => {
  if (!confirm("确认清空全部本地数据？")) return;
  await clearAllData();
  await chrome.storage.local.remove(CHATGPT_CLOUD_TOKEN_STORAGE_KEY);
  cachedChatgptCloudConversations = [];
  chatgptCloudOrigin = null;
  selectedConversationId = null;
  selectedConversationIds = new Set();
  setConversationsMode("list");
  await refresh();
});
ui.btnBack.addEventListener("click", () => {
  setConversationsMode("list");
});
ui.search.addEventListener("input", () => scheduleRenderList());

ui.sourceLocal.addEventListener("click", () => setDataSource("local"));
ui.sourceChatgptCloud.addEventListener("click", () => setDataSource("chatgpt_cloud"));
ui.sourceChatgptRefresh.addEventListener("click", () => void refreshChatgptCloudList({ force: true }));

ui.bulkSelectAll.addEventListener("click", () => {
  for (const id of lastVisibleConversationIds) selectedConversationIds.add(id);
  refreshBulkBar();
  scheduleRenderList();
});
ui.bulkClear.addEventListener("click", () => {
  selectedConversationIds = new Set();
  refreshBulkBar();
  scheduleRenderList();
});
ui.bulkDelete.addEventListener("click", () => void deleteSelectedConversations());
ui.bulkExportMd.addEventListener("click", () => void exportSelectedConversations("md"));
ui.bulkExportJson.addEventListener("click", () => void exportSelectedConversations("json"));

let backgroundRefreshTimer: number | null = null;
function scheduleBackgroundRefresh() {
  if (backgroundRefreshTimer != null) window.clearTimeout(backgroundRefreshTimer);
  backgroundRefreshTimer = window.setTimeout(() => {
    backgroundRefreshTimer = null;
    if (dataSource === "local") void refresh({ silent: true });
  }, 600);
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && typeof msg === "object" && (msg as { type?: string }).type === "DB_UPDATED") {
    scheduleBackgroundRefresh();
  }
});

type PlatformConfig = { platform: Platform; label: string; origin: string };

const PLATFORM_CONFIGS: PlatformConfig[] = [
  { platform: "chatgpt", label: "ChatGPT", origin: "https://chatgpt.com/*" },
  { platform: "claude", label: "Claude", origin: "https://claude.ai/*" },
  { platform: "gemini", label: "Gemini", origin: "https://gemini.google.com/*" },
  { platform: "deepseek", label: "DeepSeek", origin: "https://chat.deepseek.com/*" }
];

function permissionsContains(origins: string[]): Promise<boolean> {
  return new Promise((resolve, reject) => {
    logInfo("[permissionsContains] Checking permissions for origins:", origins);
    try {
      chrome.permissions.contains({ origins }, (result) => {
        const chromeError = getChromeLastError();
        if (chromeError) {
          logError("[permissionsContains] chrome.runtime.lastError:", chromeError);
          logError("[permissionsContains] Origins:", origins);
          reject(new Error(`权限检查失败: ${chromeError}`));
          return;
        }
        logInfo("[permissionsContains] Result:", result, "for origins:", origins);
        resolve(Boolean(result));
      });
    } catch (e) {
      const err = formatError(e);
      logError("[permissionsContains] Exception:", err.details);
      logError("[permissionsContains] Stack:", err.stack);
      logError("[permissionsContains] Origins:", origins);
      reject(new Error(`权限检查异常: ${err.message}`));
    }
  });
}

function permissionsRequest(origins: string[]): Promise<boolean> {
  return new Promise((resolve, reject) => {
    logInfo("[permissionsRequest] Requesting permissions for origins:", origins);
    try {
      chrome.permissions.request({ origins }, (granted) => {
        const chromeError = getChromeLastError();
        if (chromeError) {
          logError("[permissionsRequest] chrome.runtime.lastError:", chromeError);
          logError("[permissionsRequest] Origins:", origins);
          reject(new Error(`权限请求失败: ${chromeError}`));
          return;
        }
        logInfo("[permissionsRequest] Result:", granted ? "已授权" : "已拒绝", "for origins:", origins);
        resolve(Boolean(granted));
      });
    } catch (e) {
      const err = formatError(e);
      logError("[permissionsRequest] Exception:", err.details);
      logError("[permissionsRequest] Stack:", err.stack);
      logError("[permissionsRequest] Origins:", origins);
      reject(new Error(`权限请求异常: ${err.message}`));
    }
  });
}

function permissionsRemove(origins: string[]): Promise<boolean> {
  return new Promise((resolve, reject) => {
    logInfo("[permissionsRemove] Removing permissions for origins:", origins);
    try {
      chrome.permissions.remove({ origins }, (removed) => {
        const chromeError = getChromeLastError();
        if (chromeError) {
          logError("[permissionsRemove] chrome.runtime.lastError:", chromeError);
          logError("[permissionsRemove] Origins:", origins);
          reject(new Error(`权限撤销失败: ${chromeError}`));
          return;
        }
        logInfo("[permissionsRemove] Result:", removed ? "已撤销" : "未撤销", "for origins:", origins);
        resolve(Boolean(removed));
      });
    } catch (e) {
      const err = formatError(e);
      logError("[permissionsRemove] Exception:", err.details);
      logError("[permissionsRemove] Stack:", err.stack);
      logError("[permissionsRemove] Origins:", origins);
      reject(new Error(`权限撤销异常: ${err.message}`));
    }
  });
}

async function refreshSettingsUI() {
  setStatus("读取设置中…");
  logInfo("[refreshSettingsUI] Starting to refresh settings UI");

  try {
    await updateSettings({});
    const settings = await getSettings();
    logInfo("[refreshSettingsUI] Loaded settings:", {
      autoCaptureEnabled: settings.autoCaptureEnabled,
      floatingBadgeEnabled: settings.floatingBadgeEnabled,
      exportDefaultFormat: settings.exportDefaultFormat,
      themeMode: settings.themeMode,
      filenamePattern: settings.filenamePattern
    });

    ui.setAutoCapture.checked = settings.autoCaptureEnabled;
    ui.setFloatingBadge.checked = settings.floatingBadgeEnabled;
    ui.setExportFormat.value = settings.exportDefaultFormat;

    if (ui.setTheme) {
      ui.setTheme.value = settings.themeMode;
      logInfo("[refreshSettingsUI] Theme mode set to:", settings.themeMode);
    }
    if (ui.setFilenamePattern) {
      updateFilenamePatternFromSettings(settings.filenamePattern);
    }

    logInfo("[refreshSettingsUI] Checking permissions for all platforms...");
    const permissionStates = await Promise.all(
      PLATFORM_CONFIGS.map(async (p) => {
        try {
          const granted = await permissionsContains([p.origin]);
          logInfo(`[refreshSettingsUI] Platform ${p.platform} permission:`, granted ? "已授权" : "未授权");
          return { platform: p.platform, granted, error: null };
        } catch (e) {
          const err = formatError(e);
          logError(`[refreshSettingsUI] Failed to check permission for ${p.platform}:`, err.details);
          logError(`[refreshSettingsUI] Error stack:`, err.stack);
          return { platform: p.platform, granted: false, error: err.message };
        }
      })
    );
    const permissionByPlatform = new Map(permissionStates.map((p) => [p.platform, p.granted] as const));
    const permissionErrors = new Map(permissionStates.filter((p) => p.error).map((p) => [p.platform, p.error] as const));

    ui.platforms.innerHTML = PLATFORM_CONFIGS.map((p) => {
      const enabled = Boolean(settings.enabledPlatforms[p.platform]);
      const granted = Boolean(permissionByPlatform.get(p.platform));
      const error = permissionErrors.get(p.platform);
      const badge = error ? `错误: ${error.slice(0, 20)}` : granted ? "已授权" : "未授权";
      const enableText = enabled ? "已启用" : "已停用";
      const buttonText = granted ? "撤销权限" : "授予权限";
      const buttonClass = granted ? "danger" : "";
      const badgeClass = error ? "danger" : granted ? "success" : "";

      return `
      <div class="platform-row" data-platform="${p.platform}">
        <div>
          <div class="row">
            <div style="font-weight:700">${p.label}</div>
            <span class="chip ${badgeClass}">${badge}</span>
            <span class="chip">${enableText}</span>
          </div>
          <div class="meta">${p.origin}</div>
          ${error ? `<div class="note danger" style="margin-top:6px">错误: ${error}</div>` : ""}
        </div>
        <div class="right">
          <label class="row" style="gap:8px">
            <span style="color: var(--muted); font-size: 12px">启用</span>
            <input type="checkbox" class="platform-enabled" ${enabled ? "checked" : ""} />
          </label>
          <button type="button" class="${buttonClass} platform-permission">${buttonText}</button>
        </div>
      </div>
    `;
    }).join("");

    for (const row of Array.from(ui.platforms.querySelectorAll<HTMLDivElement>(".platform-row"))) {
      const platform = row.dataset.platform as Platform | undefined;
      if (!platform) continue;

      const cfg = PLATFORM_CONFIGS.find((c) => c.platform === platform);
      if (!cfg) continue;

      const enabledToggle = row.querySelector<HTMLInputElement>("input.platform-enabled");
      const permButton = row.querySelector<HTMLButtonElement>("button.platform-permission");

      if (enabledToggle) {
        enabledToggle.addEventListener("change", async () => {
          logInfo(`[refreshSettingsUI] Toggling platform ${platform} to:`, enabledToggle.checked);
          try {
            await updateSettings({ enabledPlatforms: { [platform]: enabledToggle.checked } as Partial<Record<Platform, boolean>> });
            setStatus("已保存设置");
            showToast(`已${enabledToggle.checked ? "启用" : "停用"} ${platformLabel(platform)}`, "success");
            await refreshSettingsUI();
          } catch (e) {
            const err = formatError(e);
            logError("[refreshSettingsUI] Failed to update platform settings:", err.details);
            logError("[refreshSettingsUI] Stack:", err.stack);
            setStatus(`设置保存失败: ${err.message}`);
            showToast("设置保存失败", "error");
          }
        });
      }

      if (permButton) {
        permButton.addEventListener("click", async () => {
          logInfo(`[refreshSettingsUI] Permission button clicked for ${platform}`);
          try {
            const granted = await permissionsContains([cfg.origin]);
            logInfo(`[refreshSettingsUI] Current permission status for ${platform}:`, granted ? "已授权" : "未授权");

            if (!granted) {
              logInfo(`[refreshSettingsUI] Requesting permission for ${platform}...`);
              const ok = await permissionsRequest([cfg.origin]);
              if (ok) {
                setStatus("已授予权限");
                showToast(`已授权 ${platformLabel(platform)}`, "success");
              } else {
                setStatus("已取消授权请求");
                showToast(`已取消 ${platformLabel(platform)} 授权`, "warning");
              }
            } else {
              logInfo(`[refreshSettingsUI] Removing permission for ${platform}...`);
              const ok = await permissionsRemove([cfg.origin]);
              if (ok) {
                setStatus("已撤销权限");
                showToast(`已撤销 ${platformLabel(platform)} 权限`, "success");
              } else {
                setStatus("撤销失败（可能被浏览器拒绝）");
                showToast(`撤销 ${platformLabel(platform)} 权限失败`, "error");
              }
            }
            await refreshSettingsUI();
          } catch (e) {
            const err = formatError(e);
            logError("[refreshSettingsUI] Permission operation failed:", err.details);
            logError("[refreshSettingsUI] Stack:", err.stack);
            logError("[refreshSettingsUI] Platform:", platform);
            setStatus(`权限操作失败: ${err.message}`);
            showToast("权限操作失败，请查看控制台日志", "error");
          }
        });
      }
    }

  const tags = await listTags();
  ui.tagList.innerHTML =
    tags.length === 0
      ? `<div class="note">暂无标签。可在上方输入框新增。</div>`
      : tags
          .map(
            (t) => `
            <div class="tag-row" data-tag-id="${t.id}">
              <div class="name">${escapeHtml(t.name)}</div>
              <div class="row" style="justify-content:flex-end">
                <button class="tag-rename" type="button">重命名</button>
                <button class="tag-delete danger" type="button">删除</button>
              </div>
            </div>
          `
          )
          .join("");

  for (const row of Array.from(ui.tagList.querySelectorAll<HTMLDivElement>(".tag-row"))) {
    const tagId = row.dataset.tagId;
    if (!tagId) continue;

    const btnRename = row.querySelector<HTMLButtonElement>("button.tag-rename");
    const btnDelete = row.querySelector<HTMLButtonElement>("button.tag-delete");

    btnRename?.addEventListener("click", async () => {
      const currentName = row.querySelector(".name")?.textContent ?? "";
      const nextName = prompt("输入新的标签名：", currentName);
      if (nextName == null) return;
      try {
        await renameTag(tagId, nextName);
        setStatus("已重命名标签");
        await refreshSettingsUI();
        await refresh({ silent: true });
      } catch (e) {
        const err = formatError(e);
        logError("[refreshSettingsUI] Failed to rename tag:", err.details);
        logError("[refreshSettingsUI] Stack:", err.stack);
        setStatus(err.message);
      }
    });

    btnDelete?.addEventListener("click", async () => {
      if (!confirm("确认删除该标签？（会从所有对话中移除）")) return;
      try {
        await deleteTag(tagId);
        setStatus("已删除标签");
        await refreshSettingsUI();
        await refresh({ silent: true });
      } catch (e) {
        const err = formatError(e);
        logError("[refreshSettingsUI] Failed to delete tag:", err.details);
        logError("[refreshSettingsUI] Stack:", err.stack);
        setStatus(err.message);
      }
    });
  }

  setStatus("就绪");
  } catch (e) {
    const err = formatError(e);
    logError("[refreshSettingsUI] Unexpected error:", err.details);
    logError("[refreshSettingsUI] Stack:", err.stack);
    setStatus(`设置加载失败: ${err.message}`);
    showToast("设置加载失败，请查看控制台日志", "error");
  }
}

ui.tabConversations.addEventListener("click", () => setActiveView("conversations"));
ui.tabSettings.addEventListener("click", () => setActiveView("settings"));

ui.setAutoCapture.addEventListener("change", async () => {
  await updateSettings({ autoCaptureEnabled: ui.setAutoCapture.checked });
  setStatus("已保存设置");
});
ui.setFloatingBadge.addEventListener("change", async () => {
  await updateSettings({ floatingBadgeEnabled: ui.setFloatingBadge.checked });
  setStatus("已保存设置");
});
ui.setExportFormat.addEventListener("change", async () => {
  const value = ui.setExportFormat.value === "json" ? "json" : "md";
  await updateSettings({ exportDefaultFormat: value });
  setStatus("已保存设置");
});

ui.btnTagAdd.addEventListener("click", async () => {
  const name = ui.tagNewName.value || "";
  const trimmed = name.trim();
  if (!trimmed) return;
  try {
    await createTag(trimmed);
    ui.tagNewName.value = "";
    setStatus("已创建标签");
    await refreshSettingsUI();
  } catch (e) {
    setStatus(e instanceof Error ? e.message : String(e));
  }
});
ui.tagNewName.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    ui.btnTagAdd.click();
  }
});

if (ui.btnTheme && ui.themeMenu) {
  ui.btnTheme.addEventListener("click", (e) => {
    e.stopPropagation();
    ui.themeMenu.classList.toggle("hidden");
  });

  document.addEventListener("click", () => {
    ui.themeMenu.classList.add("hidden");
  });

  ui.themeMenu.addEventListener("click", (e) => {
    e.stopPropagation();
  });

  for (const btn of Array.from(ui.themeMenu.querySelectorAll<HTMLButtonElement>("button[data-theme]"))) {
    btn.addEventListener("click", async () => {
      const theme = btn.dataset.theme as ThemeMode;
      if (theme === "light" || theme === "dark" || theme === "system") {
        await setThemeMode(theme);
      }
      ui.themeMenu.classList.add("hidden");
    });
  }
}

if (ui.sortSelect) {
  ui.sortSelect.addEventListener("change", () => {
    const { field, direction } = parseSortValue(ui.sortSelect.value);
    currentSortField = field;
    currentSortDirection = direction;
    scheduleRenderList();
  });
}

if (ui.sortDirToggle) {
  ui.sortDirToggle.addEventListener("click", () => {
    currentSortDirection = currentSortDirection === "asc" ? "desc" : "asc";
    updateSortUI();
    scheduleRenderList();
  });
}

function setupFilterChips() {
  const filterBar = document.querySelector<HTMLDivElement>(".filter-bar");
  if (!filterBar) return;

  const chips = Array.from(filterBar.querySelectorAll<HTMLButtonElement>(".filter-chip[data-filter]"));
  for (const chip of chips) {
    chip.addEventListener("click", () => {
      const filter = chip.dataset.filter as FilterType;
      if (!filter) return;

      for (const c of chips) {
        c.classList.toggle("active", c === chip);
      }

      currentFilter = filter;
      scheduleRenderList();
    });
  }
}

setupFilterChips();

function createBulkExportZipWithPattern(
  items: Array<{ conversation: ConversationRecord; messages: MessageRecord[] }>,
  format: BulkExportFormat
): JSZip {
  return createBulkExportZip(items, format, currentFilenamePattern);
}

async function exportSelectedConversationsWithPattern(format: BulkExportFormat) {
  if (dataSource === "chatgpt_cloud") {
    await exportSelectedChatgptCloudConversations(format);
    return;
  }

  const ids = Array.from(selectedConversationIds);
  if (ids.length === 0) return;

  try {
    setStatus(`导出中：0/${ids.length}`);

    const items: Array<{ conversation: ConversationRecord; messages: MessageRecord[] }> = [];
    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      setStatus(`读取对话：${i + 1}/${ids.length}`);
      const conversation = await getConversation(id);
      if (!conversation) continue;
      const messages = await listMessages(id);
      items.push({ conversation, messages });
    }

    if (items.length === 0) {
      setStatus("没有可导出的对话。");
      return;
    }

    setStatus("打包中…");
    const zip = createBulkExportZipWithPattern(items, format);
    const blob = await zip.generateAsync({
      type: "blob",
      compression: "DEFLATE",
      compressionOptions: { level: 9 }
    });
    await downloadBlobFile(makeBulkExportZipFileName(format, items.length), blob);
    setStatus(`已开始下载（${items.length} 个对话）`);
    showToast(`批量导出成功：${items.length} 个对话`, "success");
  } catch (e) {
    setStatus(e instanceof Error ? e.message : String(e));
    showToast("批量导出失败", "error");
  }
}

ui.bulkExportTxt.addEventListener("click", () => void exportSelectedConversationsWithPattern("txt"));

function updateFilenamePatternFromSettings(pattern: string) {
  if (!ui.setFilenamePattern) return;

  if (pattern === "sessiondo_{platform}_{date}_{title}") {
    ui.setFilenamePattern.value = "default";
  } else if (pattern === "{date}_{title}") {
    ui.setFilenamePattern.value = "date_title";
  } else if (pattern === "{title}") {
    ui.setFilenamePattern.value = "title";
  } else {
    ui.setFilenamePattern.value = "custom";
    if (ui.customFilenamePattern) {
      ui.customFilenamePattern.value = pattern;
    }
  }

  if (ui.customFilenameRow) {
    ui.customFilenameRow.classList.toggle("hidden", ui.setFilenamePattern.value !== "custom");
  }

  currentFilenamePattern = pattern;
}

if (ui.setFilenamePattern) {
  ui.setFilenamePattern.addEventListener("change", async () => {
    let pattern = currentFilenamePattern;

    switch (ui.setFilenamePattern.value) {
      case "default":
        pattern = "sessiondo_{platform}_{date}_{title}";
        break;
      case "date_title":
        pattern = "{date}_{title}";
        break;
      case "title":
        pattern = "{title}";
        break;
      case "custom":
        pattern = ui.customFilenamePattern?.value || currentFilenamePattern;
        break;
    }

    if (ui.customFilenameRow) {
      ui.customFilenameRow.classList.toggle("hidden", ui.setFilenamePattern.value !== "custom");
    }

    currentFilenamePattern = pattern;
    await updateSettings({ filenamePattern: pattern });
    showToast("文件名格式已保存", "success");
  });
}

if (ui.customFilenamePattern) {
  ui.customFilenamePattern.addEventListener("change", async () => {
    const pattern = ui.customFilenamePattern.value || "{title}";
    currentFilenamePattern = pattern;
    await updateSettings({ filenamePattern: pattern });
    showToast("文件名格式已保存", "success");
  });
}

if (ui.setTheme) {
  ui.setTheme.addEventListener("change", async () => {
    const theme = ui.setTheme.value as ThemeMode;
    if (theme === "light" || theme === "dark" || theme === "system") {
      await setThemeMode(theme);
    }
  });
}

if (ui.setExportFormat) {
  ui.setExportFormat.addEventListener("change", async () => {
    const value = ui.setExportFormat.value as ExportFormat;
    await updateSettings({ exportDefaultFormat: value });
    setStatus("已保存设置");
  });
}

async function initApp() {
  const settings = await getSettings();

  applyTheme(settings.themeMode);
  updateThemeIcon(settings.themeMode);
  if (ui.setTheme) {
    ui.setTheme.value = settings.themeMode;
  }

  currentSortField = settings.defaultSortField;
  currentSortDirection = settings.defaultSortDirection;
  updateSortUI();

  updateFilenamePatternFromSettings(settings.filenamePattern);

  setupThemeListener();

  void refresh();
}

void initApp();
