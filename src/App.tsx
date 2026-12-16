import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { open as openFileDialog, save as saveFileDialog } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { Download, FilePlus2, FolderOpen, Menu, Plus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  type ConnectionInput,
  type ConnectionProfile,
  type ConnectionTestResult,
  type CreateColumnDef,
  commands,
  type DatabaseEngine,
  type QueryResult,
  type SavedQuery,
  type SaveQueryInput,
  type SchemaItem,
  type TableColumnInfo,
} from "@/bindings";
import { CommandPalette } from "@/components/CommandPalette";
import { AuditLogPanel } from "@/components/connections/AuditLogPanel";
import { ConnectionDiagnosticsDialog } from "@/components/connections/ConnectionDiagnosticsDialog";
import { ConnectionDialog } from "@/components/connections/ConnectionDialog";
import { ConnectionSidebar } from "@/components/connections/ConnectionSidebar";
import { SafetyPill } from "@/components/connections/SafetyPill";
import { TruncateObjectsDialog } from "@/components/explorer/TruncateObjectsDialog";
import { DestructiveConfirmDialog } from "@/components/query/DestructiveConfirmDialog";
import { MongoCollectionView, type MongoSubTab } from "@/components/query/MongoCollectionView";
import { QueryWorkbench } from "@/components/query/QueryWorkbench";
import { TableDataView } from "@/components/query/TableDataView";
import { TableStructureView } from "@/components/query/TableStructureView";
import { SettingsPanel } from "@/components/settings/SettingsPanel";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatError, toUiError, type UiError } from "@/lib/errors";
import { SIDEBAR_MIN_WIDTH, useSessionUiStore } from "@/stores/sessionStore";

interface TableTab {
  id: string;
  title: string;
  schema: string;
  name: string;
  isCollection: boolean;
  page: number;
  isLoading: boolean;
  result: QueryResult | null;
  fetchedAt: number | null;
  error: UiError | null;
}

interface SchemaTab {
  id: string;
  title: string;
  schema: string;
  name: string;
  isCollection: boolean;
  isLoading: boolean;
  columns: TableColumnInfo[];
  error: UiError | null;
}

interface QueryTab {
  id: string;
  title: string;
  queryText: string;
  collectionName: string;
  mongoOperation: string;
  page: number;
  result: QueryResult | null;
  error: UiError | null;
  savedQueryId: string | null;
}

function defaultQueryForEngine(engine?: DatabaseEngine): string {
  switch (engine) {
    case "mongoDb":
      return "{}";
    case "sqlite":
      return "SELECT name, type\nFROM sqlite_master\nWHERE type IN ('table', 'view')\nORDER BY name;";
    case "mysql":
      return "SELECT table_name, table_type\nFROM information_schema.tables\nWHERE table_schema = DATABASE()\nORDER BY table_name\nLIMIT 25;";
    default:
      return "SELECT table_schema, table_name\nFROM information_schema.tables\nWHERE table_schema = 'public'\nORDER BY table_name\nLIMIT 25;";
  }
}

