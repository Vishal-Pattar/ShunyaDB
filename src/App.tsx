import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Command as CommandIcon, Menu, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  type ConnectionInput,
  type ConnectionTestResult,
  commands,
  type DatabaseEngine,
  type ErrorPayload,
  type QueryResult,
  type SavedQuery,
  type SaveQueryInput,
  type SchemaItem,
  type TableColumnInfo,
} from "@/bindings";
import { CommandPalette } from "@/components/CommandPalette";
import { AuditLogPanel } from "@/components/connections/AuditLogPanel";
import { ConnectionDialog } from "@/components/connections/ConnectionDialog";
import { ConnectionSidebar } from "@/components/connections/ConnectionSidebar";
import { ProdSafetyBanner } from "@/components/connections/ProdSafetyBanner";
import { DestructiveConfirmDialog } from "@/components/query/DestructiveConfirmDialog";
import { QueryWorkbench } from "@/components/query/QueryWorkbench";
import { TableDataView } from "@/components/query/TableDataView";
import { TableStructureView } from "@/components/query/TableStructureView";
import { SettingsPanel } from "@/components/settings/SettingsPanel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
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

interface TableTab {
  id: string;
  title: string;
  schema: string;
  name: string;
  isCollection: boolean;
  page: number;
  isLoading: boolean;
  result: QueryResult | null;
  error: string | null;
}

interface SchemaTab {
  id: string;
  title: string;
  schema: string;
  name: string;
  isCollection: boolean;
  isLoading: boolean;
  columns: TableColumnInfo[];
  error: string | null;
}

interface QueryTab {
  id: string;
  title: string;
  queryText: string;
  collectionName: string;
  mongoOperation: string;
  page: number;
  result: QueryResult | null;
  error: string | null;
  savedQueryId: string | null;
}

function createQueryTab(index: number, engine?: DatabaseEngine): QueryTab {
  return {
    id: `query-${index}`,
    title: `Query ${index}`,
    queryText: engine === "mongoDb" ? "{}" : "SELECT 1;",
    collectionName: "",
    mongoOperation: "find",
    page: 0,
    result: null,
    error: null,
    savedQueryId: null,
  };
}

function nextQueryIndex(openTabs: QueryTab[], savedQueries: SavedQuery[]): number {
  const used = new Set<string>([
    ...openTabs.map((t) => t.title.trim()),
    ...savedQueries.map((q) => q.name.trim()),
  ]);
  let index = 1;
  while (used.has(`Query ${index}`)) {
    index += 1;
  }
  return index;
}

interface QueryExecution {
  tabId?: string;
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
    showSettings,
    tablePageSize,
    queryPageSize,
    defaultTimeoutMs,
    toggleDark,
    setDark,
    setTablePageSize,
    setQueryPageSize,
    setDefaultTimeoutMs,
    openCreateDialog,
    openEditDialog,
    closeDialog,
    setShowAuditLog,
    setShowSettings,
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
  const [queryTabs, setQueryTabs] = useState<QueryTab[]>(() => [createQueryTab(1)]);
  const [pendingDestructive, setPendingDestructive] = useState<QueryExecution | null>(null);
  const [tableTabs, setTableTabs] = useState<TableTab[]>([]);
  const [schemaTabs, setSchemaTabs] = useState<SchemaTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>("query-1");
  const activeQueryIdRef = useRef<string | null>(null);
  const openingTableRef = useRef<Set<string>>(new Set());

  const updateQueryTab = (tabId: string, updater: (tab: QueryTab) => QueryTab) => {
    setQueryTabs((prev) => prev.map((tab) => (tab.id === tabId ? updater(tab) : tab)));
  };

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

  const [auditPage, setAuditPage] = useState(0);
  const [auditPageSize, setAuditPageSize] = useState(25);

  const auditLogQuery = useQuery({
    queryKey: ["audit-log", auditPage, auditPageSize],
    queryFn: () => commands.listAuditLog(auditPageSize, auditPage * auditPageSize),
    enabled: showAuditLog,
  });

  const historyQuery = useQuery({
    queryKey: ["query-history"],
    queryFn: () => commands.listQueryHistory(50),
    enabled: Boolean(activeSession),
  });

