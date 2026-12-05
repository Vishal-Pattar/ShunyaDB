import { ArrowLeft, Command as CommandIcon, History, Moon, Settings2, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface SettingsPanelProps {
  dark: boolean;
  tablePageSize: number;
  queryPageSize: number;
  defaultTimeoutMs: number;
  onSetDark: (dark: boolean) => void;
  onSetTablePageSize: (size: number) => void;
  onSetQueryPageSize: (size: number) => void;
  onSetDefaultTimeoutMs: (ms: number) => void;
  onOpenAuditLog: () => void;
  onOpenCommands: () => void;
  onClose: () => void;
}

export function SettingsPanel({
  dark,
  tablePageSize,
  queryPageSize,
  defaultTimeoutMs,
  onSetDark,
  onSetTablePageSize,
  onSetQueryPageSize,
  onSetDefaultTimeoutMs,
  onOpenAuditLog,
  onOpenCommands,
  onClose,
}: SettingsPanelProps) {
  return (
    <div className="h-full w-full flex flex-col min-h-0 overflow-hidden bg-background">
      <div className="h-11 shrink-0 border-b border-border bg-sidebar px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Settings2 className="size-4 shrink-0 text-primary" />
          <h1 className="text-sm font-semibold truncate">Settings</h1>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 px-2.5 text-xs"
          onClick={onClose}
        >
          <ArrowLeft className="size-3.5" />
          Back
        </Button>
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-6">
        <div className="mx-auto max-w-2xl space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Appearance</CardTitle>
              <CardDescription>Customize how ShunyaDB looks on your desktop.</CardDescription>
            </CardHeader>
            <CardContent className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label htmlFor="settings-theme">Theme</Label>
                <p className="text-xs text-muted-foreground">Switch between light and dark mode.</p>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  id="settings-theme"
                  type="button"
                  size="sm"
                  variant={dark ? "outline" : "default"}
                  className="h-8 px-3 text-xs"
                  onClick={() => onSetDark(false)}
                >
                  <Sun className="size-3.5" />
                  Light
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={dark ? "default" : "outline"}
                  className="h-8 px-3 text-xs"
                  onClick={() => onSetDark(true)}
                >
                  <Moon className="size-3.5" />
                  Dark
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Data &amp; Query Defaults</CardTitle>
              <CardDescription>
                Default pagination sizes and execution limits for tables and queries.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <Label htmlFor="settings-table-rows">Default table view rows</Label>
                  <p className="text-xs text-muted-foreground">
                    Number of rows loaded per page when opening a table or collection.
                  </p>
                </div>
                <Select
                  value={String(tablePageSize)}
                  onValueChange={(v) => onSetTablePageSize(Number(v))}
                >
                  <SelectTrigger id="settings-table-rows" className="h-8 w-28 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="25">25 rows</SelectItem>
                    <SelectItem value="50">50 rows</SelectItem>
                    <SelectItem value="100">100 rows</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <Label htmlFor="settings-query-rows">Default query result rows</Label>
                  <p className="text-xs text-muted-foreground">
                    Number of rows returned per page for queries run in the editor.
                  </p>
                </div>
                <Select
                  value={String(queryPageSize)}
                  onValueChange={(v) => onSetQueryPageSize(Number(v))}
                >
                  <SelectTrigger id="settings-query-rows" className="h-8 w-28 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="25">25 rows</SelectItem>
                    <SelectItem value="50">50 rows</SelectItem>
                    <SelectItem value="100">100 rows</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <Label htmlFor="settings-timeout">Default query timeout</Label>
                  <p className="text-xs text-muted-foreground">
                    Maximum execution time before a query is automatically cancelled.
                  </p>
                </div>
                <Select
                  value={String(defaultTimeoutMs)}
                  onValueChange={(v) => onSetDefaultTimeoutMs(Number(v))}
                >
                  <SelectTrigger id="settings-timeout" className="h-8 w-28 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="5000">5 seconds</SelectItem>
                    <SelectItem value="15000">15 seconds</SelectItem>
                    <SelectItem value="30000">30 seconds</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Workspace Tools</CardTitle>
              <CardDescription>
                Quick access to audit history and keyboard commands.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={onOpenAuditLog}>
                <History className="size-3.5" />
                Open Audit Log
                <kbd className="ml-1 text-[10px] text-muted-foreground font-mono">Ctrl+Shift+L</kbd>
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={onOpenCommands}>
                <CommandIcon className="size-3.5" />
                Command Palette
                <kbd className="ml-1 text-[10px] text-muted-foreground font-mono">Ctrl+K</kbd>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
