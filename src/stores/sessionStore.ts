import { create } from "zustand";
import type { ConnectionProfile } from "@/bindings";

interface PersistedSettings {
  dark: boolean;
  tablePageSize: number;
  queryPageSize: number;
  defaultTimeoutMs: number;
}

const SETTINGS_KEY = "shunyadb-settings";

function loadSettings(): PersistedSettings {
  const defaults: PersistedSettings = {
    dark: true,
    tablePageSize: 100,
    queryPageSize: 50,
    defaultTimeoutMs: 15_000,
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
  openCreateDialog: () => void;
  openEditDialog: (conn: ConnectionProfile) => void;
  closeDialog: () => void;
  setShowAuditLog: (show: boolean) => void;
  setShowSettings: (show: boolean) => void;
}

const initial = loadSettings();

export const useSessionUiStore = create<SessionUiState>((set) => ({
  ...initial,
  dialogOpen: false,
  editingConnection: null,
  showAuditLog: false,
  showSettings: false,
  toggleDark: () =>
    set((s) => {
      const dark = !s.dark;
      saveSettings({
        dark,
        tablePageSize: s.tablePageSize,
        queryPageSize: s.queryPageSize,
        defaultTimeoutMs: s.defaultTimeoutMs,
      });
      return { dark };
    }),
  setDark: (dark) =>
    set((s) => {
      saveSettings({
        dark,
        tablePageSize: s.tablePageSize,
        queryPageSize: s.queryPageSize,
        defaultTimeoutMs: s.defaultTimeoutMs,
      });
      return { dark };
    }),
  setTablePageSize: (tablePageSize) =>
    set((s) => {
      saveSettings({
        dark: s.dark,
        tablePageSize,
        queryPageSize: s.queryPageSize,
        defaultTimeoutMs: s.defaultTimeoutMs,
      });
      return { tablePageSize };
    }),
  setQueryPageSize: (queryPageSize) =>
    set((s) => {
      saveSettings({
        dark: s.dark,
        tablePageSize: s.tablePageSize,
        queryPageSize,
        defaultTimeoutMs: s.defaultTimeoutMs,
      });
      return { queryPageSize };
    }),
  setDefaultTimeoutMs: (defaultTimeoutMs) =>
    set((s) => {
      saveSettings({
        dark: s.dark,
        tablePageSize: s.tablePageSize,
        queryPageSize: s.queryPageSize,
        defaultTimeoutMs,
      });
      return { defaultTimeoutMs };
    }),
  openCreateDialog: () => set({ dialogOpen: true, editingConnection: null }),
  openEditDialog: (conn) => set({ dialogOpen: true, editingConnection: conn }),
  closeDialog: () => set({ dialogOpen: false, editingConnection: null }),
  setShowAuditLog: (show) =>
    set((s) => ({ showAuditLog: show, showSettings: show ? false : s.showSettings })),
  setShowSettings: (show) =>
    set((s) => ({ showSettings: show, showAuditLog: show ? false : s.showAuditLog })),
}));
