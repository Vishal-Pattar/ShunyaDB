import { create } from "zustand";
import type { ConnectionProfile } from "@/bindings";

interface SessionUiState {
  dark: boolean;
  dialogOpen: boolean;
  editingConnection: ConnectionProfile | null;
  showAuditLog: boolean;
  toggleDark: () => void;
  openCreateDialog: () => void;
  openEditDialog: (conn: ConnectionProfile) => void;
  closeDialog: () => void;
  setShowAuditLog: (show: boolean) => void;
}

export const useSessionUiStore = create<SessionUiState>((set) => ({
  dark: true,
  dialogOpen: false,
  editingConnection: null,
  showAuditLog: false,
  toggleDark: () => set((s) => ({ dark: !s.dark })),
  openCreateDialog: () => set({ dialogOpen: true, editingConnection: null }),
  openEditDialog: (conn) => set({ dialogOpen: true, editingConnection: conn }),
  closeDialog: () => set({ dialogOpen: false, editingConnection: null }),
  setShowAuditLog: (show) => set({ showAuditLog: show }),
}));
