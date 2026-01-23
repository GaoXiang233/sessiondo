import { cleanTitle, extractContentWithCodeFences, guessRole, type ParsedMessage } from "./dom";

const ROLE_HINT_SELECTOR = "[data-message-author-role],[data-role],[data-author],[data-sender],.assistant,.user,.ai,.bot,.human,.me";

function pickMessageNodes(root: HTMLElement, selector: string): HTMLElement[] {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(selector));
  if (nodes.length <= 1) return nodes;
  return nodes.filter((node) => !nodes.some((other) => other !== node && other.contains(node)));
}

export function parseDeepSeekConversation(document: Document): { title: string; messages: ParsedMessage[] } | null {
  const root = document.querySelector("main") ?? document.body;
  const title = cleanTitle(document.title || "", ["DeepSeek"]) || "未命名对话";
  const selectors = [
    '[data-message-author-role]',
    '[data-role="user"], [data-role="assistant"]',
    '[data-role]',
    '[data-author], [data-sender]',
    '[data-testid*="message"], [data-testid*="chat-message"], [data-testid*="conversation"]',
    '.chat-message, .message, .message-item, .chat-item, .conversation-message, .ds-message',
    'div[role="article"], article',
    '.ds-markdown'
  ];

  let fallback: ParsedMessage[] | null = null;

  for (const selector of selectors) {
    const nodes = pickMessageNodes(root, selector);
    if (nodes.length === 0) continue;

    const messages: ParsedMessage[] = [];
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i];
      const content = extractContentWithCodeFences(el, { preserveLineBreaks: true });
      if (!content) continue;
      const roleHost = el.closest<HTMLElement>(ROLE_HINT_SELECTOR) ?? el.querySelector<HTMLElement>(ROLE_HINT_SELECTOR) ?? el;
      const role = guessRole(roleHost);
      messages.push({ role, content, createdAt: i });
    }

    if (messages.length === 0) continue;
    const hasUser = messages.some((m) => m.role === "user");
    const hasAssistant = messages.some((m) => m.role === "assistant");
    if (hasUser && hasAssistant) return { title, messages };

    if (!fallback || messages.length > fallback.length) {
      fallback = messages;
    }
  }

  if (fallback) return { title, messages: fallback };
  return null;
}
