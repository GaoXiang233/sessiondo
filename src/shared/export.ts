import type { ConversationRecord, MessageRecord, Platform } from "./types";

export type ExportFormat = "md" | "json" | "txt";

function platformLabel(p: Platform): string {
  if (p === "chatgpt") return "ChatGPT";
  if (p === "claude") return "Claude";
  if (p === "gemini") return "Gemini";
  if (p === "deepseek") return "DeepSeek";
  return p;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatUnixMillis(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function sanitizeFileNameSegment(input: string): string {
  const trimmed = input.trim();
  const safe = trimmed.replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, " ");
  return safe.slice(0, 80) || "未命名对话";
}

export function makeExportFileName(
  conversation: ConversationRecord,
  ext: ExportFormat,
  pattern?: string
): string {
  const d = new Date(conversation.updatedAt || Date.now());
  const dateStr = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const timeStr = `${pad(d.getHours())}${pad(d.getMinutes())}`;
  const platform = platformLabel(conversation.platform);
  const title = sanitizeFileNameSegment(conversation.title || "未命名对话");
  const messageCount = conversation.messageCount ?? 0;

  let baseName = pattern || "sessiondo_{platform}_{date}_{title}";
  baseName = baseName
    .replace(/\{title\}/gi, title)
    .replace(/\{platform\}/gi, platform)
    .replace(/\{date\}/gi, dateStr)
    .replace(/\{time\}/gi, timeStr)
    .replace(/\{count\}/gi, String(messageCount));

  return `${sanitizeFileNameSegment(baseName)}.${ext}`;
}

export function conversationToMarkdown(conversation: ConversationRecord, messages: MessageRecord[]): string {
  const title = conversation.title || "未命名对话";
  const header = [
    `# ${title}`,
    `- Platform: ${platformLabel(conversation.platform)}`,
    `- URL: ${conversation.sourceUrl || ""}`,
    `- Time: ${formatUnixMillis(conversation.createdAt)} ~ ${formatUnixMillis(conversation.updatedAt)}`,
    ""
  ].join("\n");

  const body = messages
    .map((m) => {
      const role = m.role === "assistant" ? "Assistant" : m.role === "user" ? "User" : "System";
      const content = (m.content || "").trim();
      return [`## ${role}`, content, ""].join("\n");
    })
    .join("\n");

  return `${header}\n${body}`.trimEnd() + "\n";
}

export function conversationToText(conversation: ConversationRecord, messages: MessageRecord[]): string {
  const title = conversation.title || "未命名对话";
  const header = [
    title,
    "=".repeat(Math.min(60, title.length)),
    `平台: ${platformLabel(conversation.platform)}`,
    `链接: ${conversation.sourceUrl || ""}`,
    `时间: ${formatUnixMillis(conversation.createdAt)} ~ ${formatUnixMillis(conversation.updatedAt)}`,
    ""
  ].join("\n");

  const body = messages
    .map((m) => {
      const role = m.role === "assistant" ? "【AI 回复" : m.role === "user" ? "【用户提问】" : "【系统】";
      const content = (m.content || "").trim();
      return [role, content, "---", ""].join("\n");
    })
    .join("\n");

  return `${header}\n${body}`.trimEnd() + "\n";
}

export function conversationToJson(conversation: ConversationRecord, messages: MessageRecord[]): string {
  return JSON.stringify({ conversation, messages }, null, 2) + "\n";
}

export function formatToContent(
  format: ExportFormat,
  conversation: ConversationRecord,
  messages: MessageRecord[]
): string {
  switch (format) {
    case "txt":
      return conversationToText(conversation, messages);
    case "json":
      return conversationToJson(conversation, messages);
    case "md":
    default:
      return conversationToMarkdown(conversation, messages);
  }
}

export function formatToMimeType(format: ExportFormat): string {
  switch (format) {
    case "json":
      return "application/json;charset=utf-8";
    case "txt":
      return "text/plain;charset=utf-8";
    case "md":
    default:
      return "text/markdown;charset=utf-8";
  }
}
