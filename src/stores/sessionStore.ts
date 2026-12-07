import { create } from "zustand";
import type { ConnectionProfile } from "@/bindings";

interface PersistedSettings {
  dark: boolean;
  tablePageSize: number;
  queryPageSize: number;
  defaultTimeoutMs: number;
  timezone: string;
  dbColors: Record<string, string>;
  sidebarPercent: number;
}

const SETTINGS_KEY = "shunyadb-settings";
export const SIDEBAR_MIN_WIDTH = 270;
const SIDEBAR_DEFAULT_PERCENT = 23;

function clampSidebarPercent(pct: number): number {
  return Math.round(Math.min(30, Math.max(14, pct)) * 10) / 10;
}

function loadSettings(): PersistedSettings {
  const defaults: PersistedSettings = {
    dark: true,
    tablePageSize: 100,
    queryPageSize: 50,
    defaultTimeoutMs: 15_000,
    timezone: "local",
    dbColors: {},
    sidebarPercent: SIDEBAR_DEFAULT_PERCENT,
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
      sidebarPercent:
        typeof parsed.sidebarPercent === "number" && Number.isFinite(parsed.sidebarPercent)
          ? clampSidebarPercent(parsed.sidebarPercent)
          : defaults.sidebarPercent,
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
  setSidebarPercent: (pct: number) => void;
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
    sidebarPercent: s.sidebarPercent,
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
  setSidebarPercent: (pct) =>
    set((s) => {
      const sidebarPercent = clampSidebarPercent(pct);
      if (sidebarPercent === s.sidebarPercent) return s;
      persistFromState({ ...s, sidebarPercent });
      return { sidebarPercent };
    }),
  openCreateDialog: () => set({ dialogOpen: true, editingConnection: null }),
  openEditDialog: (conn) => set({ dialogOpen: true, editingConnection: conn }),
  closeDialog: () => set({ dialogOpen: false, editingConnection: null }),
  setShowAuditLog: (show) =>
    set((s) => ({ showAuditLog: show, showSettings: show ? false : s.showSettings })),
  setShowSettings: (show) =>
    set((s) => ({ showSettings: show, showAuditLog: show ? false : s.showAuditLog })),
}));
