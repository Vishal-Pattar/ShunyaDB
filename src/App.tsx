import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Command as CommandIcon, Menu, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  type ConnectionInput,
  type ConnectionTestResult,
  commands,
  type ErrorPayload,
  type QueryResult,
  type SchemaItem,
} from "@/bindings";
import { CommandPalette } from "@/components/CommandPalette";
import { AuditLogPanel } from "@/components/connections/AuditLogPanel";
import { ConnectionDialog } from "@/components/connections/ConnectionDialog";
import { ConnectionSidebar } from "@/components/connections/ConnectionSidebar";
import { ProdSafetyBanner } from "@/components/connections/ProdSafetyBanner";
import { DestructiveConfirmDialog } from "@/components/query/DestructiveConfirmDialog";
import { QueryWorkbench } from "@/components/query/QueryWorkbench";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useSessionUiStore } from "@/stores/sessionStore";

function formatError(err: unknown): string {
  if (typeof err === "object" && err !== null && "code" in err && "message" in err) {
    const payload = err as ErrorPayload;
    return `${payload.code}: ${payload.message}`;
  }
  return err instanceof Error ? err.message : "Unexpected error";
}

interface QueryExecution {
  nextPage: number;
  timeoutMs: number;
  destructiveConfirmed?: boolean;
  queryText?: string;
  collection?: string | null;
  mongoOperation?: string | null;
  refreshQuery?: string;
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

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{
    id: string;
    result?: ConnectionTestResult;
    error?: string;
  } | null>(null);

