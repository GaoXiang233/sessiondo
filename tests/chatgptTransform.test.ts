import { describe, expect, it } from "vitest";
import { chatGptConversationToRecords, type ChatGptConversationRaw } from "../src/shared/chatgptTransform";

describe("chatgptTransform", () => {
  it("能把 ChatGPT conversation raw 转为可导出的记录", () => {
    const raw: ChatGptConversationRaw = {
      id: "abc-123",
      title: "测试对话",
      create_time: 1700000000,
      update_time: 1700000100,
      current_node: "n3",
      mapping: {
        n1: {
          id: "n1",
          parent: null,
          children: ["n2"],
          message: {
            author: { role: "system" },
            content: { content_type: "text", parts: ["系统提示"] },
            create_time: 1700000001
          }
        },
        n2: {
          id: "n2",
          parent: "n1",
          children: ["n3"],
          message: {
            author: { role: "user" },
            content: { content_type: "text", parts: ["你好"] },
            create_time: 1700000002
          }
        },
        n3: {
          id: "n3",
          parent: "n2",
          children: [],
          message: {
            author: { role: "assistant" },
            content: { content_type: "multimodal_text", parts: ["你好！", { any: "ignored" }] },
            create_time: 1700000003
          }
        }
      }
    };

    const { conversation, messages } = chatGptConversationToRecords(raw, "https://chatgpt.com");

    expect(conversation.id).toBe("c_chatgpt_abc-123");
    expect(conversation.title).toBe("测试对话");
    expect(conversation.sourceUrl).toBe("https://chatgpt.com/c/abc-123");
    expect(conversation.createdAt).toBe(1700000000 * 1000);
    expect(conversation.updatedAt).toBe(1700000100 * 1000);

    expect(messages.length).toBe(2);
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(messages[0].content).toBe("你好");
    expect(messages[0].createdAt).toBe(1700000002 * 1000);
    expect(messages[1].content).toBe("你好！");
    expect(messages[1].createdAt).toBe(1700000003 * 1000);

    expect(messages[0].id).not.toBe(messages[1].id);
  });
});

