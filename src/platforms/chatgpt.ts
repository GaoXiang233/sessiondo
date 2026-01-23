import { cleanTitle, extractContentWithCodeFences, type ParsedMessage } from "./dom";

export function parseChatGptConversation(document: Document): { title: string; messages: ParsedMessage[] } | null {
  const messageNodes = Array.from(document.querySelectorAll<HTMLElement>("[data-message-author-role]"));
  if (messageNodes.length === 0) return null;

  const title = cleanTitle(document.title || "", ["ChatGPT"]) || "未命名对话";
  const messages: ParsedMessage[] = [];

  for (let i = 0; i < messageNodes.length; i += 1) {
    const el = messageNodes[i];
    const roleAttr = (el.getAttribute("data-message-author-role") || "").toLowerCase();
    const role = roleAttr === "assistant" ? "assistant" : roleAttr === "user" ? "user" : "system";
    const content = extractContentWithCodeFences(el);
    if (!content) continue;
    messages.push({ role, content, createdAt: i });
  }

  return { title, messages };
}
