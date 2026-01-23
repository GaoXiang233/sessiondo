import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { ConversationRecord, MessageRecord, Platform, TagRecord, UnixMillis } from "../shared/types";

interface SessiondoSchema extends DBSchema {
  conversations: {
    key: string;
    value: ConversationRecord;
    indexes: {
      "by-updatedAt": UnixMillis;
      "by-platform": Platform;
      "by-favorite": 0 | 1;
    };
  };
  messages: {
    key: string;
    value: MessageRecord;
    indexes: {
      "by-conversationId": string;
      "by-createdAt": UnixMillis;
    };
  };
  tags: {
    key: string;
    value: TagRecord;
    indexes: {
      "by-name": string;
    };
  };
}

const LEGACY_DB_NAME = "chat-memo";
const DB_NAME = "sessiondo";
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<SessiondoSchema>> | null = null;

function createStores(db: IDBPDatabase<SessiondoSchema>) {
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

async function indexedDbExists(name: string): Promise<boolean> {
  try {
    // Chrome/Edge 支持：无需副作用即可判断是否存在
    const anyIndexedDB = indexedDB as unknown as { databases?: () => Promise<Array<{ name?: string | null }>> };
    if (typeof anyIndexedDB.databases === "function") {
      const dbs = await anyIndexedDB.databases();
      return dbs.some((d) => d.name === name);
    }
  } catch {
    // ignore
  }

  // 兜底：通过 open 判断是否触发 onupgradeneeded（触发则表示不存在，会创建一个空库，再立即删掉）
  return await new Promise<boolean>((resolve) => {
    let existed = true;
    const req = indexedDB.open(name);
    req.onupgradeneeded = () => {
      existed = false;
    };
    req.onsuccess = () => {
      try {
        req.result.close();
      } catch {
        // ignore
      }
      if (!existed) {
        const del = indexedDB.deleteDatabase(name);
        del.onsuccess = () => resolve(false);
        del.onerror = () => resolve(false);
        del.onblocked = () => resolve(false);
        return;
      }
      resolve(true);
    };
    req.onerror = () => resolve(false);
  });
}

async function deleteIndexedDb(name: string): Promise<boolean> {
  return await new Promise<boolean>((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve(true);
    req.onerror = () => resolve(false);
    req.onblocked = () => resolve(false);
  });
}

async function openCurrentDb(): Promise<IDBPDatabase<SessiondoSchema>> {
  return await openDB<SessiondoSchema>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      createStores(db);
    }
  });
}

async function migrateLegacyDbIfNeeded(): Promise<IDBPDatabase<SessiondoSchema> | null> {
  const hasLegacy = await indexedDbExists(LEGACY_DB_NAME);
  if (!hasLegacy) return null;

  const legacyDb = await openDB<SessiondoSchema>(LEGACY_DB_NAME);
  const currentDb = await openCurrentDb();

  try {
    const [conversations, messages, tags] = await Promise.all([
      legacyDb.getAll("conversations"),
      legacyDb.getAll("messages"),
      legacyDb.getAll("tags")
    ]);

    const tx = currentDb.transaction(["conversations", "messages", "tags"], "readwrite");
    const convStore = tx.objectStore("conversations");
    const msgStore = tx.objectStore("messages");
    const tagStore = tx.objectStore("tags");

    for (const c of conversations) await convStore.put(c);
    for (const m of messages) await msgStore.put(m);
    for (const t of tags) await tagStore.put(t);
    await tx.done;

    // 迁移成功后尝试清理旧库；若被阻塞则保留，不影响使用。
    await deleteIndexedDb(LEGACY_DB_NAME);
  } finally {
    legacyDb.close();
  }

  return currentDb;
}

export function getDb(): Promise<IDBPDatabase<SessiondoSchema>> {
  if (!dbPromise) {
    dbPromise = (async () => {
      try {
        const migrated = await migrateLegacyDbIfNeeded();
        if (migrated) return migrated;
      } catch (e) {
        console.warn("[sessiondo] 旧库迁移失败，将继续使用新库（旧库数据仍保留）", e);
      }
      return await openCurrentDb();
    })();
  }
  return dbPromise;
}

export async function upsertConversation(conversation: ConversationRecord): Promise<void> {
  const db = await getDb();
  await db.put("conversations", conversation);
}

export async function getConversation(conversationId: string): Promise<ConversationRecord | undefined> {
  const db = await getDb();
  return db.get("conversations", conversationId);
}

