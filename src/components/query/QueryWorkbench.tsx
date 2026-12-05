import { open as openFileDialog, save as saveFileDialog } from "@tauri-apps/plugin-dialog";
import { readTextFile } from "@tauri-apps/plugin-fs";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FilePlus2,
  FolderOpen,
  Play,
  Save,
  Square,
  Trash2,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import {
  commands,
  type DatabaseEngine,
  type DocumentPage,
  type ExportFormat,
  type QueryHistoryItem,
  type QueryResult,
  type SavedQuery,
  type SessionSafetyState,
} from "@/bindings";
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
import { DataGrid } from "./DataGrid";
import { JsonInspector } from "./JsonInspector";

const LazyCodeMirrorEditor = lazy(() => import("./CodeMirrorEditor"));

interface QueryWorkbenchProps {
  session: SessionSafetyState;
  engine: DatabaseEngine;
  dark: boolean;
  queryText: string;
  collectionName: string;
  mongoOperation: string;
  selectedTable: { schema: string; name: string } | null;
  page: number;
  isRunning: boolean;
  result: QueryResult | null;
  errorMessage: string | null;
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
  onNewQuery: () => void;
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

function fileExtension(engine: DatabaseEngine) {
  return engine === "mongoDb" ? "json" : "sql";
}

function DocumentList({
  data,
  readOnly,
  onMongoDocumentAction,
}: {
  data: DocumentPage;
  readOnly: boolean;
  onMongoDocumentAction: (operation: string, queryText: string) => void;
}) {
  if (data.documents.length === 0) {
    return <p className="p-5 text-sm text-muted-foreground">No documents matched this query.</p>;
  }

  return (
    <ScrollArea className="h-full p-3">
      <div className="space-y-3">
        {data.documents.map((doc, idx) => (
          <JsonInspector
            key={doc}
            rawJson={doc}
            title={`Document #${idx + 1}`}
            readOnly={readOnly}
            onEdit={(document) => {
              if (!("_id" in document)) return;
              onMongoDocumentAction(
                "replaceOne",
                JSON.stringify({ filter: { _id: document._id }, replacement: document }),
              );
            }}
            onDuplicate={(document) => {
              const { _id: _ignored, ...copy } = document;
              onMongoDocumentAction("insertOne", JSON.stringify(copy));
            }}
            onDelete={(documentId) =>
              onMongoDocumentAction("deleteOne", JSON.stringify({ _id: documentId }))
            }
          />
        ))}
      </div>
    </ScrollArea>
  );
}

export function QueryWorkbench({
  session,
  engine,
  dark,
  queryText,
  collectionName,
  mongoOperation,
  selectedTable,
  page,
  isRunning,
  result,
  errorMessage,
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
  onNewQuery,
  onSaveQuery,
  onDeleteSavedQuery,
  onLoadSavedQuery,
  onInlineSave,
}: QueryWorkbenchProps) {
  const [timeoutMs, setTimeoutMs] = useState(defaultTimeoutMs);
  const [bottomTab, setBottomTab] = useState<"results" | "history" | "saved">("results");
  const [inspectedJson, setInspectedJson] = useState<{ title: string; raw: string } | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isFileActionPending, setIsFileActionPending] = useState(false);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [isSavingQuery, setIsSavingQuery] = useState(false);

  const isMongo = engine === "mongoDb";
  const hasMore = result ? result.data.hasMore : false;
  const elapsedMs = result ? result.data.elapsedMs : null;

  useEffect(() => {
    setTimeoutMs(defaultTimeoutMs);
  }, [defaultTimeoutMs]);

  useEffect(() => {
    if (result) setBottomTab("results");
  }, [result]);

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

