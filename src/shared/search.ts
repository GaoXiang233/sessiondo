import { normalizeForId } from "./hash";
import type { ConversationRecord, MessageRecord } from "./types";

export type SearchMatch = {
  type: "title" | "message";
  snippet: string;
};

export function normalizeForSearch(text: string): string {
  return normalizeForId(text).toLowerCase();
}

export function makeSnippet(content: string, keyword: string, maxLen = 90): string {
  const raw = content || "";
  const kw = keyword.trim();
  if (!kw) return raw.slice(0, maxLen).trim();

  const lower = raw.toLowerCase();
  const lowerKw = kw.toLowerCase();
  const idx = lower.indexOf(lowerKw);
  if (idx < 0) return raw.slice(0, maxLen).trim();

  const keep = Math.max(10, maxLen - kw.length);
  const half = Math.floor(keep / 2);
  const start = Math.max(0, idx - half);
  const end = Math.min(raw.length, start + maxLen);
  let snippet = raw.slice(start, end);
  if (start > 0) snippet = `…${snippet}`;
  if (end < raw.length) snippet = `${snippet}…`;
  return snippet.trim();
}

export function matchConversation(keywordRaw: string, conversation: ConversationRecord, messages: MessageRecord[]): SearchMatch | null {
  const raw = keywordRaw.trim();
  if (!raw) return null;
  const kw = normalizeForSearch(raw);

  if (normalizeForSearch(conversation.title || "").includes(kw)) {
    return { type: "title", snippet: conversation.title || "未命名对话" };
  }

  for (const m of messages) {
    if (normalizeForSearch(m.content || "").includes(kw)) {
      return { type: "message", snippet: makeSnippet(m.content || "", raw) };
    }
  }

  return null;
}

