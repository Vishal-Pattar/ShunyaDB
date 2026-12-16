import { save as saveFileDialog } from "@tauri-apps/plugin-dialog";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Download,
  Play,
  Save,
  Square,
  Trash2,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import {
  commands,
  type DatabaseEngine,
  type ExportFormat,
  type QueryHistoryItem,
  type QueryResult,
  type SavedQuery,
  type SessionSafetyState,
} from "@/bindings";
import { EngineBadge } from "@/components/EngineBadge";
import { ErrorAlert } from "@/components/ErrorAlert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { UiError } from "@/lib/errors";
import { DataGrid } from "./DataGrid";
import { DocumentList } from "./DocumentList";
import { JsonInspector } from "./JsonInspector";

const LazyCodeMirrorEditor = lazy(() => import("./CodeMirrorEditor"));

const MONGO_OPERATION_HINTS: Record<string, string> = {
  find: "Filter JSON, e.g. {} — sort/projection via the collection Documents tab Options.",
  findOne: "Filter JSON, e.g. {}",
  insertOne: "Document JSON to insert.",
  insertMany: "JSON array of documents to insert.",
  updateOne: '{"filter": {...}, "update": {"$set": {...}}}',
  updateMany: '{"filter": {...}, "update": {"$set": {...}}}',
  replaceOne: '{"filter": {"_id": ...}, "replacement": {...}}',
  deleteOne: 'Filter JSON, e.g. {"_id": ...} — confirmation required.',
  deleteMany: "Filter JSON, e.g. {} — confirmation required.",
  aggregate:
    'Pipeline JSON array, e.g. [{ "$match": {} }, { "$limit": 10 }] — paginated automatically.',
  countDocuments: "Filter JSON, e.g. {}",
  distinct: '{"field": "status", "filter": {}}',
  drop: "Drops the collection (editor text ignored) — confirmation required.",
};

interface QueryWorkbenchProps {
  session: SessionSafetyState;
  engine: DatabaseEngine;
  dark: boolean;
  queryText: string;
  collectionName: string;
  collections: string[];
  mongoOperation: string;
  selectedTable: { schema: string; name: string } | null;
  page: number;
  isRunning: boolean;
  result: QueryResult | null;
  errorMessage: UiError | string | null;
  onDiagnose?: () => void;
  onEditConnection?: () => void;
  onUnlockWrites?: () => void;
  history: QueryHistoryItem[];
  historyLoading: boolean;
  savedQueries: SavedQuery[];
  savedQueriesLoading: boolean;
  savedQueryId: string | null;
  tabTitle: string;
  defaultTimeoutMs: number;
  onQueryTextChange: (val: string) => void;
  onCollectionNameChange: (val: string) => void;
  onMongoOperationChange: (val: string) => void;
  onRun: (page: number, timeoutMs: number) => void;
  onMongoDocumentAction: (operation: string, queryText: string) => void;
  onCancel: () => void;
  onSaveQuery: (name: string) => Promise<void>;
  onDeleteSavedQuery: (id: string) => Promise<void>;
  onLoadSavedQuery: (item: SavedQuery) => void;
  onInlineSave: (
    column: string,
    newValue: string | null,
    pkColumn: string,
    pkValue: string,
  ) => Promise<void>;
}