  const [selectedSchemaItem, setSelectedSchemaItem] = useState<string | null>(null);
  const [selectedTable, setSelectedTable] = useState<{ schema: string; name: string } | null>(null);
  const [queryText, setQueryText] = useState("SELECT 1;");
  const [collectionName, setCollectionName] = useState("");
  const [mongoOperation, setMongoOperation] = useState("find");
  const [page, setPage] = useState(0);
  const [queryResult, setQueryResult] = useState<QueryResult | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [pendingDestructive, setPendingDestructive] = useState<QueryExecution | null>(null);
  const activeQueryIdRef = useRef<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        openCreateDialog();
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        setShowAuditLog(!showAuditLog);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openCreateDialog, setShowAuditLog, showAuditLog]);

  const connectionsQuery = useQuery({
    queryKey: ["connections"],
    queryFn: () => commands.listConnections(),
  });

  const activeSessionQuery = useQuery({
    queryKey: ["active-session"],
    queryFn: () => commands.getActiveSession(),
  });

  const activeSession = activeSessionQuery.data ?? null;
  const connections = connectionsQuery.data ?? [];
  const activeProfile = activeSession
    ? (connections.find((c) => c.id === activeSession.connectionId) ?? null)
    : null;

  const schemaQuery = useQuery({
    queryKey: ["schema", activeSession?.connectionId],
    queryFn: () => {
      if (!activeSession) return Promise.resolve([]);
      return commands.listSchemaItems(activeSession.connectionId);
    },
    enabled: Boolean(activeSession),
  });

  const auditLogQuery = useQuery({
    queryKey: ["audit-log"],
    queryFn: () => commands.listAuditLog(50),
    enabled: showAuditLog,
  });

  const historyQuery = useQuery({
    queryKey: ["query-history"],
    queryFn: () => commands.listQueryHistory(50),
    enabled: Boolean(activeSession),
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
    onSuccess: async (session) => {
      setQueryResult(null);
      setQueryError(null);
      setSelectedSchemaItem(null);
      setSelectedTable(null);
      setPage(0);
      setMobileSidebarOpen(false);
      const profile = connections.find((c) => c.id === session.connectionId);
      setQueryText(profile?.engine === "mongoDb" ? "{}" : "SELECT 1;");
      setCollectionName("");
      setMongoOperation("find");
      await queryClient.invalidateQueries({ queryKey: ["active-session"] });
      await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: () => commands.disconnectSession(),
    onSuccess: async () => {
      setQueryResult(null);
      setQueryError(null);
      setSelectedSchemaItem(null);
      setSelectedTable(null);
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

  const runQueryMutation = useMutation({
    mutationFn: async (vars: QueryExecution) => {
      if (!activeSession) throw new Error("No active session");
      const queryId = crypto.randomUUID();
      activeQueryIdRef.current = queryId;
      return commands.executeQuery({
        queryId,
        connectionId: activeSession.connectionId,
        query: vars.queryText ?? queryText,
        collection: vars.collection !== undefined ? vars.collection : collectionName.trim() || null,
        mongoOperation:
          vars.mongoOperation !== undefined
            ? vars.mongoOperation
            : activeProfile?.engine === "mongoDb"
              ? mongoOperation
              : null,
        page: vars.nextPage,
        pageSize: 50,
        timeoutMs: vars.timeoutMs,
        destructiveConfirmed: vars.destructiveConfirmed ?? false,
      });
    },
    onSuccess: async (res, vars) => {
      activeQueryIdRef.current = null;
      setPendingDestructive(null);
      setPage(vars.nextPage);
      setQueryResult(res);
      setQueryError(null);
      if (
        activeSession &&
        vars.collection &&
        vars.refreshQuery !== undefined &&
        ["insertOne", "replaceOne", "deleteOne"].includes(vars.mongoOperation ?? "")
      ) {
        const refreshId = crypto.randomUUID();
        activeQueryIdRef.current = refreshId;
        try {
          const refreshed = await commands.executeQuery({
            queryId: refreshId,
            connectionId: activeSession.connectionId,
            query: vars.refreshQuery,
            collection: vars.collection,
            mongoOperation: "find",
            page: 0,
            pageSize: 50,
            timeoutMs: vars.timeoutMs,
            destructiveConfirmed: false,
          });
          setQueryResult(refreshed);
          setPage(0);
        } catch (err) {
          setQueryError(formatError(err));
        } finally {
          activeQueryIdRef.current = null;
        }
      }
      await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
      await queryClient.invalidateQueries({ queryKey: ["query-history"] });
    },
    onError: async (err, vars) => {
      activeQueryIdRef.current = null;
      if (
        typeof err === "object" &&
        err !== null &&
        "code" in err &&
        (err as { code?: unknown }).code === "DESTRUCTIVE_CONFIRMATION_REQUIRED"
      ) {
        setPendingDestructive(vars);
        setQueryError(null);
      } else {
        setQueryError(formatError(err));
      }
      await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
    },
  });

  const handleSelectSchemaItem = (item: SchemaItem, preview = false) => {
    const fullName =
      item.kind === "collection" || item.schema === "main"
        ? item.name
        : `${item.schema}.${item.name}`;
    const isCollection = item.kind === "collection";
    const nextQuery = isCollection ? "{}" : `SELECT * FROM ${fullName} LIMIT 100;`;
    setSelectedSchemaItem(fullName);
    setMobileSidebarOpen(false);
    if (isCollection) {
      setSelectedTable(null);
      setCollectionName(item.name);
      setMongoOperation("find");
    } else {
      setSelectedTable({ schema: item.schema, name: item.name });
      setCollectionName("");
    }
    setQueryText(nextQuery);

    if (preview) {
      setQueryError(null);
      runQueryMutation.mutate({
        nextPage: 0,
        timeoutMs: 15_000,
        queryText: nextQuery,
        collection: isCollection ? item.name : null,
        mongoOperation: isCollection ? "find" : null,
      });
    }
  };

  const sidebarNode = (
    <ConnectionSidebar
      connections={connections}
      isLoading={connectionsQuery.isLoading}
      errorMessage={connectionsQuery.isError ? formatError(connectionsQuery.error) : null}
      activeSession={activeSession}
      dark={dark}
      showAuditLog={showAuditLog}
      schemaItems={schemaQuery.data ?? []}
      schemaLoading={schemaQuery.isLoading}
      schemaError={schemaQuery.isError ? formatError(schemaQuery.error) : null}
      selectedSchemaItem={selectedSchemaItem}
      testFeedback={testFeedback}
      isConnecting={connectMutation.isPending}
      onNewConnection={openCreateDialog}
      onConnect={(id) => void connectMutation.mutateAsync(id)}
      onDisconnect={() => void disconnectMutation.mutateAsync()}
      onTest={(id) => void testMutation.mutateAsync(id)}
      onEdit={openEditDialog}
      onDelete={(id) => void deleteMutation.mutateAsync(id)}
      onRefreshSchema={() => void schemaQuery.refetch()}
      onSelectSchemaItem={handleSelectSchemaItem}
      onOpenSchemaItem={(item) => handleSelectSchemaItem(item, true)}
      onToggleTheme={toggleDark}
      onToggleAuditLog={() => setShowAuditLog(!showAuditLog)}
    />
  );

  return (
    <main className="h-screen w-screen overflow-hidden bg-background text-foreground flex flex-col">
      {/* Top Workbench Bar */}
      <header className="min-h-14 shrink-0 border-b border-sidebar-border bg-sidebar px-4 py-2 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="md:hidden size-10"
                aria-label="Open connections sidebar"
              >
                <Menu className="size-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-[320px] p-0 flex flex-col">
              <SheetHeader className="sr-only">
                <SheetTitle>Connections &amp; Explorer</SheetTitle>
                <SheetDescription>Manage connections and browse schemas</SheetDescription>
              </SheetHeader>
              {sidebarNode}
            </SheetContent>
          </Sheet>

          <span className="text-base font-semibold tracking-tight">ShunyaDB</span>
          {activeSession ? (
            <Badge
              variant={
                activeSession.environment === "prod"
                  ? "destructive"
                  : activeSession.environment === "staging"
                    ? "warning"
                    : "success"
              }
              className="font-mono text-sm hidden sm:inline-flex gap-2 px-2.5 py-1"
            >
              <span
                className={`size-1.5 rounded-full ${
                  activeSession.environment === "prod"
                    ? "bg-destructive"
                    : activeSession.environment === "staging"
                      ? "bg-amber-500"
                      : "bg-emerald-500"
                }`}
              />
              {activeSession.environment.toUpperCase()}
            </Badge>
          ) : (
            <Badge variant="secondary" className="font-mono text-xs hidden sm:inline-flex">
              v0.1.0
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            variant="outline"
            size="sm"
            className="h-9 text-sm"
            aria-label="Open command palette"
            onClick={() => setPaletteOpen(true)}
          >
            <CommandIcon data-icon="inline-start" />
            <span className="hidden sm:inline">Commands</span>
            <kbd className="hidden sm:inline ml-1 rounded bg-muted px-1.5 py-0.5 text-xs font-mono">
              Ctrl+K
            </kbd>
          </Button>
        </div>
      </header>

      {/* Prod / Staging Safety Banner */}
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

      {/* Main Resizable Split Workbench */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <ResizablePanelGroup orientation="horizontal" className="flex-1 min-h-0">
          <ResizablePanel
            defaultSize="24%"
            minSize="18%"
            maxSize="38%"
            className="hidden md:flex flex-col min-h-0 bg-sidebar"
          >
            {sidebarNode}
          </ResizablePanel>

          <ResizableHandle withHandle className="hidden md:flex" />

          <ResizablePanel defaultSize="76%" minSize="40%" className="flex flex-col min-h-0">
            {activeSession && activeProfile ? (
              <QueryWorkbench
                session={activeSession}
                engine={activeProfile.engine}
                dark={dark}
                queryText={queryText}
                collectionName={collectionName}
                mongoOperation={mongoOperation}
                selectedTable={selectedTable}
                page={page}
                isRunning={runQueryMutation.isPending}
                result={queryResult}
                errorMessage={queryError}
                history={historyQuery.data ?? []}
                historyLoading={historyQuery.isLoading}
                onQueryTextChange={setQueryText}
                onCollectionNameChange={setCollectionName}
                onMongoOperationChange={setMongoOperation}
                onRun={(nextPage, timeoutMs) =>
                  void runQueryMutation.mutate({ nextPage, timeoutMs })
                }
                onMongoDocumentAction={(operation, actionQuery) =>
                  void runQueryMutation.mutate({
                    nextPage: 0,
                    timeoutMs: 15_000,
                    queryText: actionQuery,
                    collection: collectionName,
                    mongoOperation: operation,
                    refreshQuery: queryText,
                  })
                }
                onCancel={() => {
                  const qid = activeQueryIdRef.current;
                  if (qid) void commands.cancelQuery(qid);
                }}
                onInlineSave={async (column, newValue, pkColumn, pkValue) => {
                  if (!selectedTable) return;
                  await commands.updateCell({
                    connectionId: activeSession.connectionId,
                    schema: selectedTable.schema,
                    table: selectedTable.name,
                    column,
                    newValue,
                    pkColumn,
                    pkValue,
                  });
                  void runQueryMutation.mutate({ nextPage: page, timeoutMs: 15_000 });
                }}
              />
            ) : (
              <div className="h-full flex items-center justify-center p-6">
                <Card className="w-full max-w-lg border-border shadow-lg">
                  <CardHeader>
                    <CardTitle className="text-xl">Start with a connection</CardTitle>
                    <CardDescription className="text-base leading-relaxed">
                      Connect to a saved profile or create a new SQLite, PostgreSQL, or MongoDB
                      connection.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4 text-sm text-muted-foreground">
                    <div className="flex flex-wrap gap-3">
                      <Button size="default" onClick={openCreateDialog}>
                        <Plus data-icon="inline-start" />
                        New Connection
                      </Button>
                      <Button size="default" variant="outline" onClick={() => setPaletteOpen(true)}>
                        <CommandIcon data-icon="inline-start" />
                        Command Palette (Ctrl+K)
                      </Button>
                    </div>
                    <p>
                      Credentials are stored in <strong>Windows Credential Manager</strong>, and{" "}
                      <code>prod</code> connections default to read-only enforced in Rust.
                    </p>
                  </CardContent>
                </Card>
              </div>
            )}
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>

      {/* Audit Log Slide-Over Sheet */}
      <Sheet open={showAuditLog} onOpenChange={setShowAuditLog}>
        <SheetContent side="right" className="w-full sm:max-w-2xl p-5 flex flex-col">
          <SheetHeader>
            <SheetTitle>Local Audit Log</SheetTitle>
            <SheetDescription>
              Every executed statement and safety transition is recorded locally in SQLite (never
              secrets or result data).
            </SheetDescription>
          </SheetHeader>
          <ScrollArea className="flex-1 mt-4 pr-2">
            <AuditLogPanel entries={auditLogQuery.data ?? []} isLoading={auditLogQuery.isLoading} />
          </ScrollArea>
        </SheetContent>
      </Sheet>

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

      <DestructiveConfirmDialog
        open={Boolean(pendingDestructive)}
        statementPreview={
          (pendingDestructive?.mongoOperation ?? mongoOperation) !== null &&
          activeProfile?.engine === "mongoDb"
            ? `${pendingDestructive?.mongoOperation ?? mongoOperation} on ${pendingDestructive?.collection ?? (collectionName || "<collection>")}: ${pendingDestructive?.queryText ?? queryText}`
            : (pendingDestructive?.queryText ?? queryText)
        }
        isExecuting={runQueryMutation.isPending}
        onCancel={() => setPendingDestructive(null)}
        onConfirm={() => {
          if (!pendingDestructive) return;
          void runQueryMutation.mutate({ ...pendingDestructive, destructiveConfirmed: true });
        }}
      />

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        connections={connections}
        dark={dark}
        onConnect={(id) => void connectMutation.mutateAsync(id)}
        onNewConnection={openCreateDialog}
        onToggleAuditLog={() => setShowAuditLog(!showAuditLog)}
        onToggleTheme={toggleDark}
      />
    </main>
  );
}
