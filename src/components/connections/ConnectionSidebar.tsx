import { useQuery } from "@tanstack/react-query";
import {
  Check,
  ChevronUp,
  Command as CommandIcon,
  Copy,
  Database,
  History,
  LoaderCircle,
  Lock,
  Moon,
  MoreVertical,
  Pencil,
  Plus,
  Settings2,
  Stethoscope,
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
import { ErrorAlert } from "@/components/ErrorAlert";
import { SchemaExplorer } from "@/components/explorer/SchemaExplorer";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { UiError } from "@/lib/errors";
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
  testFeedback: { id: string; result?: ConnectionTestResult; error?: UiError | string } | null;
  testingId: string | null;
  isConnecting: boolean;
  onSetDbColor: (dbKey: string, color: string | null) => void;
  onDismissTestFeedback: () => void;
  onNewConnection: () => void;
  onConnect: (id: string, database?: string) => void;
  onDisconnect: () => void;
  onTest: (id: string) => void;
  onDiagnose: (conn: ConnectionProfile) => void;
  onEdit: (conn: ConnectionProfile) => void;
  onDelete: (id: string) => void;
  onRefreshSchema: () => void;
  onSelectSchemaItem: (item: SchemaItem) => void;
  onOpenSchemaItem: (item: SchemaItem) => void;
  onViewSchemaItem: (item: SchemaItem) => void;
  onCreateSchemaObject: () => void;
  onRenameSchemaObject: (item: SchemaItem) => void;
  onDropSchemaObject: (item: SchemaItem) => void;
  onTruncateSchemaObject: (item: SchemaItem) => void;
  onTruncateDatabase: () => void;
  onCreateDatabase: () => void;
  onDropDatabase: () => void;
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
  testingId,
  isConnecting,
  onSetDbColor,
  onDismissTestFeedback,
  onNewConnection,
  onConnect,
  onDisconnect,
  onTest,
  onDiagnose,
  onEdit,
  onDelete,
  onRefreshSchema,
  onSelectSchemaItem,
  onOpenSchemaItem,
  onViewSchemaItem,
  onCreateSchemaObject,
  onRenameSchemaObject,
  onDropSchemaObject,
  onTruncateSchemaObject,
  onTruncateDatabase,
  onCreateDatabase,
  onDropDatabase,
  onOpenCommands,
  onToggleTheme,
  onToggleAuditLog,
  onToggleSettings,
}: ConnectionSidebarProps) {
  const [showProfiles, setShowProfiles] = useState(!activeSession);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const activeConnection = connections.find(
    (connection) => connection.id === activeSession?.connectionId,
  );
  const schemaHeading = activeConnection
    ? activeConnection.database.trim()
      ? activeConnection.name
      : `${activeConnection.name} / ${activeSession?.database ?? ""}`
    : (activeSession?.connectionName ?? "Tables");

  const serverDbsQuery = useQuery({
    queryKey: ["server-databases", activeSession?.connectionId],
    queryFn: () => {
      if (!activeSession) return Promise.resolve([]);
      return commands.listServerDatabases(activeSession.connectionId);
    },
    enabled: Boolean(activeSession && activeConnection?.engine !== "sqlite"),
    staleTime: 60_000,
  });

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
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon-sm"
                  variant="outline"
                  aria-label="New connection"
                  onClick={onNewConnection}
                >
                  <Plus />
                </Button>
              </TooltipTrigger>
              <TooltipContent>New connection</TooltipContent>
            </Tooltip>
          </>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {activeSession && activeConnection?.engine !== "sqlite" ? (
              <Select
                value={activeSession.database}
                disabled={isConnecting}
                onValueChange={(db) => {
                  if (db && db !== activeSession.database) {
                    onConnect(activeSession.connectionId, db);
                  }
                }}
              >
                <SelectTrigger aria-label="Switch database" className="h-5 min-w-0 flex-1">
                  <SelectValue placeholder={activeSession.database} />
                </SelectTrigger>
                <SelectContent>
                  {Array.from(new Set([activeSession.database, ...(serverDbsQuery.data ?? [])]))
                    .filter(Boolean)
                    .map((dbName) => (
                      <SelectItem key={dbName} value={dbName} className="text-xs font-mono">
                        {dbName}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            ) : (
              <h2 className="text-base font-semibold truncate">{schemaHeading}</h2>
            )}
            {activeConnection && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex shrink-0">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          className="shrink-0 text-muted-foreground"
                          aria-label="Database actions"
                          disabled={isConnecting}
                        >
                          <MoreVertical className="size-3.5" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onSelect={(e) => {
                            e.preventDefault();
                            void handleCopyUrl(activeConnection);
                          }}
                        >
                          {copiedId === activeConnection.id ? (
                            <Check className="size-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="size-3.5" />
                          )}
                          {copiedId === activeConnection.id ? "Copied!" : "Copy database URL"}
                        </DropdownMenuItem>
                        {activeSession && activeConnection.engine === "mongoDb" && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              disabled={activeSession.isReadOnly}
                              onSelect={onCreateDatabase}
                            >
                              <Plus className="size-3.5" />
                              Create database
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              disabled={activeSession.isReadOnly}
                              onSelect={onDropDatabase}
                              className="text-destructive focus:text-destructive"
                            >
                              <Trash2 className="size-3.5" />
                              Drop database
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </span>
                </TooltipTrigger>
                <TooltipContent>Database actions</TooltipContent>
              </Tooltip>
            )}
          </div>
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
                const endpoint =
                  conn.engine === "sqlite"
                    ? conn.database
                    : conn.database.trim()
                      ? `${conn.host}:${conn.port}/${conn.database}`
                      : `${conn.host}:${conn.port}`;
                return (
                  <div
                    key={conn.id}
                    className={`w-full rounded-md border p-2 space-y-1.5 transition-colors ${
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

                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        {conn.environment === "prod" && (
                          <Lock className="size-3 shrink-0 text-destructive" />
                        )}
                        <span
                          title={endpoint}
                          className="min-w-0 flex-1 truncate text-sm font-medium"
                        >
                          {conn.name}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="shrink-0 text-xs"
                          disabled={testingId === conn.id}
                          aria-busy={testingId === conn.id}
                          onClick={() => onTest(conn.id)}
                        >
                          {testingId === conn.id ? (
                            <>
                              <LoaderCircle
                                data-icon="inline-start"
                                className="size-3 animate-spin"
                              />
                              Testing…
                            </>
                          ) : (
                            "Test"
                          )}
                        </Button>
                        {isActive ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="shrink-0 text-xs"
                            disabled
                          >
                            Connected
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            className="shrink-0 text-xs"
                            disabled={isConnecting}
                            onClick={() => onConnect(conn.id)}
                          >
                            Connect
                          </Button>
                        )}
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="inline-flex shrink-0">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    size="icon-sm"
                                    variant="ghost"
                                    className="size-6 shrink-0 text-muted-foreground"
                                    aria-label={`Actions for ${conn.name}`}
                                  >
                                    <MoreVertical className="size-3.5" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-44">
                                  <div className="px-2 py-1.5 space-y-1.5">
                                    <span className="text-xs font-medium text-muted-foreground">
                                      Strip color
                                    </span>
                                    <div className="grid grid-cols-4 gap-1">
                                      {DB_COLOR_OPTIONS.map((opt) => (
                                        <Tooltip key={opt.value}>
                                          <TooltipTrigger asChild>
                                            <button
                                              type="button"
                                              aria-label={`${opt.label} for ${conn.name}`}
                                              onClick={() => onSetDbColor(conn.id, opt.value)}
                                              className={`h-4 w-full rounded-sm ${opt.value} ${
                                                dbColors[conn.id] === opt.value
                                                  ? "ring-2 ring-foreground ring-offset-1 ring-offset-background"
                                                  : ""
                                              }`}
                                            />
                                          </TooltipTrigger>
                                          <TooltipContent>{opt.label}</TooltipContent>
                                        </Tooltip>
                                      ))}
                                    </div>
                                  </div>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem onClick={() => void handleCopyUrl(conn)}>
                                    <Copy className="size-3.5" />
                                    Copy URL
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onClick={() => onDiagnose(conn)}>
                                    <Stethoscope className="size-3.5" />
                                    Diagnose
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
                            </span>
                          </TooltipTrigger>
                          <TooltipContent>{`Actions for ${conn.name}`}</TooltipContent>
                        </Tooltip>
                      </div>
                    </div>

                    {testingId === conn.id && (
                      <div
                        role="progressbar"
                        aria-label={`Testing ${conn.name}`}
                        className="mt-1.5 h-0.5 w-full overflow-hidden rounded-full bg-muted"
                      >
                        <div className="h-full w-1/3 animate-pulse rounded-full bg-primary" />
                      </div>
                    )}

                    {testFeedback?.id === conn.id &&
                      (testFeedback.result ? (
                        <div
                          role="status"
                          className="flex items-start justify-between gap-2 rounded px-2 py-1.5 text-xs bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                        >
                          <span className="min-w-0 break-words">
                            {`${testFeedback.result.message} (${testFeedback.result.latencyMs}ms)`}
                          </span>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="ghost"
                                aria-label="Dismiss test message"
                                onClick={onDismissTestFeedback}
                                className="shrink-0"
                              >
                                <X className="size-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Dismiss message</TooltipContent>
                          </Tooltip>
                        </div>
                      ) : testFeedback.error ? (
                        <ErrorAlert
                          error={testFeedback.error}
                          onRetry={() => onTest(conn.id)}
                          onDiagnose={() => onDiagnose(conn)}
                          onEditConnection={() => onEdit(conn)}
                          onDismiss={onDismissTestFeedback}
                        />
                      ) : null)}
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
            onTruncateObject={onTruncateSchemaObject}
            onTruncateDatabase={onTruncateDatabase}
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
