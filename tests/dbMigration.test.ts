import { openDB } from "idb";
import { describe, expect, it, vi } from "vitest";
import { stableId } from "../src/shared/hash";
import type { ConversationRecord, MessageRecord, TagRecord } from "../src/shared/types";

function deleteDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

async function createLegacyDbWithData() {
  const legacyDb = await openDB("chat-memo", 1, {
    upgrade(db) {
      const conversationStore = db.createObjectStore("conversations", { keyPath: "id" });
      conversationStore.createIndex("by-updatedAt", "updatedAt");
      conversationStore.createIndex("by-platform", "platform");
      conversationStore.createIndex("by-favorite", "isFavorite");

      const messageStore = db.createObjectStore("messages", { keyPath: "id" });
      messageStore.createIndex("by-conversationId", "conversationId");
      messageStore.createIndex("by-createdAt", "createdAt");

      const tagStore = db.createObjectStore("tags", { keyPath: "id" });
      tagStore.createIndex("by-name", "name", { unique: true });
    }
  });

  const now = Date.now();
  const conversationId = stableId("c", ["chatgpt", "迁移测试", "https://chatgpt.com/c/migrate"]);
  const conversation: ConversationRecord = {
    id: conversationId,
    platform: "chatgpt",
    title: "迁移测试",
    sourceUrl: "https://chatgpt.com/c/migrate",
    createdAt: now - 1000,
    updatedAt: now,
    messageCount: 2,
    lastMessagePreview: "hello",
    lastMessageRole: "assistant",
    isFavorite: true,
    note: "n",
    tagIds: ["tag_1"]
  };

  const messages: MessageRecord[] = [
    { id: stableId("m", [conversationId, "user", String(now - 900)]), conversationId, role: "user", content: "hi", createdAt: now - 900 },
    { id: stableId("m", [conversationId, "assistant", String(now - 800)]), conversationId, role: "assistant", content: "hello", createdAt: now - 800 }
  ];

  const tag: TagRecord = { id: "tag_1", name: "标签 1", createdAt: now - 5000, updatedAt: now - 4000 };

  await legacyDb.put("conversations", conversation);
  for (const m of messages) await legacyDb.put("messages", m);
  await legacyDb.put("tags", tag);
  legacyDb.close();

  return { conversationId };
}

describe("dbMigration", () => {
  it("会将 chat-memo 迁移到 sessiondo", async () => {
    await deleteDb("chat-memo");
    await deleteDb("sessiondo");

    const { conversationId } = await createLegacyDbWithData();

    vi.resetModules();
    const db = await import("../src/db/sessiondoDb");

    const conversations = await db.listConversations();
    expect(conversations.length).toBe(1);
    expect(conversations[0]?.id).toBe(conversationId);
    expect(conversations[0]?.isFavorite).toBe(true);

    const messages = await db.listMessages(conversationId);
    expect(messages.map((m) => m.content)).toEqual(["hi", "hello"]);

    const tags = await db.listTags();
    expect(tags.length).toBe(1);
    expect(tags[0]?.name).toBe("标签 1");
  });
});
