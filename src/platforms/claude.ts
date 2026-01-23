import { cleanTitle, extractContentWithCodeFences, guessRole, type ParsedMessage } from "./dom";

export function parseClaudeConversation(document: Document): { title: string; messages: ParsedMessage[] } | null {
  const root = document.querySelector("main") ?? document.body;
  const selectors = [
    '[data-testid="conversation-turn"]',
    '[data-testid="chat-message"]',
    '[data-testid*="message"]',
    "[data-message-author-role]",
    '[data-role="assistant"], [data-role="user"]',
    "[data-author]",
    "[data-sender]",
    'div[role="article"]',
    "article"
  ];

  for (const selector of selectors) {
    const nodes = Array.from(root.querySelectorAll<HTMLElement>(selector));
    if (nodes.length === 0) continue;

    const messages: ParsedMessage[] = [];
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i];
      const content = extractContentWithCodeFences(el);
      if (!content) continue;
      const role = guessRole(el);
      messages.push({ role, content, createdAt: i });
    }

    if (messages.length > 0) {
      const title = cleanTitle(document.title || "", ["Claude", "claude.ai"]) || "未命名对话";
      return { title, messages };
    }
  }

  return null;
}
