import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { createBulkExportZip, makeBulkExportZipFileName } from "../src/shared/bulkExport";
import { makeExportFileName } from "../src/shared/export";
import type { ConversationRecord, MessageRecord } from "../src/shared/types";

describe("bulkExport", () => {
  it("zip 内文件名会自动去重", async () => {
    const updatedAt = new Date("2026-01-20T10:35:00").getTime();
    const conversationA: ConversationRecord = {
      id: "c_a",
      platform: "chatgpt",
      title: "同名对话",
      sourceUrl: "https://chatgpt.com/c/a",
      createdAt: updatedAt - 1000,
      updatedAt,
      isFavorite: false,
      note: "",
      tagIds: []
    };
    const conversationB: ConversationRecord = {
      ...conversationA,
      id: "c_b",
      sourceUrl: "https://chatgpt.com/c/b"
    };
    const messages: MessageRecord[] = [{ id: "m1", conversationId: conversationA.id, role: "user", content: "hi", createdAt: updatedAt }];

    const zip = createBulkExportZip(
      [
        { conversation: conversationA, messages },
        { conversation: conversationB, messages }
      ],
      "md"
    );
    const data = await zip.generateAsync({ type: "uint8array" });
    const loaded = await JSZip.loadAsync(data);
    const names = Object.keys(loaded.files).sort();

    const base = makeExportFileName(conversationA, "md");
    const dup = base.replace(/\.md$/, " (1).md");
    expect(names).toContain(base);
    expect(names).toContain(dup);

    const md = await loaded.file(base)?.async("string");
    expect(md).toContain("# 同名对话");
  });

  it("zip 文件名包含格式与数量", () => {
    const name = makeBulkExportZipFileName("json", 3, new Date("2026-01-20T10:35:00").getTime());
    expect(name).toContain("sessiondo_bulk_json_");
    expect(name.endsWith("_3.zip")).toBe(true);
  });
});
