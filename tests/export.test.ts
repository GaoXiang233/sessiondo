import { describe, expect, it } from "vitest";
import { conversationToJson, conversationToMarkdown, makeExportFileName } from "../src/shared/export";
import type { ConversationRecord, MessageRecord } from "../src/shared/types";

describe("export", () => {
  it("Markdown 导出结构符合预期", () => {
    const now = new Date("2026-01-20T10:35:00").getTime();
    const conversation: ConversationRecord = {
      id: "c_x",
      platform: "chatgpt",
      title: "对话标题（未命名对话）",
      sourceUrl: "https://chatgpt.com/c/abc",
      createdAt: new Date("2026-01-20T10:02:00").getTime(),
      updatedAt: now,
      isFavorite: false,
      note: "",
      tagIds: []
    };
    const messages: MessageRecord[] = [
      { id: "m1", conversationId: conversation.id, role: "user", content: "我想做一个浏览器插件，自动保存多AI对话。", createdAt: conversation.createdAt },
      { id: "m2", conversationId: conversation.id, role: "assistant", content: "你可以用 Manifest V3 + content script...", createdAt: conversation.createdAt + 1000 }
    ];

    const md = conversationToMarkdown(conversation, messages);
    expect(md).toContain(`# ${conversation.title}`);
    expect(md).toContain("- Platform: ChatGPT");
    expect(md).toContain(`- URL: ${conversation.sourceUrl}`);
    expect(md).toContain("## User");
    expect(md).toContain(messages[0].content);
    expect(md).toContain("## Assistant");
    expect(md).toContain(messages[1].content);
    expect(md.endsWith("\n")).toBe(true);
  });

  it("JSON 导出可解析且包含数据", () => {
    const conversation: ConversationRecord = {
      id: "c_x",
      platform: "deepseek",
      title: "示例",
      sourceUrl: "https://chat.deepseek.com/",
      createdAt: 1,
      updatedAt: 2,
      isFavorite: true,
      note: "n",
      tagIds: ["t1"]
    };
    const messages: MessageRecord[] = [{ id: "m1", conversationId: conversation.id, role: "system", content: "hello", createdAt: 1 }];
    const json = conversationToJson(conversation, messages);
    const parsed = JSON.parse(json) as { conversation: ConversationRecord; messages: MessageRecord[] };
    expect(parsed.conversation.id).toBe(conversation.id);
    expect(parsed.messages.length).toBe(1);
  });

  it("文件名包含平台与后缀", () => {
    const conversation: ConversationRecord = {
      id: "c_x",
      platform: "gemini",
      title: "示例/标题",
      sourceUrl: "https://gemini.google.com/",
      createdAt: 1,
      updatedAt: 2,
      isFavorite: false,
      note: "",
      tagIds: []
    };
    const name = makeExportFileName(conversation, "md");
    expect(name).toContain("sessiondo_gemini_");
    expect(name.endsWith(".md")).toBe(true);
  });
});
