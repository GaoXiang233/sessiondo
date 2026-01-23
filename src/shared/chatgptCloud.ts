export const CHATGPT_CLOUD_TOKEN_STORAGE_KEY = "sessiondo_chatgpt_access_token_v1";

export type ChatGptCloudTokenRecord = {
  token: string;
  capturedAt: number;
  origin: string;
};

