import type { Platform } from "./types";

export type ExportFormat = "md" | "json" | "txt";

export type ThemeMode = "light" | "dark" | "system";

export type SortField = "updatedAt" | "createdAt" | "title" | "messageCount";

export type SortDirection = "asc" | "desc";

export type FilterType = "all" | "favorite" | Platform;

export interface ChatMemoSettings {
  autoCaptureEnabled: boolean;
  floatingBadgeEnabled: boolean;
  exportDefaultFormat: ExportFormat;
  enabledPlatforms: Record<Platform, boolean>;
  themeMode: ThemeMode;
  filenamePattern: string;
  defaultSortField: SortField;
  defaultSortDirection: SortDirection;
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
  },
  themeMode: "system",
  filenamePattern: "sessiondo_{platform}_{date}_{title}",
  defaultSortField: "updatedAt",
  defaultSortDirection: "desc"
};

function normalizeThemeMode(input: unknown): ThemeMode {
  if (input === "light" || input === "dark" || input === "system") return input;
  return DEFAULT_SETTINGS.themeMode;
}

function normalizeExportFormat(input: unknown): ExportFormat {
  if (input === "md" || input === "json" || input === "txt") return input;
  return DEFAULT_SETTINGS.exportDefaultFormat;
}

function normalizeSettings(input: unknown): ChatMemoSettings {
  const raw = (input && typeof input === "object" ? (input as Partial<ChatMemoSettings>) : {}) as Partial<ChatMemoSettings>;
  const enabledPlatforms = (raw.enabledPlatforms && typeof raw.enabledPlatforms === "object" ? raw.enabledPlatforms : {}) as Partial<
    Record<Platform, boolean>
  >;

  return {
    autoCaptureEnabled: raw.autoCaptureEnabled ?? DEFAULT_SETTINGS.autoCaptureEnabled,
    floatingBadgeEnabled: raw.floatingBadgeEnabled ?? DEFAULT_SETTINGS.floatingBadgeEnabled,
    exportDefaultFormat: normalizeExportFormat(raw.exportDefaultFormat),
    enabledPlatforms: {
      chatgpt: enabledPlatforms.chatgpt ?? DEFAULT_SETTINGS.enabledPlatforms.chatgpt,
      claude: enabledPlatforms.claude ?? DEFAULT_SETTINGS.enabledPlatforms.claude,
      gemini: enabledPlatforms.gemini ?? DEFAULT_SETTINGS.enabledPlatforms.gemini,
      deepseek: enabledPlatforms.deepseek ?? DEFAULT_SETTINGS.enabledPlatforms.deepseek
    },
    themeMode: normalizeThemeMode(raw.themeMode),
    filenamePattern: raw.filenamePattern ?? DEFAULT_SETTINGS.filenamePattern,
    defaultSortField: raw.defaultSortField ?? DEFAULT_SETTINGS.defaultSortField,
    defaultSortDirection: raw.defaultSortDirection ?? DEFAULT_SETTINGS.defaultSortDirection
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

export function applyTheme(themeMode: ThemeMode): void {
  const root = document.documentElement;
  root.classList.remove("theme-dark", "theme-light");

  if (themeMode === "system") {
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    if (prefersDark) {
      root.classList.add("theme-dark");
    }
  } else if (themeMode === "dark") {
    root.classList.add("theme-dark");
  }
}

export function setupThemeListener(): void {
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", async () => {
    const settings = await getSettings();
    if (settings.themeMode === "system") {
      applyTheme(settings.themeMode);
    }
  });
}
