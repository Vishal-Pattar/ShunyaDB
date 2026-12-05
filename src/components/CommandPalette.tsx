import {
  Database,
  Download,
  FilePlus2,
  FolderOpen,
  History,
  Moon,
  Plus,
  Settings2,
  Sun,
} from "lucide-react";
import type { ConnectionProfile } from "@/bindings";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  connections: ConnectionProfile[];
  dark: boolean;
  onConnect: (id: string) => void;
  onNewConnection: () => void;
  onNewQuery?: () => void;
  onImportQuery?: () => void;
  onExportQuery?: () => void;
  onOpenSettings: () => void;
  onToggleAuditLog: () => void;
  onToggleTheme: () => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  connections,
  dark,
  onConnect,
  onNewConnection,
  onNewQuery,
  onImportQuery,
  onExportQuery,
  onOpenSettings,
  onToggleAuditLog,
  onToggleTheme,
}: CommandPaletteProps) {
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Command Palette"
      description="Quickly switch connections or trigger workspace actions"
    >
      <Command>
        <CommandInput placeholder="Type a command or connection name..." />
        <CommandList>
          <CommandEmpty>No matching commands.</CommandEmpty>

          {connections.length > 0 && (
            <CommandGroup heading="Connections">
              {connections.map((conn) => (
                <CommandItem
                  key={conn.id}
                  value={`${conn.name} ${conn.engine} ${conn.environment}`}
                  onSelect={() => {
                    onConnect(conn.id);
                    onOpenChange(false);
                  }}
                >
                  <Database className="size-4" />
                  <span>{conn.name}</span>
                  <CommandShortcut>
                    {conn.engine} {conn.environment}
                  </CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}

          <CommandSeparator />

          {(onNewQuery || onImportQuery || onExportQuery) && (
            <>
              <CommandGroup heading="Query">
                {onNewQuery && (
                  <CommandItem
                    onSelect={() => {
                      onNewQuery();
                      onOpenChange(false);
                    }}
                  >
                    <FilePlus2 className="size-4" />
                    <span>New Query Tab</span>
                    <CommandShortcut>Ctrl+T</CommandShortcut>
                  </CommandItem>
                )}
                {onImportQuery && (
                  <CommandItem
                    onSelect={() => {
                      onImportQuery();
                      onOpenChange(false);
                    }}
                  >
                    <FolderOpen className="size-4" />
                    <span>Import Query File</span>
                    <CommandShortcut>Ctrl+O</CommandShortcut>
                  </CommandItem>
                )}
                {onExportQuery && (
                  <CommandItem
                    onSelect={() => {
                      onExportQuery();
                      onOpenChange(false);
                    }}
                  >
                    <Download className="size-4" />
                    <span>Export Query File</span>
                    <CommandShortcut>Ctrl+Shift+E</CommandShortcut>
                  </CommandItem>
                )}
              </CommandGroup>
              <CommandSeparator />
            </>
          )}

          <CommandGroup heading="Workspace">
            <CommandItem
              onSelect={() => {
                onNewConnection();
                onOpenChange(false);
              }}
            >
              <Plus className="size-4" />
              <span>New Connection</span>
              <CommandShortcut>Ctrl+N</CommandShortcut>
            </CommandItem>
            <CommandItem
              onSelect={() => {
                onOpenSettings();
                onOpenChange(false);
              }}
            >
              <Settings2 className="size-4" />
              <span>Settings</span>
              <CommandShortcut>Ctrl+,</CommandShortcut>
            </CommandItem>
            <CommandItem
              onSelect={() => {
                onToggleAuditLog();
                onOpenChange(false);
              }}
            >
              <History className="size-4" />
              <span>Toggle Audit Log</span>
              <CommandShortcut>Ctrl+Shift+L</CommandShortcut>
            </CommandItem>
            <CommandItem
              onSelect={() => {
                onToggleTheme();
                onOpenChange(false);
              }}
            >
              {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
              <span>Switch to {dark ? "Light" : "Dark"} Theme</span>
              <CommandShortcut>Ctrl+Shift+T</CommandShortcut>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
