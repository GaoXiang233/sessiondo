export type Platform = "chatgpt" | "claude" | "gemini" | "deepseek";

export type MessageRole = "user" | "assistant" | "system";

export type UnixMillis = number;

export interface ConversationRecord {
  id: string;
  platform: Platform;
  title: string;
  sourceUrl: string;
  createdAt: UnixMillis;
  updatedAt: UnixMillis;
  messageCount?: number;
  lastMessagePreview?: string;
  lastMessageRole?: MessageRole;
  isFavorite: boolean;
  note: string;
  tagIds: string[];
}

export interface MessageRecord {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  createdAt: UnixMillis;
}

export interface TagRecord {
  id: string;
  name: string;
  createdAt: UnixMillis;
  updatedAt: UnixMillis;
}

export type CaptureSnapshot = {
  platform: Platform;
  sourceUrl: string;
  title: string;
  capturedAt: UnixMillis;
  messages: Array<{
    role: MessageRole;
    content: string;
    createdAt: UnixMillis;
  }>;
};

export type RuntimeMessage =
  | { type: "CAPTURE_SNAPSHOT"; payload: CaptureSnapshot }
  | { type: "OPEN_PANEL" }
  | { type: "PING" }
  | { type: "GET_CHATGPT_TOKEN" };