export function QueryWorkbench({
  session,
  engine,
  dark,
  queryText,
  collectionName,
  collections,
  mongoOperation,
  selectedTable,
  page,
  isRunning,
  result,
  errorMessage,
  onDiagnose,
  onEditConnection,
  onUnlockWrites,
  history,
  historyLoading,
  savedQueries,
  savedQueriesLoading,
  savedQueryId,
  tabTitle,
  defaultTimeoutMs,
  onQueryTextChange,
  onCollectionNameChange,
  onMongoOperationChange,
  onRun,
  onMongoDocumentAction,
  onCancel,
  onSaveQuery,
  onDeleteSavedQuery,
  onLoadSavedQuery,
  onInlineSave,
}: QueryWorkbenchProps) {
  const [bottomTab, setBottomTab] = useState<"results" | "history" | "saved">("results");
  const [inspectedJson, setInspectedJson] = useState<{ title: string; raw: string } | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [isSavingQuery, setIsSavingQuery] = useState(false);
  const [collectionOpen, setCollectionOpen] = useState(false);

  const isMongo = engine === "mongoDb";
  const hasMore = result ? result.data.hasMore : false;
  const elapsedMs = result ? result.data.elapsedMs : null;

  useEffect(() => {
    if (result) setBottomTab("results");
  }, [result]);

  useEffect(() => {
    const onSaveEvent = () => openSaveDialog();
    window.addEventListener("shunyadb:save-query", onSaveEvent);
    return () => window.removeEventListener("shunyadb:save-query", onSaveEvent);
  });

  const openSaveDialog = () => {
    const existing = savedQueryId ? savedQueries.find((q) => q.id === savedQueryId) : null;
    setSaveName(existing?.name ?? tabTitle);
    setSaveDialogOpen(true);
  };

  const handleConfirmSave = async () => {
    const trimmed = saveName.trim();
    if (!trimmed) return;
    setIsSavingQuery(true);
    setFileError(null);
    try {
      await onSaveQuery(trimmed);
      setSaveDialogOpen(false);
    } catch {
      setFileError("Could not save query.");
    } finally {
      setIsSavingQuery(false);
    }
  };

  const handleExport = async (format: ExportFormat) => {
    if (!result) return;
    setExportStatus(null);
    const filePath = await saveFileDialog({
      defaultPath: `shunyadb-export.${format}`,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    });
    if (!filePath) return;
    await commands.exportQueryResult(filePath, format, result);
    setExportStatus(`Exported ${format.toUpperCase()} to ${filePath}`);
  };

  return (
    <div className="h-full w-full flex flex-col min-h-0 overflow-hidden">
      <ResizablePanelGroup orientation="vertical" className="flex-1 min-h-0">
        {/* Top Pane: Editor */}
        <ResizablePanel defaultSize="36%" minSize="18%" className="flex flex-col min-h-0">
          {fileError && (
            <p
              role="alert"
              className="border-b border-destructive/30 px-4 py-2 text-sm text-destructive"
            >
              {fileError}
            </p>
          )}

          {isMongo && (
            <div className="shrink-0 border-b border-border bg-muted/40 px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 flex items-center gap-2">
                <Label htmlFor="mongo-collection" className="shrink-0 text-sm">
                  Collection
                </Label>
                <Popover open={collectionOpen} onOpenChange={setCollectionOpen}>
                  <PopoverTrigger asChild>
                    <div className="relative flex-1">
                      <Input
                        id="mongo-collection"
                        role="combobox"
                        aria-expanded={collectionOpen}
                        value={collectionName}
                        placeholder="Choose or type a collection..."
                        onFocus={() => setCollectionOpen(true)}
                        onChange={(e) => {
                          onCollectionNameChange(e.target.value);
                          setCollectionOpen(true);
                        }}
                        className="h-9 pr-8 text-sm font-mono"
                      />
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label="Toggle collections"
                            onClick={() => setCollectionOpen((prev) => !prev)}
                            className="absolute right-1 top-1/2 size-7 -translate-y-1/2 text-muted-foreground"
                          >
                            <ChevronsUpDown className="size-3.5 opacity-60" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Toggle collections</TooltipContent>
                      </Tooltip>
                    </div>
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    onOpenAutoFocus={(e) => e.preventDefault()}
                    className="w-[var(--radix-popover-trigger-width)] max-h-56 overflow-y-auto p-1"
                  >
                    {collections
                      .filter((name) =>
                        name.toLowerCase().includes(collectionName.trim().toLowerCase()),
                      )
                      .map((name) => (
                        <Button
                          key={name}
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            onCollectionNameChange(name);
                            setCollectionOpen(false);
                          }}
                          className="h-auto w-full justify-start gap-2 rounded-sm px-2 py-1.5 font-mono text-xs"
                        >
                          <Check
                            className={`size-3.5 shrink-0 ${
                              collectionName === name ? "opacity-100" : "opacity-0"
                            }`}
                          />
                          <span className="truncate">{name}</span>
                        </Button>
                      ))}
                    {collections.filter((name) =>
                      name.toLowerCase().includes(collectionName.trim().toLowerCase()),
                    ).length === 0 && (
                      <p className="px-2 py-1.5 text-xs text-muted-foreground">
                        {collectionName.trim()
                          ? `Using "${collectionName.trim()}"`
                          : "No collections found."}
                      </p>
                    )}
                  </PopoverContent>
                </Popover>
              </div>
              <div className="flex items-center gap-2">
                <Label className="shrink-0 text-sm">Operation</Label>
                <Select value={mongoOperation} onValueChange={onMongoOperationChange}>
                  <SelectTrigger
                    aria-label="MongoDB operation"
                    className="h-9 w-full text-sm font-mono"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="find">find (read)</SelectItem>
                    <SelectItem value="findOne">findOne (read)</SelectItem>
                    <SelectItem value="aggregate">aggregate (read)</SelectItem>
                    <SelectItem value="countDocuments">countDocuments (read)</SelectItem>
                    <SelectItem value="distinct">distinct (read)</SelectItem>
                    <SelectItem value="insertOne">insertOne (write)</SelectItem>
                    <SelectItem value="insertMany">insertMany (write)</SelectItem>
                    <SelectItem value="updateOne">updateOne (write)</SelectItem>
                    <SelectItem value="updateMany">updateMany (write)</SelectItem>
                    <SelectItem value="replaceOne">replaceOne (write)</SelectItem>
                    <SelectItem value="deleteOne">deleteOne (destructive)</SelectItem>
                    <SelectItem value="deleteMany">deleteMany (destructive)</SelectItem>
                    <SelectItem value="drop">drop (destructive)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <p className="sm:col-span-3 text-xs text-muted-foreground">
                {MONGO_OPERATION_HINTS[mongoOperation] ?? ""}
              </p>
            </div>
          )}

          <div className="flex-1 min-h-0">
            <Suspense
              fallback={
                <div className="h-full p-4 text-sm text-muted-foreground font-mono">
                  Loading editor...
                </div>
              }
            >
              <LazyCodeMirrorEditor
                value={queryText}
                engine={engine}
                dark={dark}
                onChange={onQueryTextChange}
                onSaveShortcut={openSaveDialog}
                onExecuteShortcut={() => {
                  if (!isRunning) {
                    setBottomTab("results");
                    onRun(0, defaultTimeoutMs);
                  }
                }}
              />
            </Suspense>
          </div>

          <div className="h-9 shrink-0 border-t border-border bg-card/40 px-3 flex items-center justify-end gap-1.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  aria-label="Save query"
                  disabled={isSavingQuery}
                  onClick={openSaveDialog}
                >
                  <Save className="size-3.5" />
                  Save
                </Button>
              </TooltipTrigger>
              <TooltipContent>Save query (Ctrl+S)</TooltipContent>
            </Tooltip>

            {isRunning ? (
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={onCancel}>
                <Square data-icon="inline-start" className="size-3 text-destructive" />
                Cancel
              </Button>
            ) : (
              <Button
                size="sm"
                className={`h-7 text-xs ${
                  session.environment === "prod" && !session.isReadOnly
                    ? "ring-2 ring-destructive/70"
                    : ""
                }`}
                onClick={() => {
                  setBottomTab("results");
                  onRun(0, defaultTimeoutMs);
                }}
              >
                <Play data-icon="inline-start" className="size-3" />
                Run Query
              </Button>
            )}
          </div>
        </ResizablePanel>

        <ResizableHandle withHandle className="bg-transparent [&>div]:bg-transparent" />

        {/* Bottom Pane: Results / History */}
        <ResizablePanel defaultSize="64%" minSize="25%" className="flex flex-col min-h-0">
          <Tabs
            value={bottomTab}
            onValueChange={(v) => setBottomTab(v as "results" | "history" | "saved")}
            className="flex-1 min-h-0 flex flex-col"
          >
            <div className="min-h-11 shrink-0 bg-card px-4 flex items-center justify-between gap-3">
              <TabsList variant="line" className="h-10 gap-1 border-b-0">
                <TabsTrigger value="results">Results</TabsTrigger>
                <TabsTrigger value="history">History ({history.length})</TabsTrigger>
                <TabsTrigger value="saved">Saved ({savedQueries.length})</TabsTrigger>
              </TabsList>

              {bottomTab === "results" && result && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <span className="font-mono hidden sm:inline">Page {page + 1}</span>
                  {elapsedMs !== null && (
                    <span className="font-mono hidden sm:inline mr-1">{elapsedMs}ms</span>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 px-2.5 text-sm"
                    onClick={() => void handleExport("csv")}
                  >
                    <Download data-icon="inline-start" />
                    CSV
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 px-2.5 text-sm"
                    onClick={() => void handleExport("json")}
                  >
                    <Download data-icon="inline-start" />
                    JSON
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-9"
                    aria-label="Previous page"
                    disabled={isRunning || page === 0}
                    onClick={() => onRun(page - 1, defaultTimeoutMs)}
                  >
                    <ChevronLeft />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-9"
                    aria-label="Next page"
                    disabled={isRunning || !hasMore}
                    onClick={() => onRun(page + 1, defaultTimeoutMs)}
                  >
                    <ChevronRight />
                  </Button>
                </div>
              )}
            </div>

            <TabsContent value="results" className="flex-1 min-h-0 m-0 flex flex-col">
              {errorMessage && (
                <ErrorAlert
                  error={errorMessage}
                  className="m-4 shrink-0"
                  onRetry={() => onRun(0, defaultTimeoutMs)}
                  onDiagnose={onDiagnose}
                  onEditConnection={onEditConnection}
                  onUnlockWrites={onUnlockWrites}
                />
              )}

              {exportStatus && (
                <div
                  role="status"
                  className="mx-4 mt-3 rounded-md border border-primary/40 bg-primary/10 p-3 text-sm text-foreground shrink-0"
                >
                  {exportStatus}
                </div>
              )}

              {isRunning ? (
                <div
                  role="status"
                  className="flex-1 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground"
                >
                  <span className="font-medium text-foreground">Running query</span>
                  <span>Executing on {session.connectionName}…</span>
                </div>
              ) : result ? (
                <div className="flex-1 min-h-0">
                  {result.type === "relational" ? (
                    <DataGrid
                      data={result.data}
                      isReadOnly={session.isReadOnly}
                      canInlineEdit={Boolean(selectedTable)}
                      onInspectJson={(title, raw) => setInspectedJson({ title, raw })}
                      onInlineSave={onInlineSave}
                    />
                  ) : (
                    <DocumentList
                      data={result.data}
                      readOnly={session.isReadOnly}
                      dark={dark}
                      onMongoDocumentAction={onMongoDocumentAction}
                    />
                  )}
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center gap-2 p-6 text-center">
                  <span className="text-base font-medium text-foreground">Ready to query</span>
                  <span className="max-w-md text-sm leading-relaxed text-muted-foreground">
                    Select a table or collection from Explorer, or write a query and run it with{" "}
                    <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs">
                      Ctrl+Enter
                    </kbd>
                    .
                  </span>
                </div>
              )}
            </TabsContent>

            <TabsContent value="history" className="flex-1 min-h-0 m-0">
              <ScrollArea className="h-full p-3">
                {historyLoading ? (
                  <p className="text-sm text-muted-foreground">Loading history…</p>
                ) : history.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No query history yet.</p>
                ) : (
                  <div className="space-y-2">
                    {history.map((item) => (
                      <Button
                        key={item.id}
                        type="button"
                        variant="outline"
                        onClick={() => {
                          onQueryTextChange(item.queryText);
                          if (item.collection) onCollectionNameChange(item.collection);
                        }}
                        className="h-auto w-full justify-start space-y-2 p-3 text-sm"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">{item.connectionName}</span>
                          <div className="flex items-center gap-1.5">
                            <EngineBadge engine={item.engine} />
                            <Badge
                              variant={item.status === "ok" ? "success" : "destructive"}
                              className="text-xs"
                            >
                              {item.status} ({item.elapsedMs}ms)
                            </Badge>
                          </div>
                        </div>
                        <pre className="font-mono text-xs text-muted-foreground truncate">
                          {item.queryText}
                        </pre>
                      </Button>
                    ))}
                  </div>
                )}
              </ScrollArea>
            </TabsContent>
            <TabsContent value="saved" className="flex-1 min-h-0 m-0">
              <ScrollArea className="h-full p-3">
                {savedQueriesLoading ? (
                  <p className="text-sm text-muted-foreground">Loading saved queries…</p>
                ) : savedQueries.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No saved queries yet. Click Save in the editor toolbar to store one.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {savedQueries.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-start justify-between gap-2 rounded-md border border-border bg-card p-3 text-sm hover:bg-muted/70 transition-colors"
                      >
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => onLoadSavedQuery(item)}
                          className="h-auto min-w-0 flex-1 justify-start space-y-1.5 p-0 text-left hover:bg-transparent"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-medium truncate">{item.name}</span>
                            <EngineBadge engine={item.engine} />
                          </div>
                          <pre className="font-mono text-xs text-muted-foreground truncate">
                            {item.queryText}
                          </pre>
                        </Button>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`Delete ${item.name}`}
                              className="shrink-0 text-muted-foreground hover:text-destructive"
                              onClick={() => void onDeleteSavedQuery(item.id)}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>Delete {item.name}</TooltipContent>
                        </Tooltip>
                      </div>
                    ))}
                  </div>
                )}
              </ScrollArea>
            </TabsContent>
          </Tabs>
        </ResizablePanel>
      </ResizablePanelGroup>

      <Dialog open={saveDialogOpen} onOpenChange={setSaveDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Save query</DialogTitle>
            <DialogDescription>Give this query a name to save it locally.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleConfirmSave();
            }}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label htmlFor="save-query-name">Name</Label>
              <Input
                id="save-query-name"
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                placeholder="e.g. Active users"
                autoFocus
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSaveDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSavingQuery || !saveName.trim()}>
                {isSavingQuery ? "Saving..." : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* JSON Cell Inspector Sheet */}
      <Sheet open={Boolean(inspectedJson)} onOpenChange={(open) => !open && setInspectedJson(null)}>
        <SheetContent side="right" className="w-[420px] sm:max-w-lg p-4">
          <SheetHeader>
            <SheetTitle>{inspectedJson?.title ?? "JSON Inspector"}</SheetTitle>
            <SheetDescription>Formatted JSON / BSON value</SheetDescription>
          </SheetHeader>
          {inspectedJson && (
            <div className="mt-4">
              <JsonInspector title={inspectedJson.title} rawJson={inspectedJson.raw} />
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
