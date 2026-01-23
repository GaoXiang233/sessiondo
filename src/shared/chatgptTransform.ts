import { stableId } from "./hash";
import type { ConversationRecord, MessageRecord, MessageRole } from "./types";

type ChatGptAuthorRole = "system" | "assistant" | "user" | "tool" | string;

type ChatGptMessage = {
  author?: { role?: ChatGptAuthorRole } | null;
  content?: { content_type?: string; parts?: unknown; text?: string } | null;
  create_time?: number | null;
  recipient?: string | null;
  metadata?: Record<string, unknown> | null;
};

type ChatGptNode = {
  id: string;
  parent?: string | null;
  children?: string[] | null;
  message?: ChatGptMessage | null;
};

export type ChatGptConversationRaw = {
  id?: string;
  title?: string | null;
  create_time?: number | null;
  update_time?: number | null;
  current_node?: string | null;
  mapping?: Record<string, ChatGptNode> | null;
};

function normalizeEpochMs(input: number | null | undefined): number {
  const n = typeof input === "number" && Number.isFinite(input) ? input : 0;
  if (n <= 0) return 0;
  // 兼容秒/毫秒：秒通常在 1e9～1e10；毫秒在 1e12～1e13
  if (n < 1e12) return Math.round(n * 1000);
  return Math.round(n);
}

function pickStartNodeId(mapping: Record<string, ChatGptNode>, currentNodeId?: string | null): string | null {
  const current = currentNodeId || "";
  if (current && mapping[current]) return current;

  const leaf = Object.values(mapping).find((node) => Array.isArray(node.children) && node.children.length === 0);
  return leaf?.id ?? null;
}

function shouldIncludeMessage(message: ChatGptMessage): boolean {
  const role = String(message.author?.role || "");
  const type = String(message.content?.content_type || "");

  if (role === "system") return false;
  if (type === "model_editable_context") return false;
  if (type === "user_editable_context") return false;

  // 跳过非对话可见（例如发给工具的中间消息）
  const recipient = message.recipient;
  if (typeof recipient === "string" && recipient && recipient !== "all") return false;

  // Skip "thinking" / hidden content
  if (type === "thoughts" || type === "reasoning_recap") return false;

  if (message.metadata && typeof message.metadata === "object") {
    const hidden = (message.metadata as Record<string, unknown>)["is_visually_hidden_from_conversation"];
    if (hidden === true) return false;
  }

  return true;
}

function contentToText(message: ChatGptMessage): string {
  const content = message.content || {};
  const type = String(content.content_type || "");

  if (type === "text") {
    const parts = Array.isArray(content.parts) ? content.parts : [];
    return parts.map((p) => (typeof p === "string" ? p : "")).filter(Boolean).join("\n").trim();
  }

  if (type === "multimodal_text") {
    const parts = Array.isArray(content.parts) ? content.parts : [];
    return parts.map((p) => (typeof p === "string" ? p : "")).filter(Boolean).join("\n").trim();
  }

  if (type === "code") {
    const text = typeof content.text === "string" ? content.text : "";
    return text.trim();
  }

  if (type === "execution_output") {
    const text = typeof content.text === "string" ? content.text : "";
    return text.trim();
  }

  const parts = Array.isArray(content.parts) ? content.parts : [];
  const fallback = parts.map((p) => (typeof p === "string" ? p : "")).filter(Boolean).join("\n").trim();
  if (fallback) return fallback;

  const text = typeof content.text === "string" ? content.text : "";
  if (text) return text.trim();

  return "";
}

function roleToMessageRole(role: ChatGptAuthorRole): MessageRole {
  const r = String(role || "").toLowerCase();
  if (r === "assistant") return "assistant";
  if (r === "user") return "user";
  return "system";
}

function extractConversationNodes(raw: ChatGptConversationRaw): ChatGptNode[] {
  const mapping = raw.mapping ?? null;
  if (!mapping) return [];

  const start = pickStartNodeId(mapping, raw.current_node);
  if (!start) return [];

  const result: ChatGptNode[] = [];
  let current: string | null | undefined = start;
  while (current) {
    const node: ChatGptNode | undefined = mapping[current];
    if (!node) break;
    if (node.parent === undefined) break;

    const message = node.message;
    if (message && shouldIncludeMessage(message)) {
      result.unshift(node);
    }

    current = node.parent;
  }
  return result;
}

export function chatGptConversationToRecords(
  raw: ChatGptConversationRaw,
  baseUrl: string
): { conversation: ConversationRecord; messages: MessageRecord[] } {
  const id = String(raw.id || "");
  const title = String(raw.title || "未命名对话");
  const sourceUrl = id ? `${baseUrl.replace(/\/$/, "")}/c/${id}` : baseUrl;

  const nodes = extractConversationNodes(raw);
  const extracted = nodes
    .map((node) => {
      const m = node.message;
      if (!m) return null;
      const role = roleToMessageRole(m.author?.role || "");
      const createdAt = normalizeEpochMs(m.create_time) || Date.now();
      const content = contentToText(m);
      return { nodeId: node.id, role, createdAt, content };
    })
    .filter((m): m is { nodeId: string; role: MessageRole; createdAt: number; content: string } => Boolean(m && m.content));

  const createdAtFromConversation = normalizeEpochMs(raw.create_time);
  const updatedAtFromConversation = normalizeEpochMs(raw.update_time);
  const createdAt = createdAtFromConversation || extracted[0]?.createdAt || Date.now();
  const updatedAt = updatedAtFromConversation || extracted[extracted.length - 1]?.createdAt || Date.now();

  const conversationId = id ? `c_chatgpt_${id}` : stableId("c", ["chatgpt", title, sourceUrl]);

  const conversation: ConversationRecord = {
    id: conversationId,
    platform: "chatgpt",
    title,
    sourceUrl,
    createdAt,
    updatedAt,
    messageCount: extracted.length,
    isFavorite: false,
    note: "",
    tagIds: []
  };

  const messages: MessageRecord[] = extracted.map((m) => ({
    id: stableId("m", [conversationId, m.nodeId, m.role, String(m.createdAt)]),
    conversationId,
    role: m.role,
    content: m.content,
    createdAt: m.createdAt
  }));

  return { conversation, messages };
}