  const importQueryFile = async () => {
    setFileError(null);
    setIsFileActionPending(true);
    try {
      const extension = fileExtension(engine);
      const path = await openFileDialog({
        multiple: false,
        directory: false,
        filters: [{ name: isMongo ? "MongoDB query" : "SQL query", extensions: [extension] }],
      });
      if (typeof path !== "string") return;
      const content = await readTextFile(path);
      onQueryTextChange(content);
    } catch {
      setFileError("Could not import this query file.");
    } finally {
      setIsFileActionPending(false);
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
          <div className="h-10 shrink-0 border-b border-border bg-card/50 px-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Badge variant="outline" className="font-mono text-xs shrink-0">
                {engine}
              </Badge>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    aria-label="New query"
                    onClick={onNewQuery}
                  >
                    <FilePlus2 className="size-3.5" />
                    New
                  </Button>
                </TooltipTrigger>
                <TooltipContent>New query</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    aria-label="Import query"
                    disabled={isFileActionPending}
                    onClick={() => void importQueryFile()}
                  >
                    <FolderOpen className="size-3.5" />
                    Import
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Import query file</TooltipContent>
              </Tooltip>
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

              <Select value={String(timeoutMs)} onValueChange={(v) => setTimeoutMs(Number(v))}>
                <SelectTrigger aria-label="Query timeout" className="h-7 w-[115px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="5000">Timeout: 5s</SelectItem>
                  <SelectItem value="15000">Timeout: 15s</SelectItem>
                  <SelectItem value="30000">Timeout: 30s</SelectItem>
                </SelectContent>
              </Select>

              {isRunning ? (
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={onCancel}>
                  <Square data-icon="inline-start" className="size-3 text-destructive" />
                  Cancel
                </Button>
              ) : (
                <Button
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => {
                    setBottomTab("results");
                    onRun(0, timeoutMs);
                  }}
                >
                  <Play data-icon="inline-start" className="size-3" />
                  Run
                  <kbd className="hidden sm:inline ml-1 text-[10px] opacity-75 font-mono">
                    Ctrl+↵
                  </kbd>
                </Button>
              )}
            </div>
          </div>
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
                <Input
                  id="mongo-collection"
                  value={collectionName}
                  onChange={(e) => onCollectionNameChange(e.target.value)}
                  placeholder="Select a collection from Explorer"
                  className="h-9 text-sm font-mono"
                />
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
                    <SelectItem value="insertOne">insertOne (write)</SelectItem>
                    <SelectItem value="deleteOne">deleteOne (write)</SelectItem>
                    <SelectItem value="deleteMany">deleteMany (destructive)</SelectItem>
                    <SelectItem value="drop">drop (destructive)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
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
                    onRun(0, timeoutMs);
                  }
                }}
              />
            </Suspense>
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
                    onClick={() => onRun(page - 1, timeoutMs)}
                  >
                    <ChevronLeft />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-9"
                    aria-label="Next page"
                    disabled={isRunning || !hasMore}
                    onClick={() => onRun(page + 1, timeoutMs)}
                  >
                    <ChevronRight />
                  </Button>
                </div>
              )}
            </div>

            <TabsContent value="results" className="flex-1 min-h-0 m-0 flex flex-col">
              {errorMessage && (
                <div
                  role="alert"
                  className="m-4 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive shrink-0"
                >
                  {errorMessage}
                </div>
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
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onQueryTextChange(item.queryText);
                          if (item.collection) onCollectionNameChange(item.collection);
                        }}
                        className="w-full text-left rounded-md border border-border bg-card p-3 text-sm hover:bg-muted/70 space-y-2 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">{item.connectionName}</span>
                          <div className="flex items-center gap-1.5">
                            <Badge variant="outline" className="font-mono text-xs">
                              {item.engine}
                            </Badge>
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
                      </button>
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
                        <button
                          type="button"
                          onClick={() => onLoadSavedQuery(item)}
                          className="min-w-0 flex-1 text-left space-y-1.5"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-medium truncate">{item.name}</span>
                            <Badge variant="outline" className="font-mono text-xs shrink-0">
                              {item.engine}
                            </Badge>
                          </div>
                          <pre className="font-mono text-xs text-muted-foreground truncate">
                            {item.queryText}
                          </pre>
                        </button>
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
