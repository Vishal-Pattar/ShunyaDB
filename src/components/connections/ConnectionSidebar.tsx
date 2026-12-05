import {
  ChevronUp,
  Command as CommandIcon,
  Database,
  History,
  Lock,
  Moon,
  MoreVertical,
  Pencil,
  Plus,
  Settings2,
  Sun,
  Trash2,
  Unplug,
} from "lucide-react";
import { useEffect, useState } from "react";
import type {
  ConnectionProfile,
  ConnectionTestResult,
  SchemaItem,
  SessionSafetyState,
} from "@/bindings";
import { SchemaExplorer } from "@/components/explorer/SchemaExplorer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface ConnectionSidebarProps {
  connections: ConnectionProfile[];
  isLoading: boolean;
  errorMessage: string | null;
  activeSession: SessionSafetyState | null;
  dark: boolean;
  showAuditLog: boolean;
  showSettings: boolean;
  schemaItems: SchemaItem[];
  schemaLoading: boolean;
  schemaError: string | null;
  selectedSchemaItem: string | null;
  testFeedback: { id: string; result?: ConnectionTestResult; error?: string } | null;
  isConnecting: boolean;
  onNewConnection: () => void;
  onConnect: (id: string) => void;
  onDisconnect: () => void;
  onTest: (id: string) => void;
  onEdit: (conn: ConnectionProfile) => void;
  onDelete: (id: string) => void;
  onRefreshSchema: () => void;
  onSelectSchemaItem: (item: SchemaItem) => void;
  onOpenSchemaItem: (item: SchemaItem) => void;
  onViewSchemaItem: (item: SchemaItem) => void;
  onOpenCommands: () => void;
  onToggleTheme: () => void;
  onToggleAuditLog: () => void;
  onToggleSettings: () => void;
}

