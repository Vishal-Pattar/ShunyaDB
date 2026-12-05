import { save } from "@tauri-apps/plugin-dialog";
import {
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  Download,
  Play,
  Square,
  Trash2,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";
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
  savedQueries: SavedQuery[];
  historyLoading: boolean;
  onQueryTextChange: (val: string) => void;
  onCollectionNameChange: (val: string) => void;
  onMongoOperationChange: (val: string) => void;
  onRun: (page: number, timeoutMs: number) => void;
  onCancel: () => void;
  onSaveQuery: (name: string) => Promise<void>;
  onDeleteSavedQuery: (id: string) => Promise<void>;
  onInlineSave: (
    column: string,
    newValue: string | null,
    pkColumn: string,
    pkValue: string,
  ) => Promise<void>;
}

function DocumentList({ data }: { data: DocumentPage }) {
  if (data.documents.length === 0) {
    return <p className="p-4 text-xs text-muted-foreground">0 documents matched.</p>;
  }

  return (
    <ScrollArea className="h-full p-3">
      <div className="space-y-2.5">
        {data.documents.map((doc, idx) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: paginated document index
          <JsonInspector key={idx} rawJson={doc} title={`Document #${idx + 1}`} />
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
  savedQueries,
  historyLoading,
  onQueryTextChange,
  onCollectionNameChange,
  onMongoOperationChange,
  onRun,
  onCancel,
  onSaveQuery,
  onDeleteSavedQuery,
  onInlineSave,
}: QueryWorkbenchProps) {
  const [timeoutMs, setTimeoutMs] = useState(15_000);
  const [bottomTab, setBottomTab] = useState<"results" | "history" | "saved">("results");
  const [inspectedJson, setInspectedJson] = useState<{ title: string; raw: string } | null>(null);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  const isMongo = engine === "mongoDb";
  const hasMore = result ? result.data.hasMore : false;
  const elapsedMs = result ? result.data.elapsedMs : null;

  const handleExport = async (format: ExportFormat) => {
    if (!result) return;
    setExportStatus(null);
    const filePath = await save({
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
              <Badge variant="outline" className="font-mono text-[11px] shrink-0">
                {engine}
              </Badge>
              {selectedTable && (
                <span className="text-xs font-mono text-muted-foreground truncate">
                  {selectedTable.schema}.{selectedTable.name}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => setSaveDialogOpen(true)}
              >
                <BookmarkPlus className="size-3.5" />
                Save
              </Button>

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
                  <Square className="size-3 text-destructive" />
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
                  <Play className="size-3" />
                  Run
                  <kbd className="hidden sm:inline ml-1 text-[10px] opacity-75 font-mono">
                    Ctrl+↵
                  </kbd>
                </Button>
              )}
            </div>
          </div>

          {isMongo && (
            <div className="shrink-0 border-b border-border bg-muted/30 px-3 py-1.5 grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="sm:col-span-2 flex items-center gap-2">
                <Label htmlFor="mongo-collection" className="shrink-0 text-xs">
                  Collection
                </Label>
                <Input
                  id="mongo-collection"
                  value={collectionName}
                  onChange={(e) => onCollectionNameChange(e.target.value)}
                  placeholder="Select a collection from Explorer"
                  className="h-7 text-xs font-mono"
                />
              </div>
              <div className="flex items-center gap-2">
                <Label className="shrink-0 text-xs">Op</Label>
                <Select value={mongoOperation} onValueChange={onMongoOperationChange}>
                  <SelectTrigger
                    aria-label="MongoDB operation"
                    className="h-7 w-full text-xs font-mono"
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
                <div className="h-full p-3 text-xs text-muted-foreground font-mono">
                  Loading editor...
                </div>
              }
            >
              <LazyCodeMirrorEditor
                value={queryText}
                engine={engine}
                dark={dark}
                onChange={onQueryTextChange}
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

        <ResizableHandle withHandle />

        {/* Bottom Pane: Results / History / Saved */}
        <ResizablePanel defaultSize="64%" minSize="25%" className="flex flex-col min-h-0">
          <Tabs
            value={bottomTab}
            onValueChange={(v) => setBottomTab(v as "results" | "history" | "saved")}
            className="flex-1 min-h-0 flex flex-col"
          >
            <div className="h-9 shrink-0 border-b border-border bg-card/50 px-3 flex items-center justify-between gap-2">
              <TabsList variant="line" className="h-9">
                <TabsTrigger value="results" className="text-xs h-9">
                  Results
                </TabsTrigger>
                <TabsTrigger value="history" className="text-xs h-9">
                  History ({history.length})
                </TabsTrigger>
                <TabsTrigger value="saved" className="text-xs h-9">
                  Saved ({savedQueries.length})
                </TabsTrigger>
              </TabsList>

              {bottomTab === "results" && result && (
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  <span className="font-mono hidden sm:inline mr-1">
                    Page {page + 1} {elapsedMs !== null ? `• ${elapsedMs}ms` : ""}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => void handleExport("csv")}
                  >
                    <Download className="size-3" />
                    CSV
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => void handleExport("json")}
                  >
                    <Download className="size-3" />
                    JSON
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    aria-label="Previous page"
                    disabled={isRunning || page === 0}
                    onClick={() => onRun(page - 1, timeoutMs)}
                  >
                    <ChevronLeft className="size-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    aria-label="Next page"
                    disabled={isRunning || !hasMore}
                    onClick={() => onRun(page + 1, timeoutMs)}
                  >
                    <ChevronRight className="size-3.5" />
                  </Button>
                </div>
              )}
            </div>

            <TabsContent value="results" className="flex-1 min-h-0 m-0 flex flex-col">
              {errorMessage && (
                <div className="m-3 rounded-md border border-destructive/50 bg-destructive/10 p-2.5 text-xs text-destructive shrink-0">
                  {errorMessage}
                </div>
              )}

              {exportStatus && (
                <div className="mx-3 mt-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-2 text-xs text-emerald-700 dark:text-emerald-400 shrink-0">
                  {exportStatus}
                </div>
              )}

              {isRunning ? (
                <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground">
                  Executing query on {session.connectionName}...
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
                    <DocumentList data={result.data} />
                  )}
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground">
                  Run a query (<kbd className="mx-1 font-mono">Ctrl+Enter</kbd>) or select a table
                  from Explorer.
                </div>
              )}
            </TabsContent>

            <TabsContent value="history" className="flex-1 min-h-0 m-0">
              <ScrollArea className="h-full p-3">
                {historyLoading ? (
                  <p className="text-xs text-muted-foreground">Loading history...</p>
                ) : history.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No query history yet.</p>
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
                        className="w-full text-left rounded-md border border-border bg-card p-2.5 text-xs hover:bg-muted/50 space-y-1 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">{item.connectionName}</span>
                          <div className="flex items-center gap-1.5">
                            <Badge variant="outline" className="font-mono text-[10px]">
                              {item.engine}
                            </Badge>
                            <Badge
                              variant={item.status === "ok" ? "secondary" : "destructive"}
                              className="text-[10px]"
                            >
                              {item.status} ({item.elapsedMs}ms)
                            </Badge>
                          </div>
                        </div>
                        <pre className="font-mono text-[11px] text-muted-foreground truncate">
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
                {savedQueries.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No saved queries yet. Click Save in the editor toolbar to bookmark a query.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {savedQueries.map((sq) => (
                      <div
                        key={sq.id}
                        className="flex items-center justify-between gap-2 rounded-md border border-border bg-card p-2.5 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onQueryTextChange(sq.queryText);
                            if (sq.collection) onCollectionNameChange(sq.collection);
                          }}
                          className="min-w-0 flex-1 text-left space-y-1 hover:underline"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium truncate">{sq.name}</span>
                            <Badge variant="outline" className="font-mono text-[10px]">
                              {sq.engine}
                            </Badge>
                          </div>
                          <pre className="font-mono text-[11px] text-muted-foreground truncate">
                            {sq.queryText}
                          </pre>
                        </button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Delete ${sq.name}`}
                          onClick={() => void onDeleteSavedQuery(sq.id)}
                        >
                          <Trash2 className="size-3.5 text-destructive" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </ScrollArea>
            </TabsContent>
          </Tabs>
        </ResizablePanel>
      </ResizablePanelGroup>

      {/* Save Query Dialog */}
      <Dialog open={saveDialogOpen} onOpenChange={setSaveDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Save Query</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="save-query-name">Query Name</Label>
            <Input
              id="save-query-name"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="e.g. Recent prod errors"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSaveDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!saveName.trim()}
              onClick={async () => {
                await onSaveQuery(saveName.trim());
                setSaveName("");
                setSaveDialogOpen(false);
              }}
            >
              Save Query
            </Button>
          </DialogFooter>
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
