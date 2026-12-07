import { create } from "zustand";
import type { ConnectionProfile } from "@/bindings";

interface PersistedSettings {
  dark: boolean;
  tablePageSize: number;
  queryPageSize: number;
  defaultTimeoutMs: number;
  timezone: string;
  dbColors: Record<string, string>;
  sidebarWidth: number;
}

const SETTINGS_KEY = "shunyadb-settings";
export const SIDEBAR_MIN_WIDTH = 270;
export const SIDEBAR_MAX_WIDTH = 420;
const SIDEBAR_DEFAULT_WIDTH = 285;

function clampSidebarWidth(width: number): number {
  return Math.round(Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width)));
}

function loadSettings(): PersistedSettings {
  const defaults: PersistedSettings = {
    dark: true,
    tablePageSize: 100,
    queryPageSize: 50,
    defaultTimeoutMs: 15_000,
    timezone: "local",
    dbColors: {},
    sidebarWidth: SIDEBAR_DEFAULT_WIDTH,
  };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PersistedSettings>;
    return {
      dark: typeof parsed.dark === "boolean" ? parsed.dark : defaults.dark,
      tablePageSize:
        typeof parsed.tablePageSize === "number" && [25, 50, 100].includes(parsed.tablePageSize)
          ? parsed.tablePageSize
          : defaults.tablePageSize,
      queryPageSize:
        typeof parsed.queryPageSize === "number" && [25, 50, 100].includes(parsed.queryPageSize)
          ? parsed.queryPageSize
          : defaults.queryPageSize,
      defaultTimeoutMs:
        typeof parsed.defaultTimeoutMs === "number" &&
        [5000, 15_000, 30_000].includes(parsed.defaultTimeoutMs)
          ? parsed.defaultTimeoutMs
          : defaults.defaultTimeoutMs,
      timezone:
        typeof parsed.timezone === "string" && parsed.timezone.length > 0
          ? parsed.timezone
          : defaults.timezone,
      dbColors:
        parsed.dbColors && typeof parsed.dbColors === "object" && !Array.isArray(parsed.dbColors)
          ? (parsed.dbColors as Record<string, string>)
          : defaults.dbColors,
      sidebarWidth:
        typeof parsed.sidebarWidth === "number" && Number.isFinite(parsed.sidebarWidth)
          ? clampSidebarWidth(parsed.sidebarWidth)
          : defaults.sidebarWidth,
    };
  } catch {
    return defaults;
  }
}

function saveSettings(next: PersistedSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

interface SessionUiState extends PersistedSettings {
  dialogOpen: boolean;
  editingConnection: ConnectionProfile | null;
  showAuditLog: boolean;
  showSettings: boolean;
  toggleDark: () => void;
  setDark: (dark: boolean) => void;
  setTablePageSize: (size: number) => void;
  setQueryPageSize: (size: number) => void;
  setDefaultTimeoutMs: (ms: number) => void;
  setTimezone: (tz: string) => void;
  setDbColor: (dbKey: string, color: string | null) => void;
  setSidebarWidth: (width: number) => void;
  openCreateDialog: () => void;
  openEditDialog: (conn: ConnectionProfile) => void;
  closeDialog: () => void;
  setShowAuditLog: (show: boolean) => void;
  setShowSettings: (show: boolean) => void;
}

const initial = loadSettings();

function persistFromState(s: PersistedSettings) {
  saveSettings({
    dark: s.dark,
    tablePageSize: s.tablePageSize,
    queryPageSize: s.queryPageSize,
    defaultTimeoutMs: s.defaultTimeoutMs,
    timezone: s.timezone,
    dbColors: s.dbColors,
    sidebarWidth: s.sidebarWidth,
  });
}

export const useSessionUiStore = create<SessionUiState>((set) => ({
  ...initial,
  dialogOpen: false,
  editingConnection: null,
  showAuditLog: false,
  showSettings: false,
  toggleDark: () =>
    set((s) => {
      const dark = !s.dark;
      persistFromState({ ...s, dark });
      return { dark };
    }),
  setDark: (dark) =>
    set((s) => {
      persistFromState({ ...s, dark });
      return { dark };
    }),
  setTablePageSize: (tablePageSize) =>
    set((s) => {
      persistFromState({ ...s, tablePageSize });
      return { tablePageSize };
    }),
  setQueryPageSize: (queryPageSize) =>
    set((s) => {
      persistFromState({ ...s, queryPageSize });
      return { queryPageSize };
    }),
  setDefaultTimeoutMs: (defaultTimeoutMs) =>
    set((s) => {
      persistFromState({ ...s, defaultTimeoutMs });
      return { defaultTimeoutMs };
    }),
  setTimezone: (timezone) =>
    set((s) => {
      persistFromState({ ...s, timezone });
      return { timezone };
    }),
  setDbColor: (dbKey, color) =>
    set((s) => {
      const nextColors = { ...s.dbColors };
      if (color) {
        nextColors[dbKey] = color;
      } else {
        delete nextColors[dbKey];
      }
      persistFromState({ ...s, dbColors: nextColors });
      return { dbColors: nextColors };
    }),
  setSidebarWidth: (width) =>
    set((s) => {
      const sidebarWidth = clampSidebarWidth(width);
      if (sidebarWidth === s.sidebarWidth) return s;
      persistFromState({ ...s, sidebarWidth });
      return { sidebarWidth };
    }),
  openCreateDialog: () => set({ dialogOpen: true, editingConnection: null }),
  openEditDialog: (conn) => set({ dialogOpen: true, editingConnection: conn }),
  closeDialog: () => set({ dialogOpen: false, editingConnection: null }),
  setShowAuditLog: (show) =>
    set((s) => ({ showAuditLog: show, showSettings: show ? false : s.showSettings })),
  setShowSettings: (show) =>
    set((s) => ({ showSettings: show, showAuditLog: show ? false : s.showAuditLog })),
}));