export function ConnectionSidebar({
  connections,
  isLoading,
  errorMessage,
  activeSession,
  dark,
  showAuditLog,
  showSettings,
  schemaItems,
  schemaLoading,
  schemaError,
  selectedSchemaItem,
  testFeedback,
  isConnecting,
  onNewConnection,
  onConnect,
  onDisconnect,
  onTest,
  onEdit,
  onDelete,
  onRefreshSchema,
  onSelectSchemaItem,
  onOpenSchemaItem,
  onViewSchemaItem,
  onOpenCommands,
  onToggleTheme,
  onToggleAuditLog,
  onToggleSettings,
}: ConnectionSidebarProps) {
  const [showProfiles, setShowProfiles] = useState(!activeSession);
  const activeConnection = connections.find(
    (connection) => connection.id === activeSession?.connectionId,
  );
  const schemaHeading =
    activeConnection?.name ?? (activeConnection?.engine === "mongoDb" ? "Collections" : "Tables");

  useEffect(() => {
    setShowProfiles(!activeSession);
  }, [activeSession?.connectionId, activeSession]);

  return (
    <div className="h-full min-h-0 flex flex-col">
      <div className="h-11 shrink-0 flex items-center justify-between gap-3 border-b border-border bg-sidebar px-4">
        {showProfiles ? (
          <>
            <div className="min-w-0 leading-tight">
              <h2 className="text-sm font-semibold">Databases</h2>
              <p className="text-xs text-muted-foreground">Choose a connection</p>
            </div>
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="New connection"
              onClick={onNewConnection}
            >
              <Plus />
            </Button>
          </>
        ) : (
          <div className="flex min-w-0 items-center gap-2">
            <Database className="size-5 shrink-0 text-primary" />
            <h2 className="text-base font-semibold truncate">{schemaHeading}</h2>
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 p-3">
        {showProfiles ? (
          <ScrollArea className="h-full pr-1">
            {isLoading && (
              <p className="px-1 py-2 text-sm text-muted-foreground">Loading connections...</p>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive mb-3"
              >
                {errorMessage}
              </div>
            )}

            {!isLoading && connections.length === 0 && (
              <div className="rounded-lg border border-dashed border-border bg-card p-5 text-center text-sm text-muted-foreground flex flex-col items-center gap-3">
                <p className="font-medium text-foreground">No saved connections yet</p>
                <p>Add a database profile to get started.</p>
                <Button onClick={onNewConnection}>
                  <Plus data-icon="inline-start" />
                  Add Connection
                </Button>
              </div>
            )}

            <div className="space-y-1.5">
              {connections.map((conn) => {
                const isActive = activeSession?.connectionId === conn.id;
                const endpoint =
                  conn.engine === "sqlite"
                    ? conn.database
                    : `${conn.host}:${conn.port}/${conn.database}`;
                return (
                  <div
                    key={conn.id}
                    className={`rounded-md border px-2.5 py-2 space-y-1.5 transition-colors ${
                      isActive
                        ? "border-primary bg-accent/60"
                        : "border-sidebar-border bg-card/60 hover:bg-card"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-1.5">
                        <Database
                          className={`size-3.5 shrink-0 ${
                            isActive ? "text-primary" : "text-muted-foreground"
                          }`}
                        />
                        {conn.environment === "prod" && (
                          <Lock className="size-3 text-destructive shrink-0" />
                        )}
                        <span className="text-sm font-medium truncate">{conn.name}</span>
                        <Badge
                          variant={
                            conn.environment === "prod"
                              ? "destructive"
                              : conn.environment === "staging"
                                ? "warning"
                                : "success"
                          }
                          className="h-4 px-1.5 text-[10px] uppercase shrink-0"
                        >
                          {conn.environment}
                        </Badge>
                      </div>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-6 shrink-0 text-muted-foreground"
                            aria-label={`Actions for ${conn.name}`}
                          >
                            <MoreVertical className="size-3.5" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => onEdit(conn)}>
                            <Pencil className="size-3.5" />
                            Edit Profile
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onClick={() => onDelete(conn.id)}>
                            <Trash2 className="size-3.5" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="text-[11px] text-muted-foreground font-mono truncate">
                            <span className="text-foreground/75">{conn.engine}</span> {endpoint}
                          </span>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" className="font-mono text-xs">
                          {conn.engine} {endpoint}
                        </TooltipContent>
                      </Tooltip>

                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-6 px-2 text-[11px]"
                          onClick={() => onTest(conn.id)}
                        >
                          Test
                        </Button>
                        {isActive ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-6 px-2 text-[11px]"
                            disabled
                          >
                            Connected
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            className="h-6 px-2 text-[11px]"
                            disabled={isConnecting}
                            onClick={() => onConnect(conn.id)}
                          >
                            Connect
                          </Button>
                        )}
                      </div>
                    </div>

                    {testFeedback?.id === conn.id && (
                      <div
                        role={testFeedback.result?.ok ? "status" : "alert"}
                        className={`rounded px-2 py-1 text-xs ${
                          testFeedback.result?.ok
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                            : "bg-destructive/15 text-destructive"
                        }`}
                      >
                        {testFeedback.result
                          ? `${testFeedback.result.message} (${testFeedback.result.latencyMs}ms)`
                          : testFeedback.error}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        ) : activeSession ? (
          <SchemaExplorer
            items={schemaItems}
            objectType={activeConnection?.engine === "mongoDb" ? "collections" : "tables"}
            isLoading={schemaLoading}
            errorMessage={schemaError}
            selectedName={selectedSchemaItem}
            onRefresh={onRefreshSchema}
            onSelect={onSelectSchemaItem}
            onOpen={onOpenSchemaItem}
            onViewSchema={onViewSchemaItem}
          />
        ) : (
          <p className="text-sm text-muted-foreground">Choose a database to browse its objects.</p>
        )}
      </div>

      <div className="h-11 shrink-0 border-t border-border bg-sidebar px-2 flex items-center">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="flex h-8 w-full justify-start gap-2.5 px-2 text-sm">
              <Settings2 />
              <span className="flex-1 text-left">Settings</span>
              <ChevronUp className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-64">
            {activeSession && (
              <>
                <DropdownMenuItem onClick={() => setShowProfiles(true)}>
                  <Database />
                  Switch database
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    onDisconnect();
                    setShowProfiles(true);
                  }}
                >
                  <Unplug />
                  Disconnect
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem onClick={onToggleSettings}>
              <Settings2 />
              {showSettings ? "Close settings" : "Preferences"}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onOpenCommands}>
              <CommandIcon />
              Commands
              <kbd className="ml-auto text-xs text-muted-foreground">Ctrl+K</kbd>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onToggleAuditLog}>
              <History />
              {showAuditLog ? "Close audit log" : "Audit log"}
              <kbd className="ml-auto text-xs text-muted-foreground">Ctrl+Shift+L</kbd>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onToggleTheme}>
              {dark ? <Sun /> : <Moon />}
              Use {dark ? "light" : "dark"} theme
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
