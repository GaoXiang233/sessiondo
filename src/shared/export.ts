import type { ConversationRecord, MessageRecord, Platform } from "./types";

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

export function makeExportFileName(conversation: ConversationRecord, ext: "md" | "json"): string {
  const d = new Date(conversation.updatedAt || Date.now());
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  const title = sanitizeFileNameSegment(conversation.title || "未命名对话");
  return `sessiondo_${conversation.platform}_${stamp}_${title}.${ext}`;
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

export function conversationToJson(conversation: ConversationRecord, messages: MessageRecord[]): string {
  return JSON.stringify({ conversation, messages }, null, 2) + "\n";
}
