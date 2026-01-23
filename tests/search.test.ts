import { describe, expect, it } from "vitest";
import { makeSnippet, matchConversation } from "../src/shared/search";
import type { ConversationRecord, MessageRecord } from "../src/shared/types";

describe("search", () => {
  it("makeSnippet 会在命中附近截断并保留关键词", () => {
    const content = "前缀内容很长很长很长，关键字在这里，然后还有很多后缀内容很长很长很长。";
    const snippet = makeSnippet(content, "关键字", 16);
    expect(snippet).toContain("关键字");
    expect(snippet.length).toBeLessThanOrEqual(18);
  });

  it("matchConversation 优先标题命中", () => {
    const conversation: ConversationRecord = {
      id: "c_x",
      platform: "chatgpt",
      title: "这里包含关键字",
      sourceUrl: "https://chatgpt.com/",
      createdAt: 1,
      updatedAt: 2,
      isFavorite: false,
      note: "",
      tagIds: []
    };
    const messages: MessageRecord[] = [{ id: "m1", conversationId: conversation.id, role: "user", content: "不相关", createdAt: 1 }];
    const match = matchConversation("关键字", conversation, messages);
    expect(match?.type).toBe("title");
  });

  it("matchConversation 可命中消息内容", () => {
    const conversation: ConversationRecord = {
      id: "c_x",
      platform: "chatgpt",
      title: "不相关",
      sourceUrl: "https://chatgpt.com/",
      createdAt: 1,
      updatedAt: 2,
      isFavorite: false,
      note: "",
      tagIds: []
    };
    const messages: MessageRecord[] = [
      { id: "m1", conversationId: conversation.id, role: "user", content: "第一条", createdAt: 1 },
      { id: "m2", conversationId: conversation.id, role: "assistant", content: "第二条包含关键词内容", createdAt: 2 }
    ];
    const match = matchConversation("关键词", conversation, messages);
    expect(match?.type).toBe("message");
    expect(match?.snippet).toContain("关键词");
  });
});

