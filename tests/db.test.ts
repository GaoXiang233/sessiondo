import { describe, expect, it } from "vitest";
import {
  clearAllData,
  createTag,
  deleteConversation,
  deleteTag,
  getConversation,
  listConversations,
  listMessages,
  listTags,
  patchConversation,
  putMessages,
  renameTag,
  upsertConversation
} from "../src/db/sessiondoDb";
import { stableId } from "../src/shared/hash";
import type { ConversationRecord, MessageRecord } from "../src/shared/types";

describe("chatMemoDb", () => {
  it("可以写入并读取对话与消息", async () => {
    await clearAllData();
    const conversationId = stableId("c", ["chatgpt", "示例", "https://chatgpt.com/"]);
    const now = Date.now();
    const conversation: ConversationRecord = {
      id: conversationId,
      platform: "chatgpt",
      title: "示例",
      sourceUrl: "https://chatgpt.com/",
      createdAt: now - 1000,
      updatedAt: now,
      isFavorite: false,
      note: "",
      tagIds: []
    };
    await upsertConversation(conversation);

    const m1: MessageRecord = {
      id: stableId("m", [conversationId, "user", String(now - 800), "hi"]),
      conversationId,
      role: "user",
      content: "hi",
      createdAt: now - 800
    };
    const m2: MessageRecord = {
      id: stableId("m", [conversationId, "assistant", String(now - 500), "hello"]),
      conversationId,
      role: "assistant",
      content: "hello",
      createdAt: now - 500
    };
    await putMessages([m1, m2]);

    const c = await getConversation(conversationId);
    expect(c?.title).toBe("示例");

    const conversations = await listConversations();
    expect(conversations.length).toBe(1);

    const messages = await listMessages(conversationId);
    expect(messages.map((m) => m.content)).toEqual(["hi", "hello"]);
  });

  it("删除对话会同时删除消息", async () => {
    await clearAllData();
    const conversationId = stableId("c", ["chatgpt", "示例", "https://chatgpt.com/"]);
    const now = Date.now();
    const conversation: ConversationRecord = {
      id: conversationId,
      platform: "chatgpt",
      title: "示例",
      sourceUrl: "https://chatgpt.com/",
      createdAt: now - 1000,
      updatedAt: now,
      isFavorite: false,
      note: "",
      tagIds: []
    };
    await upsertConversation(conversation);

    const m1: MessageRecord = {
      id: stableId("m", [conversationId, "user", String(now - 800), "hi"]),
      conversationId,
      role: "user",
      content: "hi",
      createdAt: now - 800
    };
    await putMessages([m1]);

    await deleteConversation(conversationId);
    expect(await getConversation(conversationId)).toBeUndefined();
    expect((await listConversations()).length).toBe(0);
    expect((await listMessages(conversationId)).length).toBe(0);
  });

  it("标签 CRUD 会影响对话绑定", async () => {
    await clearAllData();
    const conversationId = stableId("c", ["chatgpt", "示例", "https://chatgpt.com/"]);
    const now = Date.now();
    const conversation: ConversationRecord = {
      id: conversationId,
      platform: "chatgpt",
      title: "示例",
      sourceUrl: "https://chatgpt.com/",
      createdAt: now - 1000,
      updatedAt: now,
      isFavorite: false,
      note: "",
      tagIds: []
    };
    await upsertConversation(conversation);

    const t1 = await createTag("标签 1");
    const t2 = await createTag("标签 2");
    await patchConversation(conversationId, { tagIds: [t1.id, t2.id] });

    const tags = await listTags();
    expect(tags.length).toBe(2);

    await renameTag(t2.id, "标签 2a");
    const tagsAfterRename = await listTags();
    expect(tagsAfterRename.some((t) => t.name === "标签 2a")).toBe(true);

    await deleteTag(t1.id);
    const c = await getConversation(conversationId);
    expect(c?.tagIds).toEqual([t2.id]);
  });
});
