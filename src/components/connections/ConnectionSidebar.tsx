import {
  CheckCircle2,
  ChevronUp,
  Database,
  History,
  Lock,
  Moon,
  MoreVertical,
  Pencil,
  Plug,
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
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";

interface ConnectionSidebarProps {
  connections: ConnectionProfile[];
  isLoading: boolean;
  errorMessage: string | null;
  activeSession: SessionSafetyState | null;
  dark: boolean;
  showAuditLog: boolean;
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
  onToggleTheme: () => void;
  onToggleAuditLog: () => void;
}

export function ConnectionSidebar({
  connections,
  isLoading,
  errorMessage,
  activeSession,
  dark,
  showAuditLog,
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
  onToggleTheme,
  onToggleAuditLog,
}: ConnectionSidebarProps) {
  const [showProfiles, setShowProfiles] = useState(!activeSession);
  const activeConnection = connections.find(
    (connection) => connection.id === activeSession?.connectionId,
  );
  const schemaHeading = activeConnection?.engine === "mongoDb" ? "Collections" : "Tables";

  useEffect(() => {
    setShowProfiles(!activeSession);
  }, [activeSession?.connectionId, activeSession]);

  return (
    <div className="h-full min-h-0 flex flex-col">
      <div className="shrink-0 flex items-center justify-between gap-3 border-b border-sidebar-border px-4 py-3">
        {showProfiles ? (
          <>
            <div className="min-w-0">
              <h2 className="text-base font-semibold">Databases</h2>
              <p className="text-sm text-muted-foreground">Choose a connection</p>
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
            <h2 className="text-base font-semibold">{schemaHeading}</h2>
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

            <div className="space-y-3">
              {connections.map((conn) => {
                const isActive = activeSession?.connectionId === conn.id;
                return (
                  <Card
                    key={conn.id}
                    className={`py-0 transition-colors ${isActive ? "border-primary bg-accent/70 ring-1 ring-primary/30" : "border-sidebar-border bg-card/70 hover:bg-card"}`}
                  >
                    <CardContent className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold truncate flex items-center gap-2">
                            <Database className="size-4 text-muted-foreground shrink-0" />
                            {conn.environment === "prod" && (
                              <Lock className="size-4 text-destructive shrink-0" />
                            )}
                            <span className="truncate">{conn.name}</span>
                          </div>
                          <div className="text-xs text-muted-foreground font-mono truncate mt-1">
                            {conn.engine === "sqlite"
                              ? conn.database
                              : `${conn.host}:${conn.port}/${conn.database}`}
                          </div>
                        </div>

                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="size-8 shrink-0"
                              aria-label={`Actions for ${conn.name}`}
                            >
                              <MoreVertical />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => onTest(conn.id)}>
                              <CheckCircle2 className="size-3.5" />
                              Test Connection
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

                      {testFeedback?.id === conn.id && (
                        <div
                          role={testFeedback.result?.ok ? "status" : "alert"}
                          className={`rounded-md px-2.5 py-2 text-sm ${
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

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <div className="flex items-center gap-1">
                          <Badge variant="outline" className="font-mono text-xs">
                            {conn.engine}
                          </Badge>
                          <Badge
                            variant={
                              conn.environment === "prod"
                                ? "destructive"
                                : conn.environment === "staging"
                                  ? "warning"
                                  : "success"
                            }
                            className="uppercase text-xs"
                          >
                            {conn.environment}
                          </Badge>
                        </div>

                        {isActive ? (
                          <Button size="sm" variant="outline" className="h-9 px-3 text-sm" disabled>
                            Connected
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            className="h-9 px-3 text-sm"
                            disabled={isConnecting}
                            onClick={() => onConnect(conn.id)}
                          >
                            <Plug data-icon="inline-start" />
                            Connect
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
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
          />
        ) : (
          <p className="text-sm text-muted-foreground">Choose a database to browse its objects.</p>
        )}
      </div>

      <Separator />
      <div className="shrink-0 p-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="flex h-11 w-full justify-start gap-3 px-3">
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
