import JSZip from "jszip";
import { conversationToJson, conversationToMarkdown, makeExportFileName } from "./export";
import type { ConversationRecord, MessageRecord } from "./types";

export type BulkExportFormat = "md" | "json";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function makeBulkExportZipFileName(format: BulkExportFormat, count: number, nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `sessiondo_bulk_${format}_${stamp}_${count}.zip`;
}

export function dedupeFileName(fileName: string, filenameMap: Map<string, number>): string {
  if (!filenameMap.has(fileName)) {
    filenameMap.set(fileName, 1);
    return fileName;
  }
  const count = filenameMap.get(fileName) ?? 1;
  filenameMap.set(fileName, count + 1);

  const dot = fileName.lastIndexOf(".");
  if (dot <= 0) return `${fileName} (${count})`;
  return `${fileName.slice(0, dot)} (${count})${fileName.slice(dot)}`;
}

export function addConversationExportToZip(
  zip: JSZip,
  filenameMap: Map<string, number>,
  conversation: ConversationRecord,
  messages: MessageRecord[],
  format: BulkExportFormat
): string {
  const baseName = makeExportFileName(conversation, format);
  const fileName = dedupeFileName(baseName, filenameMap);
  const content = format === "md" ? conversationToMarkdown(conversation, messages) : conversationToJson(conversation, messages);
  zip.file(fileName, content);
  return fileName;
}

export function createBulkExportZip(
  items: Array<{ conversation: ConversationRecord; messages: MessageRecord[] }>,
  format: BulkExportFormat
): JSZip {
  const zip = new JSZip();
  const filenameMap = new Map<string, number>();
  for (const item of items) {
    addConversationExportToZip(zip, filenameMap, item.conversation, item.messages, format);
  }
  return zip;
}
