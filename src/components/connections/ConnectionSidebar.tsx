import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Command as CommandIcon,
  Copy,
  Database,
  History,
  Lock,
  Moon,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  Settings2,
  Sun,
  Trash2,
  Unplug,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  type ConnectionProfile,
  type ConnectionTestResult,
  commands,
  type SchemaItem,
  type SessionSafetyState,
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
import { formatConnectionUrl } from "@/lib/parseConnectionUrl";

const DB_COLOR_OPTIONS = [
  { label: "Emerald", value: "bg-emerald-500" },
  { label: "Sky", value: "bg-sky-500" },
  { label: "Amber", value: "bg-amber-500" },
  { label: "Violet", value: "bg-violet-500" },
  { label: "Rose", value: "bg-rose-500" },
  { label: "Cyan", value: "bg-cyan-500" },
  { label: "Indigo", value: "bg-indigo-500" },
  { label: "Teal", value: "bg-teal-500" },
] as const;

function ColorStripPicker({
  color,
  label,
  onSelect,
  tall = false,
}: {
  color?: string;
  label: string;
  onSelect: (color: string | null) => void;
  tall?: boolean;
}) {
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`Assign color for ${label}`}
              className={`w-1.5 rounded-sm shrink-0 transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                tall ? "self-stretch min-h-8" : "h-4"
              } ${color ?? "bg-muted-foreground/30"}`}
            />
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="right">Assign color</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="start" className="w-40 p-2">
        <div className="grid grid-cols-4 gap-1.5 pb-1.5">
          {DB_COLOR_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-label={opt.label}
              onClick={() => onSelect(opt.value)}
              className={`h-5 w-full rounded-sm ${opt.value} ${
                color === opt.value
                  ? "ring-2 ring-foreground ring-offset-1 ring-offset-background"
                  : ""
              }`}
            />
          ))}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => onSelect(null)} className="text-xs">
          Reset color
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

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
  dbColors: Record<string, string>;
  testFeedback: { id: string; result?: ConnectionTestResult; error?: string } | null;
  isConnecting: boolean;
  onSetDbColor: (dbKey: string, color: string | null) => void;
  onDismissTestFeedback: () => void;
  onNewConnection: () => void;
  onConnect: (id: string, database?: string) => void;
  onDisconnect: () => void;
  onTest: (id: string) => void;
  onEdit: (conn: ConnectionProfile) => void;
  onDelete: (id: string) => void;
  onRefreshSchema: () => void;
  onSelectSchemaItem: (item: SchemaItem) => void;
  onOpenSchemaItem: (item: SchemaItem) => void;
  onViewSchemaItem: (item: SchemaItem) => void;
  onCreateSchemaObject: () => void;
  onRenameSchemaObject: (item: SchemaItem) => void;
  onDropSchemaObject: (item: SchemaItem) => void;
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
  dbColors,
  testFeedback,
  isConnecting,
  onSetDbColor,
  onDismissTestFeedback,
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
  onCreateSchemaObject,
  onRenameSchemaObject,
  onDropSchemaObject,
  onOpenCommands,
  onToggleTheme,
  onToggleAuditLog,
  onToggleSettings,
}: ConnectionSidebarProps) {
  const [showProfiles, setShowProfiles] = useState(!activeSession);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedServers, setExpandedServers] = useState<Record<string, boolean>>({});
  const [serverDbs, setServerDbs] = useState<
    Record<string, { loading: boolean; dbs: string[]; error: string | null }>
  >({});
  const activeConnection = connections.find(
    (connection) => connection.id === activeSession?.connectionId,
  );
  const schemaHeading = activeConnection
    ? activeConnection.database.trim()
      ? activeConnection.name
      : `${activeConnection.name} / ${activeSession?.database ?? ""}`
    : (activeSession?.connectionName ?? "Tables");

  const loadServerDbs = async (connId: string) => {
    setServerDbs((prev) => ({
      ...prev,
      [connId]: { loading: true, dbs: prev[connId]?.dbs ?? [], error: null },
    }));
    try {
      const dbs = await commands.listServerDatabases(connId);
      setServerDbs((prev) => ({ ...prev, [connId]: { loading: false, dbs, error: null } }));
    } catch (err) {
      const msg =
        typeof err === "object" && err !== null && "message" in err
          ? String((err as { message: unknown }).message)
          : "Could not list databases";
      setServerDbs((prev) => ({ ...prev, [connId]: { loading: false, dbs: [], error: msg } }));
    }
  };

  const toggleServerDbs = (connId: string) => {
    const nextExpanded = !expandedServers[connId];
    setExpandedServers((prev) => ({ ...prev, [connId]: nextExpanded }));
    if (nextExpanded && !serverDbs[connId]) {
      void loadServerDbs(connId);
    }
  };

  const handleCopyUrl = async (conn: ConnectionProfile) => {
    try {
      await navigator.clipboard.writeText(formatConnectionUrl(conn));
      setCopiedId(conn.id);
      setTimeout(() => {
        setCopiedId((current) => (current === conn.id ? null : current));
      }, 1500);
    } catch {
      // Clipboard API unavailable
    }
  };

  useEffect(() => {
    setShowProfiles(!activeSession);
  }, [activeSession?.connectionId, activeSession]);

  return (
    <div className="h-full min-h-0 flex flex-col overflow-hidden">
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
          <>
            <div className="flex min-w-0 items-center gap-2">
              <Database className="size-5 shrink-0 text-primary" />
              <h2 className="text-base font-semibold truncate">{schemaHeading}</h2>
            </div>
            {activeConnection && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-7 shrink-0 text-muted-foreground"
                    aria-label="Copy database URL"
                    onClick={() => void handleCopyUrl(activeConnection)}
                  >
                    {copiedId === activeConnection.id ? (
                      <Check className="size-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="size-3.5" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {copiedId === activeConnection.id ? "Copied!" : "Copy database URL"}
                </TooltipContent>
              </Tooltip>
            )}
          </>
        )}
      </div>

      <div className="flex-1 min-h-0 flex flex-col overflow-hidden p-3">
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
                const isServerOnly = conn.engine !== "sqlite" && !conn.database.trim();
                const isExpanded = Boolean(expandedServers[conn.id]);
                const dbState = serverDbs[conn.id];
                const endpoint =
                  conn.engine === "sqlite"
                    ? conn.database
                    : conn.database.trim()
                      ? `${conn.host}:${conn.port}/${conn.database}`
                      : `${conn.host}:${conn.port}`;
                return (
                  <div
                    key={conn.id}
                    className={`rounded-md border px-2.5 py-2 space-y-2 transition-colors ${
                      isActive
                        ? "border-primary bg-accent/60"
                        : "border-sidebar-border bg-card/60 hover:bg-card"
                    }`}
                  >
                    <div className="flex items-stretch gap-2.5">
                      <ColorStripPicker
                        tall
                        color={dbColors[conn.id]}
                        label={conn.name}
                        onSelect={(c) => onSetDbColor(conn.id, c)}
                      />

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex items-center gap-1.5">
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
                            <Badge
                              variant="outline"
                              className="h-4 px-1.5 font-mono text-[10px] shrink-0"
                            >
                              {conn.engine}
                            </Badge>
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="size-6 text-muted-foreground"
                                  aria-label={`Copy URL for ${conn.name}`}
                                  onClick={() => void handleCopyUrl(conn)}
                                >
                                  {copiedId === conn.id ? (
                                    <Check className="size-3.5 text-emerald-500" />
                                  ) : (
                                    <Copy className="size-3.5" />
                                  )}
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>
                                {copiedId === conn.id ? "Copied!" : "Copy database URL"}
                              </TooltipContent>
                            </Tooltip>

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
                              <DropdownMenuContent align="end" className="w-44">
                                <div className="px-2 py-1.5 space-y-1.5">
                                  <span className="text-[11px] font-medium text-muted-foreground">
                                    Strip color
                                  </span>
                                  <div className="grid grid-cols-4 gap-1">
                                    {DB_COLOR_OPTIONS.map((opt) => (
                                      <button
                                        key={opt.value}
                                        type="button"
                                        aria-label={`${opt.label} for ${conn.name}`}
                                        onClick={() => onSetDbColor(conn.id, opt.value)}
                                        className={`h-4 w-full rounded-sm ${opt.value} ${
                                          dbColors[conn.id] === opt.value
                                            ? "ring-2 ring-foreground ring-offset-1 ring-offset-background"
                                            : ""
                                        }`}
                                      />
                                    ))}
                                  </div>
                                </div>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onClick={() => void handleCopyUrl(conn)}>
                                  <Copy className="size-3.5" />
                                  Copy URL
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => onEdit(conn)}>
                                  <Pencil className="size-3.5" />
                                  Edit Profile
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  variant="destructive"
                                  onClick={() => onDelete(conn.id)}
                                >
                                  <Trash2 className="size-3.5" />
                                  Delete
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span className="text-[11px] text-muted-foreground font-mono truncate">
                                {endpoint}
                              </span>
                            </TooltipTrigger>
                            <TooltipContent side="bottom" className="font-mono text-xs">
                              {endpoint}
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
                            {isServerOnly ? (
                              <Button
                                type="button"
                                size="sm"
                                variant={isExpanded ? "secondary" : "default"}
                                className="h-6 px-2 text-[11px]"
                                aria-label={`Browse databases on ${conn.name}`}
                                onClick={() => toggleServerDbs(conn.id)}
                              >
                                {isExpanded ? (
                                  <ChevronDown className="size-3" />
                                ) : (
                                  <ChevronRight className="size-3" />
                                )}
                                Databases
                              </Button>
                            ) : isActive ? (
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
                      </div>
                    </div>

                    {isServerOnly && isExpanded && (
                      <div className="border-t border-border/60 pt-2 pl-3 space-y-1">
                        <div className="flex items-center justify-between px-1">
                          <span className="text-[11px] font-medium text-muted-foreground">
                            Databases on server
                          </span>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-5 text-muted-foreground"
                            aria-label={`Refresh databases on ${conn.name}`}
                            disabled={dbState?.loading}
                            onClick={() => void loadServerDbs(conn.id)}
                          >
                            <RefreshCw
                              className={`size-3 ${dbState?.loading ? "animate-spin" : ""}`}
                            />
                          </Button>
                        </div>
                        {dbState?.loading && (
                          <p className="px-1 text-xs text-muted-foreground">Loading databases...</p>
                        )}
                        {dbState?.error && (
                          <p role="alert" className="px-1 text-xs text-destructive">
                            {dbState.error}
                          </p>
                        )}
                        {!dbState?.loading &&
                          !dbState?.error &&
                          dbState?.dbs.map((dbName) => {
                            const isDbConnected = isActive && activeSession?.database === dbName;
                            const dbColorKey = `${conn.id}:${dbName}`;
                            return (
                              <div
                                key={dbName}
                                className="flex items-center justify-between gap-2 rounded px-1.5 py-1 hover:bg-muted/50"
                              >
                                <span className="min-w-0 flex items-center gap-2">
                                  <ColorStripPicker
                                    color={dbColors[dbColorKey]}
                                    label={dbName}
                                    onSelect={(c) => onSetDbColor(dbColorKey, c)}
                                  />
                                  <span className="text-xs font-mono truncate">{dbName}</span>
                                </span>
                                {isDbConnected ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-5 px-2 text-[10px]"
                                    disabled
                                  >
                                    Connected
                                  </Button>
                                ) : (
                                  <Button
                                    type="button"
                                    size="sm"
                                    className="h-5 px-2 text-[10px]"
                                    disabled={isConnecting}
                                    onClick={() => onConnect(conn.id, dbName)}
                                  >
                                    Connect
                                  </Button>
                                )}
                              </div>
                            );
                          })}
                      </div>
                    )}

                    {testFeedback?.id === conn.id && (
                      <div
                        role={testFeedback.result?.ok ? "status" : "alert"}
                        className={`flex items-start justify-between gap-2 rounded px-2 py-1.5 text-xs ${
                          testFeedback.result?.ok
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                            : "bg-destructive/15 text-destructive"
                        }`}
                      >
                        <span className="min-w-0 break-words">
                          {testFeedback.result
                            ? `${testFeedback.result.message} (${testFeedback.result.latencyMs}ms)`
                            : testFeedback.error}
                        </span>
                        <button
                          type="button"
                          aria-label="Dismiss test message"
                          onClick={onDismissTestFeedback}
                          className="shrink-0 rounded p-0.5 opacity-70 hover:opacity-100"
                        >
                          <X className="size-3" />
                        </button>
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
            isReadOnly={activeSession.isReadOnly}
            onRefresh={onRefreshSchema}
            onSelect={onSelectSchemaItem}
            onOpen={onOpenSchemaItem}
            onViewSchema={onViewSchemaItem}
            onCreateObject={onCreateSchemaObject}
            onRenameObject={onRenameSchemaObject}
            onDropObject={onDropSchemaObject}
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
              <kbd className="ml-auto text-xs text-muted-foreground">Ctrl+,</kbd>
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
              <kbd className="ml-auto text-xs text-muted-foreground">Ctrl+Shift+T</kbd>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