export async function listConversations(): Promise<ConversationRecord[]> {
  const db = await getDb();
  const conversations = await db.getAllFromIndex("conversations", "by-updatedAt");
  return conversations.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function putMessages(messages: MessageRecord[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction("messages", "readwrite");
  for (const message of messages) {
    await tx.store.put(message);
  }
  await tx.done;
}

export async function listMessages(conversationId: string): Promise<MessageRecord[]> {
  const db = await getDb();
  const index = db.transaction("messages").store.index("by-conversationId");
  const messages = await index.getAll(conversationId);
  return messages.sort((a, b) => a.createdAt - b.createdAt);
}

export async function clearAllData(): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(["conversations", "messages", "tags"], "readwrite");
  await Promise.all([tx.objectStore("conversations").clear(), tx.objectStore("messages").clear(), tx.objectStore("tags").clear()]);
  await tx.done;
}

export async function deleteConversation(conversationId: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(["conversations", "messages"], "readwrite");
  await tx.objectStore("conversations").delete(conversationId);

  const index = tx.objectStore("messages").index("by-conversationId");
  let cursor = await index.openCursor(conversationId);
  while (cursor) {
    await cursor.delete();
    cursor = await cursor.continue();
  }

  await tx.done;
}

export async function deleteConversations(conversationIds: string[]): Promise<void> {
  const db = await getDb();
  const ids = Array.from(new Set(conversationIds.filter(Boolean)));
  if (ids.length === 0) return;

  const tx = db.transaction(["conversations", "messages"], "readwrite");
  const convStore = tx.objectStore("conversations");
  const msgIndex = tx.objectStore("messages").index("by-conversationId");

  for (const id of ids) {
    await convStore.delete(id);
    let cursor = await msgIndex.openCursor(id);
    while (cursor) {
      await cursor.delete();
      cursor = await cursor.continue();
    }
  }

  await tx.done;
}

export async function patchConversation(
  conversationId: string,
  patch: Partial<Pick<ConversationRecord, "title" | "sourceUrl" | "isFavorite" | "note" | "tagIds" | "updatedAt">>
): Promise<ConversationRecord | undefined> {
  const db = await getDb();
  const existing = await db.get("conversations", conversationId);
  if (!existing) return undefined;
  const next: ConversationRecord = {
    ...existing,
    ...patch,
    updatedAt: patch.updatedAt ?? Date.now()
  };
  await db.put("conversations", next);
  return next;
}

function createId(prefix: string): string {
  try {
    const uuid = globalThis.crypto?.randomUUID?.();
    if (uuid) return `${prefix}_${uuid}`;
  } catch {
    // ignore
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeTagName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

export async function listTags(): Promise<TagRecord[]> {
  const db = await getDb();
  const tags = await db.getAll("tags");
  return tags.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function createTag(name: string): Promise<TagRecord> {
  const db = await getDb();
  const normalized = normalizeTagName(name);
  if (!normalized) throw new Error("标签名不能为空");

  const existing = await db.getFromIndex("tags", "by-name", normalized);
  if (existing) return existing;

  const tags = await db.getAll("tags");
  if (tags.length >= 20) throw new Error("标签数量已达上限（20）");

  const now = Date.now();
  const tag: TagRecord = { id: createId("tag"), name: normalized, createdAt: now, updatedAt: now };
  await db.put("tags", tag);
  return tag;
}

export async function renameTag(tagId: string, name: string): Promise<TagRecord | undefined> {
  const db = await getDb();
  const normalized = normalizeTagName(name);
  if (!normalized) throw new Error("标签名不能为空");

  const tag = await db.get("tags", tagId);
  if (!tag) return undefined;

  const existing = await db.getFromIndex("tags", "by-name", normalized);
  if (existing && existing.id !== tagId) throw new Error("标签名已存在");

  const next: TagRecord = { ...tag, name: normalized, updatedAt: Date.now() };
  await db.put("tags", next);
  return next;
}

export async function deleteTag(tagId: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(["tags", "conversations"], "readwrite");
  await tx.objectStore("tags").delete(tagId);

  const conversations = await tx.objectStore("conversations").getAll();
  for (const conv of conversations) {
    if (!conv.tagIds?.includes(tagId)) continue;
    const next: ConversationRecord = { ...conv, tagIds: conv.tagIds.filter((id) => id !== tagId), updatedAt: Date.now() };
    await tx.objectStore("conversations").put(next);
  }

  await tx.done;
}