function createQueryTab(index: number, engine?: DatabaseEngine): QueryTab {
  return {
    id: `query-${index}`,
    title: `Query ${index}`,
    queryText: defaultQueryForEngine(engine),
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
    timezone,
    dbColors,
    sidebarPercent,
    toggleDark,
    setDark,
    setTablePageSize,
    setQueryPageSize,
    setDefaultTimeoutMs,
    setTimezone,
    setDbColor,
    setSidebarPercent,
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
    error?: UiError | string;
  } | null>(null);
  const [diagnosticsConnection, setDiagnosticsConnection] = useState<ConnectionProfile | null>(
    null,
  );

  const [selectedSchemaItem, setSelectedSchemaItem] = useState<string | null>(null);
  const [selectedTable, setSelectedTable] = useState<{ schema: string; name: string } | null>(null);
  const [queryTabs, setQueryTabs] = useState<QueryTab[]>(() => [createQueryTab(1)]);
  const [pendingDestructive, setPendingDestructive] = useState<QueryExecution | null>(null);
  const [tableTabs, setTableTabs] = useState<TableTab[]>([]);
  const [schemaTabs, setSchemaTabs] = useState<SchemaTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>("query-1");
  const [createObjectOpen, setCreateObjectOpen] = useState(false);
  const [newObjectName, setNewObjectName] = useState("");
  const [newObjectColumns, setNewObjectColumns] = useState<CreateColumnDef[]>([
    { name: "id", dataType: "INTEGER", nullable: false, isPrimaryKey: true },
  ]);
  const [newObjectCapped, setNewObjectCapped] = useState(false);
  const [newObjectCappedSizeMb, setNewObjectCappedSizeMb] = useState("16");
  const [newObjectMaxDocs, setNewObjectMaxDocs] = useState("");
  const [createDbOpen, setCreateDbOpen] = useState(false);
  const [newDbName, setNewDbName] = useState("");
  const [newDbCollection, setNewDbCollection] = useState("");
  const [newDbCapped, setNewDbCapped] = useState(false);
  const [newDbCappedSizeMb, setNewDbCappedSizeMb] = useState("16");
  const [newDbMaxDocs, setNewDbMaxDocs] = useState("");
  const [dropDbOpen, setDropDbOpen] = useState(false);
  const [dropDbConfirmText, setDropDbConfirmText] = useState("");
  const [mongoViewRequest, setMongoViewRequest] = useState<{ tab: MongoSubTab; nonce: number }>({
    tab: "documents",
    nonce: 0,
  });
  const [renameObjectTarget, setRenameObjectTarget] = useState<SchemaItem | null>(null);
  const [renameObjectName, setRenameObjectName] = useState("");
  const [dropObjectTarget, setDropObjectTarget] = useState<SchemaItem | null>(null);
  const [dropConfirmText, setDropConfirmText] = useState("");
  const [truncateOpen, setTruncateOpen] = useState(false);
  const [truncateInitialKeys, setTruncateInitialKeys] = useState<string[]>([]);
  const [ddlError, setDdlError] = useState<string | null>(null);
  const [ddlPending, setDdlPending] = useState(false);
  const activeQueryIdRef = useRef<string | null>(null);
  const openingTableRef = useRef<Set<string>>(new Set());

  const updateQueryTab = (tabId: string, updater: (tab: QueryTab) => QueryTab) => {
    setQueryTabs((prev) => prev.map((tab) => (tab.id === tabId ? updater(tab) : tab)));
  };

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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

  // Query tabs are per-session: whenever the active connection (or its
  // engine becoming known) changes — including a session restored on
  // startup, which bypasses the connect mutation — reset to a fresh tab
  // whose default text matches the engine (NoSQL tabs start with "{}",
  // never the SQL stub). User-created tabs are untouched while the
  // session key is stable.
  const sessionKey = `${activeSession?.connectionId ?? ""}:${activeProfile?.engine ?? ""}`;
  const prevSessionKeyRef = useRef(sessionKey);
  useEffect(() => {
    if (prevSessionKeyRef.current === sessionKey) return;
    const wasDisconnected = prevSessionKeyRef.current === ":";
    prevSessionKeyRef.current = sessionKey;
    if (wasDisconnected && !activeSession) return;
    const initialTab = createQueryTab(1, activeProfile?.engine);
    setQueryTabs([initialTab]);
    setActiveTabId(initialTab.id);
  }, [activeProfile?.engine, activeSession, sessionKey]);

  const schemaQuery = useQuery({
    queryKey: ["schema", activeSession?.connectionId, activeSession?.database],
    queryFn: () => {
      if (!activeSession) return Promise.resolve([]);
      return commands.listSchemaItems(activeSession.connectionId);
    },
    enabled: Boolean(activeSession),
  });

  const [auditPage, setAuditPage] = useState(0);

  const auditLogQuery = useQuery({
    queryKey: ["audit-log", auditPage, tablePageSize],
    queryFn: () => commands.listAuditLog(tablePageSize, auditPage * tablePageSize),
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
    onError: (err, id) => setTestFeedback({ id, error: toUiError(err) }),
  });

  const connectMutation = useMutation({
    mutationFn: ({ id, database }: { id: string; database?: string }) =>
      commands.connectSession(id, database ?? null),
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

  const sampleDatabaseMutation = useMutation({
    mutationFn: () => commands.createSampleDatabase(),
    onSuccess: async (profile) => {
      await queryClient.invalidateQueries({ queryKey: ["connections"] });
      await connectMutation.mutateAsync({ id: profile.id }).catch(() => undefined);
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
        ["insertOne", "replaceOne", "updateOne", "deleteOne"].includes(vars.mongoOperation ?? "")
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
          updateQueryTab(targetId, (tab) => ({ ...tab, error: toUiError(err) }));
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
        updateQueryTab(targetId, (tab) => ({ ...tab, error: toUiError(err) }));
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
            ? {
                ...t,
                page: nextPage,
                isLoading: false,
                result: res,
                fetchedAt: Date.now(),
                error: null,
              }
            : t,
        ),
      );
    } catch (err) {
      setTableTabs((prev) =>
        prev.map((t) => (t.id === tab.id ? { ...t, isLoading: false, error: toUiError(err) } : t)),
      );
    }
  };

  const handleOpenTableTab = (item: SchemaItem, initialSubTab: MongoSubTab = "documents") => {
    const fullName =
      item.kind === "collection" || item.schema === "main"
        ? item.name
        : `${item.schema}.${item.name}`;
    const isCollection = item.kind === "collection";
    const tabId = `table:${item.schema}.${item.name}`;
    setSelectedSchemaItem(fullName);
    setMobileSidebarOpen(false);
    if (isCollection) {
      setMongoViewRequest((prev) => ({ tab: initialSubTab, nonce: prev.nonce + 1 }));
    }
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
      // Collections fetch through MongoCollectionView itself; no App-level find needed.
      isLoading: !isCollection,
      result: null,
      fetchedAt: null,
      error: null,
    };
    setTableTabs((prev) => (prev.some((t) => t.id === tabId) ? prev : [...prev, newTab]));
    if (!isCollection) {
      void fetchTableTabPage(newTab, 0);
    }
  };

  const handleNewQueryTab = () => {
    const index = nextQueryIndex(queryTabs, savedQueriesQuery.data ?? []);
    const next = createQueryTab(index, activeProfile?.engine);
    setQueryTabs((prev) => [...prev, next]);
    setActiveTabId(next.id);
  };

  const handleImportQueryFile = async () => {
    if (!activeProfile) return;
    const isMongo = activeProfile.engine === "mongoDb";
    const extension = isMongo ? "json" : "sql";
    const path = await openFileDialog({
      multiple: false,
      directory: false,
      filters: [{ name: isMongo ? "MongoDB query" : "SQL query", extensions: [extension] }],
    });
    if (typeof path !== "string") return;
    const content = await readTextFile(path);
    updateQueryTab(activeQueryTab.id, (tab) => ({ ...tab, queryText: content }));
    setActiveTabId(activeQueryTab.id);
  };

  const handleExportQueryFile = async () => {
    if (!activeProfile) return;
    const isMongo = activeProfile.engine === "mongoDb";
    const extension = isMongo ? "json" : "sql";
    let path = await saveFileDialog({
      defaultPath: `${activeQueryTab.title}.${extension}`,
      filters: [{ name: isMongo ? "MongoDB query" : "SQL query", extensions: [extension] }],
    });
    if (!path) return;
    if (!path.toLowerCase().endsWith(`.${extension}`)) {
      path += `.${extension}`;
    }
    await writeTextFile(path, activeQueryTab.queryText);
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

  const handleMongoTableAction = async (tab: TableTab, operation: string, actionQuery: string) => {
    if (!activeSession) return;
    try {
      await commands.executeQuery({
        queryId: crypto.randomUUID(),
        connectionId: activeSession.connectionId,
        query: actionQuery,
        collection: tab.name,
        mongoOperation: operation,
        page: 0,
        pageSize: tablePageSize,
        timeoutMs: 15_000,
        destructiveConfirmed: operation === "deleteOne",
      });
      await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
      void fetchTableTabPage(tab, tab.page);
    } catch (err) {
      setTableTabs((prev) =>
        prev.map((t) => (t.id === tab.id ? { ...t, error: toUiError(err) } : t)),
      );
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
        prev.map((t) => (t.id === tab.id ? { ...t, isLoading: false, error: toUiError(err) } : t)),
      );
    }
  };

  const handleOpenSchemaTab = (item: SchemaItem) => {
    if (item.kind === "collection") {
      // NoSQL collections use the Compass-style Schema analysis tab, not the relational structure view.
      handleOpenTableTab(item, "schema");
      return;
    }
    const fullName = item.schema === "main" ? item.name : `${item.schema}.${item.name}`;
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
      isCollection: false,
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
      dbColors={dbColors}
      testFeedback={testFeedback}
      testingId={testMutation.isPending ? (testMutation.variables ?? null) : null}
      isConnecting={connectMutation.isPending}
      onSetDbColor={setDbColor}
      onDismissTestFeedback={() => setTestFeedback(null)}
      onNewConnection={openCreateDialog}
      onConnect={(id, database) => void connectMutation.mutateAsync({ id, database })}
      onDisconnect={() => void disconnectMutation.mutateAsync()}
      onTest={(id) => void testMutation.mutateAsync(id)}
      onDiagnose={(conn) => setDiagnosticsConnection(conn)}
      onEdit={openEditDialog}
      onDelete={(id) => void deleteMutation.mutateAsync(id)}
      onRefreshSchema={() => void schemaQuery.refetch()}
      onSelectSchemaItem={(item) => {
        const fullName =
          item.kind === "collection" || item.schema === "main"
            ? item.name
            : `${item.schema}.${item.name}`;
        setSelectedSchemaItem(fullName);
        if (item.kind === "collection") {
          updateQueryTab(activeQueryTab.id, (tab) => ({
            ...tab,
            collectionName: item.name,
          }));
        } else {
          setSelectedTable({ schema: item.schema, name: item.name });
          updateQueryTab(activeQueryTab.id, (tab) => ({
            ...tab,
            queryText: `SELECT * FROM ${fullName};`,
          }));
        }
      }}
      onOpenSchemaItem={handleOpenTableTab}
      onViewSchemaItem={handleOpenSchemaTab}
      onCreateSchemaObject={() => {
        setDdlError(null);
        setNewObjectCapped(false);
        setNewObjectCappedSizeMb("16");
        setNewObjectMaxDocs("");
        setNewObjectName("");
        setNewObjectColumns([
          {
            name: "id",
            dataType:
              activeProfile?.engine === "postgres"
                ? "SERIAL"
                : activeProfile?.engine === "mysql"
                  ? "INT"
                  : "INTEGER",
            nullable: false,
            isPrimaryKey: true,
          },
        ]);
        setCreateObjectOpen(true);
      }}
      onRenameSchemaObject={(item) => {
        setDdlError(null);
        setRenameObjectTarget(item);
        setRenameObjectName(item.name);
      }}
      onDropSchemaObject={(item) => {
        setDdlError(null);
        setDropConfirmText("");
        setDropObjectTarget(item);
      }}
      onTruncateSchemaObject={(item) => {
        setTruncateInitialKeys([`${item.schema}.${item.name}`]);
        setTruncateOpen(true);
      }}
      onTruncateDatabase={() => {
        setTruncateInitialKeys([]);
        setTruncateOpen(true);
      }}
      onCreateDatabase={() => {
        setDdlError(null);
        setNewDbName("");
        setNewDbCollection("");
        setNewDbCapped(false);
        setNewDbCappedSizeMb("16");
        setNewDbMaxDocs("");
        setCreateDbOpen(true);
      }}
      onDropDatabase={() => {
        setDdlError(null);
        setDropDbConfirmText("");
        setDropDbOpen(true);
      }}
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

  keyHandlerRef.current = (e: KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    if (mod && !e.shiftKey && !e.altKey && key === "k") {
      e.preventDefault();
      setPaletteOpen((prev) => !prev);
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && key === "n") {
      e.preventDefault();
      openCreateDialog();
      return;
    }
    if (mod && e.shiftKey && !e.altKey && key === "l") {
      e.preventDefault();
      setShowAuditLog(!showAuditLog);
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && e.key === ",") {
      e.preventDefault();
      setShowSettings(!showSettings);
      return;
    }
    if (mod && e.shiftKey && !e.altKey && key === "t") {
      e.preventDefault();
      toggleDark();
      return;
    }
    if (e.key === "Escape" && !paletteOpen && !dialogOpen && !pendingDestructive) {
      if (showSettings) {
        setShowSettings(false);
        return;
      }
      if (showAuditLog) {
        setShowAuditLog(false);
        return;
      }
    }

    if (!activeSession || !activeProfile || showSettings || showAuditLog) {
      if (e.key === "F5" || (mod && !e.shiftKey && !e.altKey && key === "r")) {
        if (showAuditLog) {
          e.preventDefault();
          void auditLogQuery.refetch();
        }
      } else if (e.altKey && !mod && showAuditLog) {
        if (e.key === "ArrowLeft" && auditPage > 0) {
          e.preventDefault();
          setAuditPage(auditPage - 1);
        } else if (
          e.key === "ArrowRight" &&
          auditPage + 1 < Math.max(1, Math.ceil((auditLogQuery.data?.total ?? 0) / tablePageSize))
        ) {
          e.preventDefault();
          setAuditPage(auditPage + 1);
        }
      }
      return;
    }

    if (mod && !e.shiftKey && !e.altKey && key === "t") {
      e.preventDefault();
      handleNewQueryTab();
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && key === "w") {
      e.preventDefault();
      if (activeSchemaTab) handleCloseSchemaTab(activeSchemaTab.id);
      else if (activeTableTab) handleCloseTableTab(activeTableTab.id);
      else if (queryTabs.length > 1) handleCloseQueryTab(activeQueryTab.id);
      return;
    }
    if (mod && e.key === "Tab") {
      e.preventDefault();
      const allIds = [
        ...queryTabs.map((t) => t.id),
        ...tableTabs.map((t) => t.id),
        ...schemaTabs.map((t) => t.id),
      ];
      if (allIds.length <= 1) return;
      const idx = allIds.indexOf(activeTabId);
      const nextIdx = e.shiftKey
        ? (idx - 1 + allIds.length) % allIds.length
        : (idx + 1) % allIds.length;
      const nextId = allIds[nextIdx];
      if (nextId) setActiveTabId(nextId);
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && key === "o") {
      e.preventDefault();
      void handleImportQueryFile();
      return;
    }
    if (mod && e.shiftKey && !e.altKey && key === "e") {
      e.preventDefault();
      void handleExportQueryFile();
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && key === "s" && !activeTableTab && !activeSchemaTab) {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent("shunyadb:save-query"));
      return;
    }
    if (
      mod &&
      e.key === "Enter" &&
      !activeTableTab &&
      !activeSchemaTab &&
      !runQueryMutation.isPending
    ) {
      e.preventDefault();
      void runQueryMutation.mutate({
        tabId: activeQueryTab.id,
        nextPage: 0,
        timeoutMs: defaultTimeoutMs,
      });
      return;
    }
    if (e.key === "F5" || (mod && !e.shiftKey && !e.altKey && key === "r")) {
      e.preventDefault();
      if (activeSchemaTab) void fetchSchemaTab(activeSchemaTab);
      else if (activeTableTab) void fetchTableTabPage(activeTableTab, activeTableTab.page);
      else void schemaQuery.refetch();
      return;
    }
    if (e.altKey && !mod) {
      if (e.key === "ArrowLeft") {
        if (activeTableTab && !activeTableTab.isLoading && activeTableTab.page > 0) {
          e.preventDefault();
          void fetchTableTabPage(activeTableTab, activeTableTab.page - 1);
        } else if (!activeTableTab && !activeSchemaTab && activeQueryTab.page > 0) {
          e.preventDefault();
          void runQueryMutation.mutate({
            tabId: activeQueryTab.id,
            nextPage: activeQueryTab.page - 1,
            timeoutMs: defaultTimeoutMs,
          });
        }
      } else if (e.key === "ArrowRight") {
        if (activeTableTab && !activeTableTab.isLoading && activeTableTab.result?.data.hasMore) {
          e.preventDefault();
          void fetchTableTabPage(activeTableTab, activeTableTab.page + 1);
        } else if (!activeTableTab && !activeSchemaTab && activeQueryTab.result?.data.hasMore) {
          e.preventDefault();
          void runQueryMutation.mutate({
            tabId: activeQueryTab.id,
            nextPage: activeQueryTab.page + 1,
            timeoutMs: defaultTimeoutMs,
          });
        }
      }
    }
  };

  const activeTableStructureQuery = useQuery({
    queryKey: [
      "table-structure",
      activeSession?.connectionId,
      activeTableTab?.schema,
      activeTableTab?.name,
    ],
    queryFn: () => {
      if (!activeSession || !activeTableTab) return Promise.resolve([]);
      return commands.getTableStructure(
        activeSession.connectionId,
        activeTableTab.schema,
        activeTableTab.name,
      );
    },
    enabled: Boolean(activeSession && activeTableTab && !activeTableTab.isCollection),
  });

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

  // AWS account-color line (ADR 0006): a constant thin strip across the very
  // top of the window, using the exact same state colors as the corner
  // segment (SafetyPill). Unlocked prod adds a glow.
  const topBarClass = !activeSession
    ? "bg-border/60"
    : activeSession.isReadOnly
      ? "bg-emerald-700"
      : activeSession.environment === "prod"
        ? "bg-destructive shadow-[0_2px_16px] shadow-destructive/50"
        : activeSession.environment === "staging"
          ? "bg-amber-500"
          : "bg-border/60";

  return (
    <main className="h-screen w-screen overflow-hidden bg-background text-foreground flex flex-col">
      <div
        aria-hidden="true"
        className={`h-[3px] w-full shrink-0 transition-[background-color,box-shadow] duration-300 ${topBarClass}`}
      />
      {/* Main Resizable Split Workbench */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <ResizablePanelGroup
          orientation="horizontal"
          className="flex-1 min-h-0"
          defaultLayout={{ sidebar: sidebarPercent, main: 100 - sidebarPercent }}
          onLayoutChanged={(layout) => {
            if (typeof layout.sidebar === "number" && layout.sidebar > 0) {
              setSidebarPercent(layout.sidebar);
            }
          }}
        >
          <ResizablePanel
            id="sidebar"
            minSize={`${SIDEBAR_MIN_WIDTH}px`}
            maxSize="30%"
            className="hidden md:flex flex-col min-h-0 bg-sidebar"
          >
            {sidebarNode}
          </ResizablePanel>

          <ResizableHandle withHandle className="hidden md:flex" />

          <ResizablePanel id="main" minSize="40%" className="flex flex-col min-h-0">
            {showSettings ? (
              <SettingsPanel
                dark={dark}
                tablePageSize={tablePageSize}
                queryPageSize={queryPageSize}
                defaultTimeoutMs={defaultTimeoutMs}
                timezone={timezone}
                onSetDark={setDark}
                onSetTablePageSize={setTablePageSize}
                onSetQueryPageSize={setQueryPageSize}
                onSetDefaultTimeoutMs={setDefaultTimeoutMs}
                onSetTimezone={setTimezone}
                onOpenAuditLog={() => setShowAuditLog(true)}
                onOpenCommands={() => setPaletteOpen(true)}
                onClose={() => setShowSettings(false)}
              />
            ) : showAuditLog ? (
              <AuditLogPanel
                entries={auditLogQuery.data?.entries ?? []}
                total={auditLogQuery.data?.total ?? 0}
                page={auditPage}
                pageSize={tablePageSize}
                timezone={timezone}
                lastFetchedAt={auditLogQuery.dataUpdatedAt || null}
                isLoading={auditLogQuery.isLoading}
                onPageChange={setAuditPage}
                onRefresh={() => void auditLogQuery.refetch()}
                onClose={() => setShowAuditLog(false)}
              />
            ) : activeSession && activeProfile ? (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {/* VS Code-style Tab Bar */}
                <div className="h-11 shrink-0 border-b border-border bg-sidebar flex items-center justify-between">
                  <div className="flex-1 min-w-0 h-full flex items-center overflow-x-auto">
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

                  <div className="shrink-0 h-full flex items-center gap-1 border-l border-border pl-2">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          aria-label="New query"
                          onClick={handleNewQueryTab}
                        >
                          <FilePlus2 className="size-3.5" />
                          New Query
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Open a new query tab</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          aria-label="Import query"
                          onClick={() => void handleImportQueryFile()}
                        >
                          <FolderOpen className="size-3.5" />
                          Import
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Import query from file</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          aria-label="Export query"
                          onClick={() => void handleExportQueryFile()}
                        >
                          <Download className="size-3.5" />
                          Export
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Export query to file</TooltipContent>
                    </Tooltip>
                    <span aria-hidden="true" className="mx-1.5 h-6 w-px bg-border/70" />
                    <SafetyPill
                      session={activeSession}
                      isMutating={unlockMutation.isPending || lockMutation.isPending}
                      onUnlockWrites={async (id) => {
                        await unlockMutation.mutateAsync(id);
                      }}
                      onLockWrites={async (id) => {
                        await lockMutation.mutateAsync(id);
                      }}
                    />
                  </div>
                </div>

                <div className="flex-1 min-h-0">
                  {activeSchemaTab ? (
                    <TableStructureView
                      title={activeSchemaTab.title}
                      isCollection={activeSchemaTab.isCollection}
                      isReadOnly={activeSession.isReadOnly}
                      columns={activeSchemaTab.columns}
                      isLoading={activeSchemaTab.isLoading}
                      errorMessage={activeSchemaTab.error}
                      onDiagnose={() => {
                        if (activeProfile) setDiagnosticsConnection(activeProfile);
                      }}
                      onEditConnection={() => {
                        if (activeProfile) openEditDialog(activeProfile);
                      }}
                      onUnlockWrites={
                        activeSession.isReadOnly
                          ? () => void unlockMutation.mutateAsync(activeSession.connectionId)
                          : undefined
                      }
                      onRefresh={() => void fetchSchemaTab(activeSchemaTab)}
                      onOpenData={() =>
                        handleOpenTableTab({
                          schema: activeSchemaTab.schema,
                          name: activeSchemaTab.name,
                          kind: activeSchemaTab.isCollection ? "collection" : "table",
                        })
                      }
                      onAddColumn={async (column) => {
                        await commands.alterTableColumn({
                          connectionId: activeSession.connectionId,
                          schema: activeSchemaTab.schema,
                          table: activeSchemaTab.name,
                          operation: { action: "add", column },
                        });
                        await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
                        await queryClient.invalidateQueries({ queryKey: ["table-structure"] });
                        void fetchSchemaTab(activeSchemaTab);
                      }}
                      onRenameColumn={async (oldName, newName) => {
                        await commands.alterTableColumn({
                          connectionId: activeSession.connectionId,
                          schema: activeSchemaTab.schema,
                          table: activeSchemaTab.name,
                          operation: { action: "rename", old_name: oldName, new_name: newName },
                        });
                        await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
                        await queryClient.invalidateQueries({ queryKey: ["table-structure"] });
                        void fetchSchemaTab(activeSchemaTab);
                      }}
                      onDropColumn={async (name) => {
                        await commands.alterTableColumn({
                          connectionId: activeSession.connectionId,
                          schema: activeSchemaTab.schema,
                          table: activeSchemaTab.name,
                          operation: { action: "drop", name, destructive_confirmed: true },
                        });
                        await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
                        await queryClient.invalidateQueries({ queryKey: ["table-structure"] });
                        void fetchSchemaTab(activeSchemaTab);
                      }}
                    />
                  ) : activeTableTab ? (
                    activeTableTab.isCollection ? (
                      <MongoCollectionView
                        key={`${activeTableTab.id}:${mongoViewRequest.nonce}`}
                        session={activeSession}
                        collectionName={activeTableTab.name}
                        dark={dark}
                        variant="data"
                        initialSubTab={mongoViewRequest.tab}
                        onDiagnose={() => {
                          if (activeProfile) setDiagnosticsConnection(activeProfile);
                        }}
                        onEditConnection={() => {
                          if (activeProfile) openEditDialog(activeProfile);
                        }}
                        onUnlockWrites={
                          activeSession.isReadOnly
                            ? () => void unlockMutation.mutateAsync(activeSession.connectionId)
                            : undefined
                        }
                      />
                    ) : (
                      <TableDataView
                        session={activeSession}
                        title={activeTableTab.title}
                        page={activeTableTab.page}
                        isLoading={activeTableTab.isLoading}
                        result={activeTableTab.result}
                        structure={activeTableStructureQuery.data}
                        lastFetchedAt={activeTableTab.fetchedAt}
                        errorMessage={activeTableTab.error}
                        onDiagnose={() => {
                          if (activeProfile) setDiagnosticsConnection(activeProfile);
                        }}
                        onEditConnection={() => {
                          if (activeProfile) openEditDialog(activeProfile);
                        }}
                        onUnlockWrites={
                          activeSession.isReadOnly
                            ? () => void unlockMutation.mutateAsync(activeSession.connectionId)
                            : undefined
                        }
                        onFetchPage={(nextPage) => void fetchTableTabPage(activeTableTab, nextPage)}
                        onViewSchema={() =>
                          handleOpenSchemaTab({
                            schema: activeTableTab.schema,
                            name: activeTableTab.name,
                            kind: activeTableTab.isCollection ? "collection" : "table",
                          })
                        }
                        onMongoDocumentAction={(operation, actionQuery) =>
                          void handleMongoTableAction(activeTableTab, operation, actionQuery)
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
                    )
                  ) : (
                    <QueryWorkbench
                      session={activeSession}
                      engine={activeProfile.engine}
                      dark={dark}
                      queryText={activeQueryTab.queryText}
                      collectionName={activeQueryTab.collectionName}
                      collections={(schemaQuery.data ?? [])
                        .filter((item) => item.kind === "collection")
                        .map((item) => item.name)}
                      mongoOperation={activeQueryTab.mongoOperation}
                      selectedTable={selectedTable}
                      page={activeQueryTab.page}
                      isRunning={runQueryMutation.isPending}
                      result={activeQueryTab.result}
                      errorMessage={activeQueryTab.error}
                      onDiagnose={() => {
                        if (activeProfile) setDiagnosticsConnection(activeProfile);
                      }}
                      onEditConnection={() => {
                        if (activeProfile) openEditDialog(activeProfile);
                      }}
                      onUnlockWrites={
                        activeSession.isReadOnly
                          ? () => void unlockMutation.mutateAsync(activeSession.connectionId)
                          : undefined
                      }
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
                          destructiveConfirmed: operation === "deleteOne",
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
                        Connect to a saved profile or create a new SQLite, PostgreSQL, MySQL, or
                        MongoDB connection. Or load the bundled sample SQLite database to explore
                        right away.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4 text-sm text-muted-foreground">
                      <div className="flex flex-wrap gap-3">
                        <Button size="default" onClick={openCreateDialog}>
                          New Connection
                        </Button>
                        <Button
                          size="default"
                          variant="outline"
                          disabled={sampleDatabaseMutation.isPending}
                          onClick={() => sampleDatabaseMutation.mutate()}
                        >
                          {sampleDatabaseMutation.isPending
                            ? "Loading sample…"
                            : "Load sample database"}
                        </Button>
                        <Button
                          size="default"
                          variant="outline"
                          onClick={() => setPaletteOpen(true)}
                        >
                          Command Palette (Ctrl+K)
                        </Button>
                      </div>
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

      <ConnectionDiagnosticsDialog
        connection={diagnosticsConnection}
        open={Boolean(diagnosticsConnection)}
        onOpenChange={(open) => {
          if (!open) setDiagnosticsConnection(null);
        }}
        onEditConnection={(conn) => openEditDialog(conn)}
      />

      {activeSession && activeProfile && (
        <TruncateObjectsDialog
          open={truncateOpen}
          connectionId={activeSession.connectionId}
          databaseName={activeSession.database}
          engine={activeProfile.engine}
          items={schemaQuery.data ?? []}
          initialSelectedKeys={truncateInitialKeys}
          onOpenChange={setTruncateOpen}
          onTruncated={() => {
            void queryClient.invalidateQueries({ queryKey: ["audit-log"] });
            void schemaQuery.refetch();
            for (const tab of tableTabs) {
              void fetchTableTabPage(tab, 0);
            }
          }}
        />
      )}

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

      <Dialog open={createObjectOpen} onOpenChange={setCreateObjectOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              New {activeProfile?.engine === "mongoDb" ? "collection" : "table"}
            </DialogTitle>
            <DialogDescription>
              Create a new {activeProfile?.engine === "mongoDb" ? "collection" : "table"} in{" "}
              {activeSession?.database || activeSession?.connectionName}.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!activeSession || !newObjectName.trim()) return;
              setDdlPending(true);
              setDdlError(null);
              try {
                await commands.createSchemaObject({
                  connectionId: activeSession.connectionId,
                  schema:
                    activeProfile?.engine === "sqlite"
                      ? "main"
                      : activeProfile?.engine === "mysql"
                        ? (activeSession?.database ?? "")
                        : "public",
                  name: newObjectName.trim(),
                  columns: activeProfile?.engine === "mongoDb" ? [] : newObjectColumns,
                  capped: activeProfile?.engine === "mongoDb" ? newObjectCapped : null,
                  cappedSizeBytes:
                    activeProfile?.engine === "mongoDb" && newObjectCapped
                      ? (Number(newObjectCappedSizeMb) || 16) * 1024 * 1024
                      : null,
                  maxDocuments:
                    activeProfile?.engine === "mongoDb" &&
                    newObjectCapped &&
                    newObjectMaxDocs.trim()
                      ? Number(newObjectMaxDocs) || null
                      : null,
                });
                setCreateObjectOpen(false);
                await queryClient.invalidateQueries({ queryKey: ["schema"] });
                await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
              } catch (err) {
                setDdlError(formatError(err));
              } finally {
                setDdlPending(false);
              }
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="new-object-name">
                Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="new-object-name"
                required
                value={newObjectName}
                onChange={(e) => setNewObjectName(e.target.value)}
                placeholder={
                  activeProfile?.engine === "mongoDb" ? "e.g. users" : "e.g. user_events"
                }
                className="font-mono"
              />
            </div>

            {activeProfile?.engine === "mongoDb" && (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="new-object-capped"
                    checked={newObjectCapped}
                    onCheckedChange={(v) => setNewObjectCapped(v === true)}
                  />
                  <Label htmlFor="new-object-capped">Capped collection</Label>
                </div>
                {newObjectCapped && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="new-object-capped-size">Max size (MB)</Label>
                      <Input
                        id="new-object-capped-size"
                        type="number"
                        min="0.1"
                        step="any"
                        value={newObjectCappedSizeMb}
                        onChange={(e) => setNewObjectCappedSizeMb(e.target.value)}
                        className="font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="new-object-max-docs">Max documents (optional)</Label>
                      <Input
                        id="new-object-max-docs"
                        type="number"
                        min="1"
                        value={newObjectMaxDocs}
                        onChange={(e) => setNewObjectMaxDocs(e.target.value)}
                        placeholder="unbounded"
                        className="font-mono text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeProfile?.engine !== "mongoDb" && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Columns</Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    onClick={() =>
                      setNewObjectColumns((prev) => [
                        ...prev,
                        { name: "", dataType: "TEXT", nullable: true, isPrimaryKey: false },
                      ])
                    }
                  >
                    <Plus className="size-3.5" />
                    Add column
                  </Button>
                </div>
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {newObjectColumns.map((col, idx) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: ordered draft column rows
                    <div key={idx} className="flex items-center gap-2">
                      <Input
                        placeholder="Column name"
                        value={col.name}
                        onChange={(e) =>
                          setNewObjectColumns((prev) =>
                            prev.map((c, i) => (i === idx ? { ...c, name: e.target.value } : c)),
                          )
                        }
                        className="h-8 font-mono text-xs"
                      />
                      <Input
                        placeholder="Type (TEXT, INTEGER)"
                        value={col.dataType}
                        onChange={(e) =>
                          setNewObjectColumns((prev) =>
                            prev.map((c, i) =>
                              i === idx ? { ...c, dataType: e.target.value } : c,
                            ),
                          )
                        }
                        className="h-8 w-32 font-mono text-xs"
                      />
                      <div className="flex shrink-0 items-center gap-1">
                        <Checkbox
                          id={`new-col-pk-${idx}`}
                          checked={col.isPrimaryKey}
                          onCheckedChange={(v) =>
                            setNewObjectColumns((prev) =>
                              prev.map((c, i) =>
                                i === idx ? { ...c, isPrimaryKey: v === true } : c,
                              ),
                            )
                          }
                        />
                        <Label htmlFor={`new-col-pk-${idx}`} className="text-xs">
                          PK
                        </Label>
                      </div>
                      {newObjectColumns.length > 1 && (
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-8 shrink-0 text-destructive"
                          aria-label="Remove column"
                          onClick={() =>
                            setNewObjectColumns((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {ddlError && (
              <p role="alert" className="text-sm text-destructive">
                {ddlError}
              </p>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateObjectOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={ddlPending || !newObjectName.trim()}>
                Create
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={createDbOpen} onOpenChange={setCreateDbOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Create Database</DialogTitle>
            <DialogDescription>
              Creates a database with its first collection, then switches to it.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!activeSession || !newDbName.trim() || !newDbCollection.trim()) return;
              setDdlPending(true);
              setDdlError(null);
              try {
                await commands.createDatabase(
                  activeSession.connectionId,
                  newDbName.trim(),
                  newDbCollection.trim(),
                  newDbCapped,
                  newDbCapped ? (Number(newDbCappedSizeMb) || 16) * 1024 * 1024 : null,
                  newDbMaxDocs.trim() ? Number(newDbMaxDocs) || null : null,
                );
                setCreateDbOpen(false);
                await queryClient.invalidateQueries({
                  queryKey: ["server-databases", activeSession.connectionId],
                });
                await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
                await connectMutation.mutateAsync({
                  id: activeSession.connectionId,
                  database: newDbName.trim(),
                });
              } catch (err) {
                setDdlError(formatError(err));
              } finally {
                setDdlPending(false);
              }
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="new-db-name">
                Database Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="new-db-name"
                required
                value={newDbName}
                onChange={(e) => setNewDbName(e.target.value)}
                placeholder="e.g. analytics"
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-db-collection">
                Collection Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="new-db-collection"
                required
                value={newDbCollection}
                onChange={(e) => setNewDbCollection(e.target.value)}
                placeholder="e.g. events"
                className="font-mono"
              />
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="new-db-capped"
                checked={newDbCapped}
                onCheckedChange={(v) => setNewDbCapped(v === true)}
              />
              <Label htmlFor="new-db-capped">Capped collection</Label>
            </div>
            {newDbCapped && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="new-db-capped-size">Max size (MB)</Label>
                  <Input
                    id="new-db-capped-size"
                    type="number"
                    min="0.1"
                    step="any"
                    value={newDbCappedSizeMb}
                    onChange={(e) => setNewDbCappedSizeMb(e.target.value)}
                    className="font-mono text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="new-db-max-docs">Max documents (optional)</Label>
                  <Input
                    id="new-db-max-docs"
                    type="number"
                    min="1"
                    value={newDbMaxDocs}
                    onChange={(e) => setNewDbMaxDocs(e.target.value)}
                    placeholder="unbounded"
                    className="font-mono text-xs"
                  />
                </div>
              </div>
            )}
            {ddlError && (
              <p role="alert" className="text-sm text-destructive">
                {ddlError}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateDbOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={ddlPending || !newDbName.trim() || !newDbCollection.trim()}
              >
                Create Database
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={dropDbOpen}
        onOpenChange={(open) => {
          if (!open) {
            setDropDbOpen(false);
            setDropDbConfirmText("");
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Drop database &ldquo;{activeSession?.database}&rdquo;?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This permanently drops the database and all of its collections and data. You will be
              disconnected afterwards.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="drop-db-confirm" className="text-xs">
              Type <span className="font-mono font-semibold">{activeSession?.database}</span> to
              confirm <span className="text-destructive">*</span>
            </Label>
            <Input
              id="drop-db-confirm"
              value={dropDbConfirmText}
              onChange={(e) => setDropDbConfirmText(e.target.value)}
              placeholder={activeSession?.database ?? ""}
              className="h-8 font-mono text-xs"
            />
          </div>
          {ddlError && (
            <p role="alert" className="text-sm text-destructive">
              {ddlError}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={ddlPending || dropDbConfirmText.trim() !== (activeSession?.database ?? "")}
              onClick={async (e) => {
                e.preventDefault();
                if (!activeSession) return;
                setDdlPending(true);
                setDdlError(null);
                try {
                  await commands.dropDatabase(
                    activeSession.connectionId,
                    activeSession.database,
                    true,
                  );
                  setDropDbOpen(false);
                  await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
                  await disconnectMutation.mutateAsync();
                } catch (err) {
                  setDdlError(formatError(err));
                } finally {
                  setDdlPending(false);
                }
              }}
            >
              Drop Database
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={Boolean(renameObjectTarget)}
        onOpenChange={(open) => !open && setRenameObjectTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Rename {renameObjectTarget?.kind === "collection" ? "collection" : "table"}
            </DialogTitle>
            <DialogDescription>Rename {renameObjectTarget?.name} to a new name.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!activeSession || !renameObjectTarget || !renameObjectName.trim()) return;
              setDdlPending(true);
              setDdlError(null);
              try {
                await commands.renameSchemaObject({
                  connectionId: activeSession.connectionId,
                  schema: renameObjectTarget.schema,
                  oldName: renameObjectTarget.name,
                  newName: renameObjectName.trim(),
                  kind: renameObjectTarget.kind,
                });
                const oldTabId = `table:${renameObjectTarget.schema}.${renameObjectTarget.name}`;
                const oldSchemaTabId = `schema:${renameObjectTarget.schema}.${renameObjectTarget.name}`;
                handleCloseTableTab(oldTabId);
                handleCloseSchemaTab(oldSchemaTabId);
                setRenameObjectTarget(null);
                await queryClient.invalidateQueries({ queryKey: ["schema"] });
                await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
              } catch (err) {
                setDdlError(formatError(err));
              } finally {
                setDdlPending(false);
              }
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="rename-object-name">
                New name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="rename-object-name"
                required
                value={renameObjectName}
                onChange={(e) => setRenameObjectName(e.target.value)}
                className="font-mono"
              />
            </div>
            {ddlError && (
              <p role="alert" className="text-sm text-destructive">
                {ddlError}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRenameObjectTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={ddlPending || !renameObjectName.trim()}>
                Rename
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(dropObjectTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setDropObjectTarget(null);
            setDropConfirmText("");
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {dropObjectTarget?.kind === "collection" ? "collection" : "table"} &ldquo;
              {dropObjectTarget?.name}&rdquo;?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This permanently drops {dropObjectTarget?.name} and all of its data.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="drop-object-confirm" className="text-xs">
              Type <span className="font-mono font-semibold">{dropObjectTarget?.name}</span> to
              confirm <span className="text-destructive">*</span>
            </Label>
            <Input
              id="drop-object-confirm"
              value={dropConfirmText}
              onChange={(e) => setDropConfirmText(e.target.value)}
              placeholder={dropObjectTarget?.name ?? ""}
              className="h-8 font-mono text-xs"
            />
          </div>
          {ddlError && (
            <p role="alert" className="text-sm text-destructive">
              {ddlError}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={ddlPending || dropConfirmText.trim() !== (dropObjectTarget?.name ?? "")}
              onClick={async (e) => {
                e.preventDefault();
                if (!activeSession || !dropObjectTarget) return;
                setDdlPending(true);
                setDdlError(null);
                try {
                  await commands.dropSchemaObject({
                    connectionId: activeSession.connectionId,
                    schema: dropObjectTarget.schema,
                    name: dropObjectTarget.name,
                    kind: dropObjectTarget.kind,
                    destructiveConfirmed: true,
                  });
                  handleCloseTableTab(`table:${dropObjectTarget.schema}.${dropObjectTarget.name}`);
                  handleCloseSchemaTab(
                    `schema:${dropObjectTarget.schema}.${dropObjectTarget.name}`,
                  );
                  setDropObjectTarget(null);
                  await queryClient.invalidateQueries({ queryKey: ["schema"] });
                  await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
                } catch (err) {
                  setDdlError(formatError(err));
                } finally {
                  setDdlPending(false);
                }
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        connections={connections}
        dark={dark}
        onConnect={(id) => void connectMutation.mutateAsync({ id })}
        onNewConnection={openCreateDialog}
        onNewQuery={activeSession ? handleNewQueryTab : undefined}
        onImportQuery={activeSession ? () => void handleImportQueryFile() : undefined}
        onExportQuery={activeSession ? () => void handleExportQueryFile() : undefined}
        onOpenSettings={() => setShowSettings(true)}
        onToggleAuditLog={() => setShowAuditLog(!showAuditLog)}
        onToggleTheme={toggleDark}
      />
    </main>
  );
}
