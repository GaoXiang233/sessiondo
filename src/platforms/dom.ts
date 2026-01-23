import type { MessageRole } from "../shared/types";

export type ParsedMessage = { role: MessageRole; content: string; createdAt: number };

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function cleanTitle(input: string, siteNames: string[]): string {
  let t = input.trim();
  if (!t) return "";
  for (const name of siteNames) {
    const n = escapeRegExp(name);
    t = t.replace(new RegExp(`\\s*-\\s*${n}\\s*$`, "i"), "").replace(new RegExp(`^${n}\\s*-\\s*`, "i"), "").trim();
  }
  return t;
}

type ExtractOptions = { preserveLineBreaks?: boolean };

export function extractContentWithCodeFences(root: HTMLElement, options?: ExtractOptions): string {
  const doc = root.ownerDocument;
  const clone = root.cloneNode(true) as HTMLElement;

  const noiseSelectors = ["button", "svg", "path", "textarea", "input", "select", "option", "[aria-hidden=\"true\"]"];
  for (const el of Array.from(clone.querySelectorAll(noiseSelectors.join(",")))) {
    el.remove();
  }

  const pres = Array.from(clone.querySelectorAll("pre"));
  for (const pre of pres) {
    const codeEl = pre.querySelector("code") ?? pre;
    const codeText = (codeEl.textContent || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trimEnd();
    const lang = detectLanguage(codeEl);
    const fence = `\n\`\`\`${lang}\n${codeText}\n\`\`\`\n`;

    const placeholder = doc.createElement("div");
    placeholder.textContent = fence;
    pre.replaceWith(placeholder);
  }

  const rawSource = options?.preserveLineBreaks ? (clone as HTMLElement).innerText : clone.textContent || "";
  const raw = rawSource.replace(/\u00a0/g, " ").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  return raw.replace(/\n{3,}/g, "\n\n").trim();
}

export function guessRole(el: HTMLElement): MessageRole {
  const roleAttr =
    (el.getAttribute("data-message-author-role") ||
      el.getAttribute("data-role") ||
      el.getAttribute("data-author") ||
      el.getAttribute("data-sender") ||
      "") + "";
  const combined = `${roleAttr} ${(el.getAttribute("data-testid") || "")} ${(el.getAttribute("aria-label") || "")} ${el.className || ""}`.toLowerCase();

  if (combined.includes("assistant") || combined.includes("bot") || combined.includes("ai")) return "assistant";
  if (combined.includes("user") || combined.includes("human") || combined.includes("me")) return "user";
  return "system";
}

function detectLanguage(codeEl: Element): string {
  const className = codeEl.getAttribute("class") || "";
  const match = className.match(/language-([a-z0-9_+-]+)/i);
  return match?.[1] ? match[1] : "";
}

