import type { Platform } from "./types";

export type ExportFormat = "md" | "json";

export interface ChatMemoSettings {
  autoCaptureEnabled: boolean;
  floatingBadgeEnabled: boolean;
  exportDefaultFormat: ExportFormat;
  enabledPlatforms: Record<Platform, boolean>;
}

export type ChatMemoSettingsPatch = Partial<Omit<ChatMemoSettings, "enabledPlatforms">> & {
  enabledPlatforms?: Partial<Record<Platform, boolean>>;
};

export const SETTINGS_STORAGE_KEY = "chatMemoSettings";

export const DEFAULT_SETTINGS: ChatMemoSettings = {
  autoCaptureEnabled: true,
  floatingBadgeEnabled: true,
  exportDefaultFormat: "md",
  enabledPlatforms: {
    chatgpt: true,
    claude: true,
    gemini: true,
    deepseek: true
  }
};

function normalizeSettings(input: unknown): ChatMemoSettings {
  const raw = (input && typeof input === "object" ? (input as Partial<ChatMemoSettings>) : {}) as Partial<ChatMemoSettings>;
  const enabledPlatforms = (raw.enabledPlatforms && typeof raw.enabledPlatforms === "object" ? raw.enabledPlatforms : {}) as Partial<
    Record<Platform, boolean>
  >;

  return {
    autoCaptureEnabled: raw.autoCaptureEnabled ?? DEFAULT_SETTINGS.autoCaptureEnabled,
    floatingBadgeEnabled: raw.floatingBadgeEnabled ?? DEFAULT_SETTINGS.floatingBadgeEnabled,
    exportDefaultFormat: raw.exportDefaultFormat === "json" ? "json" : "md",
    enabledPlatforms: {
      chatgpt: enabledPlatforms.chatgpt ?? DEFAULT_SETTINGS.enabledPlatforms.chatgpt,
      claude: enabledPlatforms.claude ?? DEFAULT_SETTINGS.enabledPlatforms.claude,
      gemini: enabledPlatforms.gemini ?? DEFAULT_SETTINGS.enabledPlatforms.gemini,
      deepseek: enabledPlatforms.deepseek ?? DEFAULT_SETTINGS.enabledPlatforms.deepseek
    }
  };
}

export async function getSettings(): Promise<ChatMemoSettings> {
  try {
    const result = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
    return normalizeSettings(result[SETTINGS_STORAGE_KEY]);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(settings: ChatMemoSettings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: settings });
}

export async function updateSettings(patch: ChatMemoSettingsPatch): Promise<ChatMemoSettings> {
  const current = await getSettings();
  const next: ChatMemoSettings = normalizeSettings({
    ...current,
    ...patch,
    enabledPlatforms: {
      ...current.enabledPlatforms,
      ...(patch.enabledPlatforms ?? {})
    }
  });
  await saveSettings(next);
  return next;
}
