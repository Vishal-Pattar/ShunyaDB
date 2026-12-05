import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Database,
  History,
  Lock,
  Moon,
  Pencil,
  Plug,
  Plus,
  Sun,
  Trash2,
  Unplug,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  type ConnectionInput,
  type ConnectionProfile,
  type ConnectionTestResult,
  commands,
  type ErrorPayload,
} from "@/bindings";
import { AuditLogPanel } from "@/components/connections/AuditLogPanel";
import { ConnectionDialog } from "@/components/connections/ConnectionDialog";
import { ProdSafetyBanner } from "@/components/connections/ProdSafetyBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useSessionUiStore } from "@/stores/sessionStore";

function formatError(err: unknown): string {
  if (typeof err === "object" && err !== null && "code" in err && "message" in err) {
    const payload = err as ErrorPayload;
    return `${payload.code}: ${payload.message}`;
  }
  return err instanceof Error ? err.message : "Unexpected error";
}

export default function App() {
  const queryClient = useQueryClient();
  const {
    dark,
    dialogOpen,
    editingConnection,
    showAuditLog,
    toggleDark,
    openCreateDialog,
    openEditDialog,
    closeDialog,
    setShowAuditLog,
  } = useSessionUiStore();

  const [testFeedback, setTestFeedback] = useState<{
    id: string;
    result?: ConnectionTestResult;
    error?: string;
  } | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  const connectionsQuery = useQuery({
    queryKey: ["connections"],
    queryFn: () => commands.listConnections(),
  });

  const activeSessionQuery = useQuery({
    queryKey: ["active-session"],
    queryFn: () => commands.getActiveSession(),
  });

  const auditLogQuery = useQuery({
    queryKey: ["audit-log"],
    queryFn: () => commands.listAuditLog(50),
    enabled: showAuditLog,
  });

  const saveMutation = useMutation({
    mutationFn: (input: ConnectionInput) => commands.saveConnection(input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["connections"] });
      closeDialog();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => commands.deleteConnection(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["connections"] });
      await queryClient.invalidateQueries({ queryKey: ["active-session"] });
    },
  });

  const testMutation = useMutation({
    mutationFn: (id: string) => commands.testConnection(id),
    onSuccess: (result, id) => setTestFeedback({ id, result }),
    onError: (err, id) => setTestFeedback({ id, error: formatError(err) }),
  });

  const connectMutation = useMutation({
    mutationFn: (id: string) => commands.connectSession(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["active-session"] });
      await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: () => commands.disconnectSession(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["active-session"] });
    },
  });

  const unlockMutation = useMutation({
    mutationFn: (id: string) => commands.unlockProdWrites(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["active-session"] });
      await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
    },
  });

  const lockMutation = useMutation({
    mutationFn: (id: string) => commands.lockProdWrites(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["active-session"] });
      await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
    },
  });

  const activeSession = activeSessionQuery.data ?? null;
  const connections = connectionsQuery.data ?? [];

  return (
    <main className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="h-11 border-b border-border px-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Database className="size-4 text-primary" />
          <span className="text-sm font-semibold tracking-tight">ShunyaDB</span>
          <Badge variant="secondary" className="font-mono text-[11px]">
            Phase 1
          </Badge>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant={showAuditLog ? "default" : "ghost"}
            size="sm"
            onClick={() => setShowAuditLog(!showAuditLog)}
          >
            <History className="size-3.5" />
            Audit Log
          </Button>
          <Button variant="ghost" size="icon" aria-label="Toggle color theme" onClick={toggleDark}>
            {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </Button>
        </div>
      </header>

      {activeSession && (
        <ProdSafetyBanner
          session={activeSession}
          isMutating={unlockMutation.isPending || lockMutation.isPending}
          onUnlockWrites={async (id) => {
            await unlockMutation.mutateAsync(id);
          }}
          onLockWrites={async (id) => {
            await lockMutation.mutateAsync(id);
          }}
        />
      )}

      <div className="flex-1 grid grid-cols-1 md:grid-cols-[320px_1fr]">
        <aside className="border-r border-border p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Connections
            </h2>
            <Button size="sm" onClick={openCreateDialog}>
              <Plus className="size-3.5" />
              New
            </Button>
          </div>

          {connectionsQuery.isLoading && (
            <p className="text-xs text-muted-foreground">Loading connections...</p>
          )}

          {connectionsQuery.isError && (
            <div className="rounded-md border border-destructive/50 bg-destructive/10 p-2.5 text-xs text-destructive">
              {formatError(connectionsQuery.error)}
            </div>
          )}

          {!connectionsQuery.isLoading && connections.length === 0 && (
            <div className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
              No saved connections yet. Click <strong>New</strong> to add SQLite, PostgreSQL, or
              MongoDB.
            </div>
          )}

          <div className="space-y-2">
            {connections.map((conn: ConnectionProfile) => {
              const isActive = activeSession?.connectionId === conn.id;
              return (
                <div
                  key={conn.id}
                  className={`rounded-md border p-3 text-xs space-y-2 transition-colors ${
                    isActive ? "border-primary bg-accent/40" : "border-border bg-card"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium truncate flex items-center gap-1.5">
                        {conn.environment === "prod" && (
                          <Lock className="size-3 text-destructive shrink-0" />
                        )}
                        <span className="truncate">{conn.name}</span>
                      </div>
                      <div className="text-muted-foreground font-mono truncate mt-0.5">
                        {conn.engine === "sqlite"
                          ? conn.database
                          : `${conn.host}:${conn.port}/${conn.database}`}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {conn.engine}
                      </Badge>
                      <Badge
                        variant={conn.environment === "prod" ? "destructive" : "secondary"}
                        className="uppercase text-[10px]"
                      >
                        {conn.environment}
                      </Badge>
                    </div>
                  </div>

                  {testFeedback?.id === conn.id && (
                    <div
                      className={`rounded px-2 py-1 text-[11px] ${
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

                  <div className="flex items-center justify-between gap-1 pt-1">
                    <div className="flex items-center gap-1">
                      {isActive ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void disconnectMutation.mutateAsync()}
                        >
                          <Unplug className="size-3" />
                          Disconnect
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          onClick={() => void connectMutation.mutateAsync(conn.id)}
                          disabled={connectMutation.isPending}
                        >
                          <Plug className="size-3" />
                          Connect
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={testMutation.isPending}
                        onClick={() => void testMutation.mutateAsync(conn.id)}
                      >
                        <CheckCircle2 className="size-3" />
                        Test
                      </Button>
                    </div>

                    <div className="flex items-center gap-0.5">
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Edit ${conn.name}`}
                        onClick={() => openEditDialog(conn)}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Delete ${conn.name}`}
                        onClick={() => void deleteMutation.mutateAsync(conn.id)}
                      >
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        <section className="p-6 space-y-6">
          {showAuditLog ? (
            <Card>
              <CardHeader>
                <CardTitle>Local Audit Log</CardTitle>
                <CardDescription>
                  Every executed statement and safety transition is recorded locally in SQLite
                  (never secrets or result data).
                </CardDescription>
              </CardHeader>
              <CardContent>
                <AuditLogPanel
                  entries={auditLogQuery.data ?? []}
                  isLoading={auditLogQuery.isLoading}
                />
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>
                  {activeSession
                    ? `Active Session: ${activeSession.connectionName}`
                    : "No Active Session"}
                </CardTitle>
                <CardDescription>
                  {activeSession
                    ? "Production safety and statement classification are enforced in the Rust backend."
                    : "Select a saved connection on the left or create a new SQLite, PostgreSQL, or MongoDB profile."}
                </CardDescription>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground space-y-2">
                {activeSession ? (
                  <div className="grid grid-cols-2 gap-3 max-w-md font-mono">
                    <div className="rounded border border-border p-2.5">
                      <div className="text-[11px] text-muted-foreground">Environment</div>
                      <div className="text-foreground font-semibold uppercase mt-0.5">
                        {activeSession.environment}
                      </div>
                    </div>
                    <div className="rounded border border-border p-2.5">
                      <div className="text-[11px] text-muted-foreground">Write Mode</div>
                      <div className="text-foreground font-semibold mt-0.5">
                        {activeSession.isReadOnly ? "Read-Only (Locked)" : "Read / Write"}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p>
                    Passwords and connection URIs are stored exclusively in{" "}
                    <strong>Windows Credential Manager</strong> via <code>keyring</code>.
                  </p>
                )}
              </CardContent>
            </Card>
          )}
        </section>
      </div>

      <ConnectionDialog
        open={dialogOpen}
        editing={editingConnection}
        onClose={closeDialog}
        isSaving={saveMutation.isPending}
        errorMessage={saveMutation.isError ? formatError(saveMutation.error) : null}
        onSave={async (input) => {
          await saveMutation.mutateAsync(input);
        }}
      />
    </main>
  );
}