  const savedQueriesQuery = useQuery({
    queryKey: ["saved-queries"],
    queryFn: () => commands.listSavedQueries(),
    enabled: Boolean(activeSession),
  });

  const saveQueryMutation = useMutation({
    mutationFn: (input: SaveQueryInput) => commands.saveQueryItem(input),
    onSuccess: async (saved) => {
      const targetId = activeQueryTab.id;
      updateQueryTab(targetId, (tab) => ({ ...tab, savedQueryId: saved.id }));
      await queryClient.invalidateQueries({ queryKey: ["saved-queries"] });
    },
  });

  const deleteSavedQueryMutation = useMutation({
    mutationFn: (id: string) => commands.deleteSavedQuery(id),
    onSuccess: async (_, deletedId) => {
      setQueryTabs((prev) =>
        prev.map((tab) => (tab.savedQueryId === deletedId ? { ...tab, savedQueryId: null } : tab)),
      );
      await queryClient.invalidateQueries({ queryKey: ["saved-queries"] });
    },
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
      setSelectedSchemaItem(null);
      setSelectedTable(null);
      setTableTabs([]);
      setSchemaTabs([]);
      openingTableRef.current.clear();
      setMobileSidebarOpen(false);
      const profile = connections.find((c) => c.id === session.connectionId);
      const initialTab = createQueryTab(1, profile?.engine);
      setQueryTabs([initialTab]);
      setActiveTabId(initialTab.id);
      await queryClient.invalidateQueries({ queryKey: ["active-session"] });
      await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
      await queryClient.invalidateQueries({ queryKey: ["saved-queries"] });
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: () => commands.disconnectSession(),
    onSuccess: async () => {
      setSelectedSchemaItem(null);
      setSelectedTable(null);
      setTableTabs([]);
      setSchemaTabs([]);
      openingTableRef.current.clear();
      const initialTab = createQueryTab(1);
      setQueryTabs([initialTab]);
      setActiveTabId(initialTab.id);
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
      const targetTab =
        queryTabs.find((t) => t.id === (vars.tabId ?? activeQueryTab.id)) ?? activeQueryTab;
      const queryId = crypto.randomUUID();
      activeQueryIdRef.current = queryId;
      return commands.executeQuery({
        queryId,
        connectionId: activeSession.connectionId,
        query: vars.queryText ?? targetTab.queryText,
        collection:
          vars.collection !== undefined ? vars.collection : targetTab.collectionName.trim() || null,
        mongoOperation:
          vars.mongoOperation !== undefined
            ? vars.mongoOperation
            : activeProfile?.engine === "mongoDb"
              ? targetTab.mongoOperation
              : null,
        page: vars.nextPage,
        pageSize: queryPageSize,
        timeoutMs: vars.timeoutMs,
        destructiveConfirmed: vars.destructiveConfirmed ?? false,
      });
    },
    onSuccess: async (res, vars) => {
      activeQueryIdRef.current = null;
      setPendingDestructive(null);
      const targetId = vars.tabId ?? activeQueryTab.id;
      updateQueryTab(targetId, (tab) => ({
        ...tab,
        page: vars.nextPage,
        result: res,
        error: null,
      }));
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
            pageSize: queryPageSize,
            timeoutMs: vars.timeoutMs,
            destructiveConfirmed: false,
          });
          updateQueryTab(targetId, (tab) => ({ ...tab, result: refreshed, page: 0 }));
        } catch (err) {
          updateQueryTab(targetId, (tab) => ({ ...tab, error: formatError(err) }));
        } finally {
          activeQueryIdRef.current = null;
        }
      }
      await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
      await queryClient.invalidateQueries({ queryKey: ["query-history"] });
    },
    onError: async (err, vars) => {
      activeQueryIdRef.current = null;
      const targetId = vars.tabId ?? activeQueryTab.id;
      if (
        typeof err === "object" &&
        err !== null &&
        "code" in err &&
        (err as { code?: unknown }).code === "DESTRUCTIVE_CONFIRMATION_REQUIRED"
      ) {
        setPendingDestructive(vars);
        updateQueryTab(targetId, (tab) => ({ ...tab, error: null }));
      } else {
        updateQueryTab(targetId, (tab) => ({ ...tab, error: formatError(err) }));
      }
      await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
    },
  });

  const fetchTableTabPage = async (tab: TableTab, nextPage: number) => {
    if (!activeSession) return;
    setTableTabs((prev) =>
      prev.map((t) => (t.id === tab.id ? { ...t, isLoading: true, error: null } : t)),
    );
    const fullName =
      tab.isCollection || tab.schema === "main" ? tab.name : `${tab.schema}.${tab.name}`;
    try {
      const res = await commands.executeQuery({
        queryId: crypto.randomUUID(),
        connectionId: activeSession.connectionId,
        query: tab.isCollection ? "{}" : `SELECT * FROM ${fullName}`,
        collection: tab.isCollection ? tab.name : null,
        mongoOperation: tab.isCollection ? "find" : null,
        page: nextPage,
        pageSize: tablePageSize,
        timeoutMs: 15_000,
        destructiveConfirmed: false,
      });
      setTableTabs((prev) =>
        prev.map((t) =>
          t.id === tab.id
            ? { ...t, page: nextPage, isLoading: false, result: res, error: null }
            : t,
        ),
      );
    } catch (err) {
      setTableTabs((prev) =>
        prev.map((t) =>
          t.id === tab.id ? { ...t, isLoading: false, error: formatError(err) } : t,
        ),
      );
    }
  };

  const handleOpenTableTab = (item: SchemaItem) => {
    const fullName =
      item.kind === "collection" || item.schema === "main"
        ? item.name
        : `${item.schema}.${item.name}`;
    const isCollection = item.kind === "collection";
    const tabId = `table:${item.schema}.${item.name}`;
    setSelectedSchemaItem(fullName);
    setMobileSidebarOpen(false);
    setActiveTabId(tabId);

    if (openingTableRef.current.has(tabId)) return;
    openingTableRef.current.add(tabId);

    const newTab: TableTab = {
      id: tabId,
      title: fullName,
      schema: item.schema,
      name: item.name,
      isCollection,
      page: 0,
      isLoading: true,
      result: null,
      error: null,
    };
    setTableTabs((prev) => (prev.some((t) => t.id === tabId) ? prev : [...prev, newTab]));
    void fetchTableTabPage(newTab, 0);
  };

  const handleNewQueryTab = () => {
    const index = nextQueryIndex(queryTabs, savedQueriesQuery.data ?? []);
    const next = createQueryTab(index, activeProfile?.engine);
    setQueryTabs((prev) => [...prev, next]);
    setActiveTabId(next.id);
  };

  const handleCloseQueryTab = (tabId: string) => {
    if (queryTabs.length <= 1) {
      const reset = createQueryTab(1, activeProfile?.engine);
      setQueryTabs([reset]);
      setActiveTabId(reset.id);
      return;
    }
    const idx = queryTabs.findIndex((t) => t.id === tabId);
    const remaining = queryTabs.filter((t) => t.id !== tabId);
    setQueryTabs(remaining);
    if (activeTabId === tabId) {
      const fallback = remaining[Math.max(0, idx - 1)] ?? remaining[0];
      if (fallback) setActiveTabId(fallback.id);
    }
  };

  const fetchSchemaTab = async (tab: SchemaTab) => {
    if (!activeSession) return;
    setSchemaTabs((prev) =>
      prev.map((t) => (t.id === tab.id ? { ...t, isLoading: true, error: null } : t)),
    );
    try {
      const cols = await commands.getTableStructure(
        activeSession.connectionId,
        tab.schema,
        tab.name,
      );
      setSchemaTabs((prev) =>
        prev.map((t) =>
          t.id === tab.id ? { ...t, isLoading: false, columns: cols, error: null } : t,
        ),
      );
    } catch (err) {
      setSchemaTabs((prev) =>
        prev.map((t) =>
          t.id === tab.id ? { ...t, isLoading: false, error: formatError(err) } : t,
        ),
      );
    }
  };

  const handleOpenSchemaTab = (item: SchemaItem) => {
    const fullName =
      item.kind === "collection" || item.schema === "main"
        ? item.name
        : `${item.schema}.${item.name}`;
    const isCollection = item.kind === "collection";
    const tabId = `schema:${item.schema}.${item.name}`;
    setSelectedSchemaItem(fullName);
    setMobileSidebarOpen(false);
    setShowAuditLog(false);
    setActiveTabId(tabId);

    const existing = schemaTabs.find((t) => t.id === tabId);
    if (existing) return;

    const newTab: SchemaTab = {
      id: tabId,
      title: `${fullName} (Schema)`,
      schema: item.schema,
      name: item.name,
      isCollection,
      isLoading: true,
      columns: [],
      error: null,
    };
    setSchemaTabs((prev) => [...prev, newTab]);
    void fetchSchemaTab(newTab);
  };

  const handleCloseSchemaTab = (tabId: string) => {
    setSchemaTabs((prev) => prev.filter((t) => t.id !== tabId));
    if (activeTabId === tabId) {
      setActiveTabId(queryTabs[0]?.id ?? "query-1");
    }
  };

  const handleCloseTableTab = (tabId: string) => {
    openingTableRef.current.delete(tabId);
    setTableTabs((prev) => prev.filter((t) => t.id !== tabId));
    if (activeTabId === tabId) {
      setActiveTabId(queryTabs[0]?.id ?? "query-1");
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
      showSettings={showSettings}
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
      onSelectSchemaItem={(item) => {
        const fullName =
          item.kind === "collection" || item.schema === "main"
            ? item.name
            : `${item.schema}.${item.name}`;
        setSelectedSchemaItem(fullName);
      }}
      onOpenSchemaItem={handleOpenTableTab}
      onViewSchemaItem={handleOpenSchemaTab}
      onOpenCommands={() => setPaletteOpen(true)}
      onToggleTheme={toggleDark}
      onToggleAuditLog={() => setShowAuditLog(!showAuditLog)}
      onToggleSettings={() => setShowSettings(!showSettings)}
    />
  );

  const activeTableTab = tableTabs.find((t) => t.id === activeTabId) ?? null;
  const activeSchemaTab = schemaTabs.find((t) => t.id === activeTabId) ?? null;
  const activeQueryTab =
    queryTabs.find((t) => t.id === activeTabId) ?? queryTabs[0] ?? createQueryTab(1);

  const mobileSidebarDrawer = (
    <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="md:hidden size-8 shrink-0"
          aria-label="Open connections sidebar"
        >
          <Menu className="size-4" />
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
  );

  return (
    <main className="h-screen w-screen overflow-hidden bg-background text-foreground flex flex-col">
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
            {showSettings ? (
              <SettingsPanel
                dark={dark}
                tablePageSize={tablePageSize}
                queryPageSize={queryPageSize}
                defaultTimeoutMs={defaultTimeoutMs}
                onSetDark={setDark}
                onSetTablePageSize={setTablePageSize}
                onSetQueryPageSize={setQueryPageSize}
                onSetDefaultTimeoutMs={setDefaultTimeoutMs}
                onOpenAuditLog={() => setShowAuditLog(true)}
                onOpenCommands={() => setPaletteOpen(true)}
                onClose={() => setShowSettings(false)}
              />
            ) : showAuditLog ? (
              <AuditLogPanel
                entries={auditLogQuery.data?.entries ?? []}
                total={auditLogQuery.data?.total ?? 0}
                page={auditPage}
                pageSize={auditPageSize}
                isLoading={auditLogQuery.isLoading}
                onPageChange={setAuditPage}
                onPageSizeChange={setAuditPageSize}
                onRefresh={() => void auditLogQuery.refetch()}
                onClose={() => setShowAuditLog(false)}
              />
            ) : activeSession && activeProfile ? (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {/* VS Code-style Tab Bar */}
                <div className="h-11 shrink-0 border-b border-border bg-sidebar flex items-center overflow-x-auto">
                  <div className="md:hidden pl-1">{mobileSidebarDrawer}</div>
                  {queryTabs.map((tab) => {
                    const isActive = activeTabId === tab.id;
                    return (
                      <div
                        key={tab.id}
                        className={`h-full flex items-center border-r border-border shrink-0 transition-colors ${
                          isActive
                            ? "bg-background text-foreground border-t-2 border-t-primary"
                            : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveTabId(tab.id)}
                          className="h-full pl-3.5 pr-2 text-xs font-medium"
                        >
                          {tab.title}
                        </button>
                        {queryTabs.length > 1 && (
                          <button
                            type="button"
                            aria-label={`Close ${tab.title}`}
                            onClick={() => handleCloseQueryTab(tab.id)}
                            className="mr-1.5 rounded p-0.5 hover:bg-muted text-muted-foreground hover:text-foreground"
                          >
                            <X className="size-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {tableTabs.map((tab) => {
                    const isActive = activeTabId === tab.id;
                    return (
                      <div
                        key={tab.id}
                        className={`h-full flex items-center border-r border-border shrink-0 transition-colors ${
                          isActive
                            ? "bg-background text-foreground border-t-2 border-t-primary"
                            : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveTabId(tab.id)}
                          className="h-full pl-3 pr-1.5 text-xs font-mono"
                        >
                          {tab.title}
                        </button>
                        <button
                          type="button"
                          aria-label={`Close ${tab.title}`}
                          onClick={() => handleCloseTableTab(tab.id)}
                          className="mr-1.5 rounded p-0.5 hover:bg-muted text-muted-foreground hover:text-foreground"
                        >
                          <X className="size-3" />
                        </button>
                      </div>
                    );
                  })}
                  {schemaTabs.map((tab) => {
                    const isActive = activeTabId === tab.id;
                    return (
                      <div
                        key={tab.id}
                        className={`h-full flex items-center border-r border-border shrink-0 transition-colors ${
                          isActive
                            ? "bg-background text-foreground border-t-2 border-t-primary"
                            : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveTabId(tab.id)}
                          className="h-full pl-3 pr-1.5 text-xs font-mono"
                        >
                          {tab.title}
                        </button>
                        <button
                          type="button"
                          aria-label={`Close ${tab.title}`}
                          onClick={() => handleCloseSchemaTab(tab.id)}
                          className="mr-1.5 rounded p-0.5 hover:bg-muted text-muted-foreground hover:text-foreground"
                        >
                          <X className="size-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="flex-1 min-h-0">
                  {activeSchemaTab ? (
                    <TableStructureView
                      title={activeSchemaTab.title}
                      isCollection={activeSchemaTab.isCollection}
                      columns={activeSchemaTab.columns}
                      isLoading={activeSchemaTab.isLoading}
                      errorMessage={activeSchemaTab.error}
                      onRefresh={() => void fetchSchemaTab(activeSchemaTab)}
                      onOpenData={() =>
                        handleOpenTableTab({
                          schema: activeSchemaTab.schema,
                          name: activeSchemaTab.name,
                          kind: activeSchemaTab.isCollection ? "collection" : "table",
                        })
                      }
                    />
                  ) : activeTableTab ? (
                    <TableDataView
                      session={activeSession}
                      title={activeTableTab.title}
                      page={activeTableTab.page}
                      isLoading={activeTableTab.isLoading}
                      result={activeTableTab.result}
                      errorMessage={activeTableTab.error}
                      onFetchPage={(nextPage) => void fetchTableTabPage(activeTableTab, nextPage)}
                      onViewSchema={() =>
                        handleOpenSchemaTab({
                          schema: activeTableTab.schema,
                          name: activeTableTab.name,
                          kind: activeTableTab.isCollection ? "collection" : "table",
                        })
                      }
                      onInlineSave={async (column, newValue, pkColumn, pkValue) => {
                        await commands.updateCell({
                          connectionId: activeSession.connectionId,
                          schema: activeTableTab.schema,
                          table: activeTableTab.name,
                          column,
                          newValue,
                          pkColumn,
                          pkValue,
                        });
                        void fetchTableTabPage(activeTableTab, activeTableTab.page);
                      }}
                    />
                  ) : (
                    <QueryWorkbench
                      session={activeSession}
                      engine={activeProfile.engine}
                      dark={dark}
                      queryText={activeQueryTab.queryText}
                      collectionName={activeQueryTab.collectionName}
                      mongoOperation={activeQueryTab.mongoOperation}
                      selectedTable={selectedTable}
                      page={activeQueryTab.page}
                      isRunning={runQueryMutation.isPending}
                      result={activeQueryTab.result}
                      errorMessage={activeQueryTab.error}
                      history={historyQuery.data ?? []}
                      historyLoading={historyQuery.isLoading}
                      savedQueries={savedQueriesQuery.data ?? []}
                      savedQueriesLoading={savedQueriesQuery.isLoading}
                      savedQueryId={activeQueryTab.savedQueryId}
                      tabTitle={activeQueryTab.title}
                      defaultTimeoutMs={defaultTimeoutMs}
                      onQueryTextChange={(val) =>
                        updateQueryTab(activeQueryTab.id, (tab) => ({ ...tab, queryText: val }))
                      }
                      onCollectionNameChange={(val) =>
                        updateQueryTab(activeQueryTab.id, (tab) => ({
                          ...tab,
                          collectionName: val,
                        }))
                      }
                      onMongoOperationChange={(val) =>
                        updateQueryTab(activeQueryTab.id, (tab) => ({
                          ...tab,
                          mongoOperation: val,
                        }))
                      }
                      onRun={(nextPage, timeoutMs) =>
                        void runQueryMutation.mutate({
                          tabId: activeQueryTab.id,
                          nextPage,
                          timeoutMs,
                        })
                      }
                      onMongoDocumentAction={(operation, actionQuery) =>
                        void runQueryMutation.mutate({
                          tabId: activeQueryTab.id,
                          nextPage: 0,
                          timeoutMs: 15_000,
                          queryText: actionQuery,
                          collection: activeQueryTab.collectionName,
                          mongoOperation: operation,
                          refreshQuery: activeQueryTab.queryText,
                        })
                      }
                      onCancel={() => {
                        const qid = activeQueryIdRef.current;
                        if (qid) void commands.cancelQuery(qid);
                      }}
                      onSaveQuery={async (name) => {
                        await saveQueryMutation.mutateAsync({
                          id: activeQueryTab.savedQueryId,
                          name,
                          engine: activeProfile.engine,
                          queryText: activeQueryTab.queryText,
                          collection: activeQueryTab.collectionName.trim() || null,
                        });
                      }}
                      onNewQuery={handleNewQueryTab}
                      onDeleteSavedQuery={async (id) => {
                        await deleteSavedQueryMutation.mutateAsync(id);
                      }}
                      onLoadSavedQuery={(item: SavedQuery) => {
                        updateQueryTab(activeQueryTab.id, (tab) => ({
                          ...tab,
                          queryText: item.queryText,
                          collectionName: item.collection ?? tab.collectionName,
                          savedQueryId: item.id,
                        }));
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
                        void runQueryMutation.mutate({
                          tabId: activeQueryTab.id,
                          nextPage: activeQueryTab.page,
                          timeoutMs: 15_000,
                        });
                      }}
                    />
                  )}
                </div>
              </div>
            ) : (
              <div className="h-full flex flex-col">
                <div className="md:hidden p-2">{mobileSidebarDrawer}</div>
                <div className="flex-1 flex items-center justify-center p-6">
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
                        <Button
                          size="default"
                          variant="outline"
                          onClick={() => setPaletteOpen(true)}
                        >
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
              </div>
            )}
          </ResizablePanel>
        </ResizablePanelGroup>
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

      <DestructiveConfirmDialog
        open={Boolean(pendingDestructive)}
        statementPreview={
          (pendingDestructive?.mongoOperation ?? activeQueryTab.mongoOperation) !== null &&
          activeProfile?.engine === "mongoDb"
            ? `${pendingDestructive?.mongoOperation ?? activeQueryTab.mongoOperation} on ${pendingDestructive?.collection ?? (activeQueryTab.collectionName || "<collection>")}: ${pendingDestructive?.queryText ?? activeQueryTab.queryText}`
            : (pendingDestructive?.queryText ?? activeQueryTab.queryText)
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
