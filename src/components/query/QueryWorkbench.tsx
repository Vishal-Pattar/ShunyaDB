import { open as openFileDialog, save as saveFileDialog } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FilePlus2,
  FolderOpen,
  Play,
  Save,
  Square,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  commands,
  type DatabaseEngine,
  type DocumentPage,
  type ExportFormat,
  type QueryHistoryItem,
  type QueryResult,
  type SessionSafetyState,
} from "@/bindings";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
  historyLoading: boolean;
  onQueryTextChange: (val: string) => void;
  onCollectionNameChange: (val: string) => void;
  onMongoOperationChange: (val: string) => void;
  onRun: (page: number, timeoutMs: number) => void;
  onMongoDocumentAction: (operation: string, queryText: string) => void;
  onCancel: () => void;
  onInlineSave: (
    column: string,
    newValue: string | null,
    pkColumn: string,
    pkValue: string,
  ) => Promise<void>;
}

interface QueryFile {
  id: string;
  name: string;
  path: string | null;
  engine: DatabaseEngine;
  content: string;
  savedContent: string;
}

function fileExtension(engine: DatabaseEngine) {
  return engine === "mongoDb" ? "json" : "sql";
}

function newQueryFile(
  engine: DatabaseEngine,
  index: number,
  content = engine === "mongoDb" ? "{}" : "",
): QueryFile {
  const extension = fileExtension(engine);
  return {
    id: crypto.randomUUID(),
    name: `Query ${index}.${extension}`,
    path: null,
    engine,
    content,
    savedContent: "",
  };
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
  onQueryTextChange,
  onCollectionNameChange,
  onMongoOperationChange,
  onRun,
  onMongoDocumentAction,
  onCancel,
  onInlineSave,
}: QueryWorkbenchProps) {
  const [timeoutMs, setTimeoutMs] = useState(15_000);
  const [bottomTab, setBottomTab] = useState<"results" | "history">("results");
  const [inspectedJson, setInspectedJson] = useState<{ title: string; raw: string } | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const fileSequence = useRef(2);
  const [queryFiles, setQueryFiles] = useState(() => {
    const initial = newQueryFile(engine, 1, queryText);
    return { files: [initial], activeId: initial.id };
  });
  const [pendingCloseId, setPendingCloseId] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isFileActionPending, setIsFileActionPending] = useState(false);

  const isMongo = engine === "mongoDb";
  const activeFile = queryFiles.files.find((file) => file.id === queryFiles.activeId);
  const canRunActiveFile = activeFile?.engine === engine;
  const hasMore = result ? result.data.hasMore : false;
  const elapsedMs = result ? result.data.elapsedMs : null;

  useEffect(() => {
    if (!activeFile || activeFile.content === queryText) return;
    setQueryFiles((current) => ({
      ...current,
      files: current.files.map((file) =>
        file.id === current.activeId ? { ...file, content: queryText } : file,
      ),
    }));
  }, [queryText, activeFile]);

  useEffect(() => {
    if (result) setBottomTab("results");
  }, [result]);

  const activateFile = (file: QueryFile) => {
    setQueryFiles((current) => ({ ...current, activeId: file.id }));
    onQueryTextChange(file.content);
  };

  const createFile = () => {
    const file = newQueryFile(engine, fileSequence.current++);
    setQueryFiles((current) => ({ files: [...current.files, file], activeId: file.id }));
    onQueryTextChange(file.content);
    setFileError(null);
  };

  const saveFile = async (saveAs = false) => {
    if (!activeFile) return;
    setFileError(null);
    setIsFileActionPending(true);
    try {
      let path = saveAs ? null : activeFile.path;
      if (!path) {
        path =
          (await saveFileDialog({
            defaultPath: activeFile.name,
            filters: [
              {
                name: isMongo ? "MongoDB query" : "SQL query",
                extensions: [fileExtension(activeFile.engine)],
              },
            ],
          })) ?? null;
      }
      if (!path) return;
      const extension = `.${fileExtension(activeFile.engine)}`;
      if (!path.toLowerCase().endsWith(extension)) path += extension;
      await writeTextFile(path, activeFile.content);
      const name = path.split(/[\\/]/).pop() ?? activeFile.name;
      setQueryFiles((current) => ({
        ...current,
        files: current.files.map((file) =>
          file.id === activeFile.id ? { ...file, path, name, savedContent: file.content } : file,
        ),
      }));
    } catch {
      setFileError("Could not save this query file.");
    } finally {
      setIsFileActionPending(false);
    }
  };

  const openFile = async () => {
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
      const existing = queryFiles.files.find((file) => file.path === path);
      if (existing) {
        activateFile(existing);
        return;
      }
      const content = await readTextFile(path);
      const file: QueryFile = {
        id: crypto.randomUUID(),
        name: path.split(/[\\/]/).pop() ?? `Query.${extension}`,
        path,
        engine,
        content,
        savedContent: content,
      };
      setQueryFiles((current) => ({ files: [...current.files, file], activeId: file.id }));
      onQueryTextChange(content);
    } catch {
      setFileError("Could not open this query file.");
    } finally {
      setIsFileActionPending(false);
    }
  };

  const closeFile = (file: QueryFile) => {
    if (file.content !== file.savedContent) {
      setPendingCloseId(file.id);
      return;
    }
    closeFileNow(file.id);
  };

  const closeFileNow = (id: string) => {
    const remaining = queryFiles.files.filter((file) => file.id !== id);
    if (remaining.length === 0) {
      const replacement = newQueryFile(engine, fileSequence.current++);
      setQueryFiles({ files: [replacement], activeId: replacement.id });
      onQueryTextChange(replacement.content);
    } else {
      const nextActive =
        remaining.find((file) => file.id === queryFiles.activeId) ??
        remaining[Math.max(0, queryFiles.files.findIndex((file) => file.id === id) - 1)] ??
        remaining[0];
      if (!nextActive) return;
      setQueryFiles({ files: remaining, activeId: nextActive.id });
      if (queryFiles.activeId === id) onQueryTextChange(nextActive.content);
    }
    setPendingCloseId(null);
  };

  const handleEditorChange = (content: string) => {
    if (activeFile) {
      setQueryFiles((current) => ({
        ...current,
        files: current.files.map((file) =>
          file.id === activeFile.id ? { ...file, content } : file,
        ),
      }));
    }
    onQueryTextChange(content);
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
          <div className="min-h-12 shrink-0 border-b border-border bg-card px-4 py-2 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Badge variant="outline" className="font-mono text-xs shrink-0">
                {activeFile?.engine ?? engine}
              </Badge>
              {selectedTable && (
                <span className="text-sm font-mono text-muted-foreground truncate">
                  {selectedTable.schema}.{selectedTable.name}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <Select value={String(timeoutMs)} onValueChange={(v) => setTimeoutMs(Number(v))}>
                <SelectTrigger aria-label="Query timeout" className="h-9 w-[130px] text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="5000">Timeout: 5s</SelectItem>
                  <SelectItem value="15000">Timeout: 15s</SelectItem>
                  <SelectItem value="30000">Timeout: 30s</SelectItem>
                </SelectContent>
              </Select>

              {isRunning ? (
                <Button size="sm" variant="outline" className="h-9 text-sm" onClick={onCancel}>
                  <Square data-icon="inline-start" className="text-destructive" />
                  Cancel
                </Button>
              ) : (
                <Button
                  size="sm"
                  className="h-9 text-sm"
                  disabled={!canRunActiveFile}
                  onClick={() => {
                    setBottomTab("results");
                    onRun(0, timeoutMs);
                  }}
                >
                  <Play data-icon="inline-start" />
                  Run
                  <kbd className="hidden sm:inline ml-1 text-xs opacity-75 font-mono">Ctrl+↵</kbd>
                </Button>
              )}
            </div>
          </div>

          <div className="flex min-h-10 shrink-0 items-center border-b border-border bg-muted/30">
            <div
              role="tablist"
              aria-label="Open query files"
              className="flex min-w-0 flex-1 overflow-x-auto"
            >
              {queryFiles.files.map((file) => (
                <div
                  key={file.id}
                  role="presentation"
                  className={`flex h-10 shrink-0 items-center border-r border-border ${
                    file.id === queryFiles.activeId ? "bg-background" : "bg-muted/30"
                  }`}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={file.id === queryFiles.activeId}
                    className="h-full max-w-48 truncate px-3 text-sm text-left hover:bg-accent/50"
                    onClick={() => activateFile(file)}
                  >
                    {file.name}
                    {file.content !== file.savedContent && <span className="ml-1">•</span>}
                  </button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="mr-1 size-7"
                    aria-label={`Close ${file.name}`}
                    onClick={() => closeFile(file)}
                  >
                    <X />
                  </Button>
                </div>
              ))}
            </div>
            <div className="flex shrink-0 items-center gap-1 px-2">
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="New query file"
                title="New query file"
                disabled={isFileActionPending}
                onClick={createFile}
              >
                <FilePlus2 />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Open query file"
                title="Open query file"
                disabled={isFileActionPending}
                onClick={() => void openFile()}
              >
                <FolderOpen />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Save query file"
                title="Save query file (Ctrl+S)"
                disabled={isFileActionPending}
                onClick={() => void saveFile()}
              >
                <Save />
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="More query file actions"
                    disabled={isFileActionPending}
                  >
                    <ChevronDown />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => void saveFile(true)}>Save As…</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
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
          {!canRunActiveFile && (
            <p
              role="status"
              className="border-b border-border px-4 py-2 text-sm text-muted-foreground"
            >
              Connect to a {activeFile?.engine} database to run this file.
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
                engine={activeFile?.engine ?? engine}
                dark={dark}
                onChange={handleEditorChange}
                onSaveShortcut={() => void saveFile()}
                onExecuteShortcut={() => {
                  if (!isRunning && canRunActiveFile) {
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
            onValueChange={(v) => setBottomTab(v as "results" | "history")}
            className="flex-1 min-h-0 flex flex-col"
          >
            <div className="min-h-11 shrink-0 bg-card px-4 flex items-center justify-between gap-3">
              <TabsList variant="line" className="h-10 gap-1 border-b-0">
                <TabsTrigger value="results">Results</TabsTrigger>
                <TabsTrigger value="history">History ({history.length})</TabsTrigger>
              </TabsList>

              {bottomTab === "results" && result && (
                <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <span className="font-mono hidden sm:inline mr-1">
                    Page {page + 1} {elapsedMs !== null ? `• ${elapsedMs}ms` : ""}
                  </span>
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
          </Tabs>
        </ResizablePanel>
      </ResizablePanelGroup>

      <AlertDialog
        open={Boolean(pendingCloseId)}
        onOpenChange={(open) => !open && setPendingCloseId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard unsaved query?</AlertDialogTitle>
            <AlertDialogDescription>
              {queryFiles.files.find((file) => file.id === pendingCloseId)?.name} has unsaved
              changes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => pendingCloseId && closeFileNow(pendingCloseId)}
            >
              Discard changes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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
