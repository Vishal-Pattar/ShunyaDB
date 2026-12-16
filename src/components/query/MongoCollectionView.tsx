import { useQuery, useQueryClient } from "@tanstack/react-query";
import { save } from "@tauri-apps/plugin-dialog";
import {
  ArrowDown,
  ArrowUp,
  Braces,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Database,
  List,
  RefreshCw,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type CellValue,
  commands,
  type DocumentPage,
  type ExportFormat,
  type QueryResult,
  type RowPage,
  type SessionSafetyState,
  type TableColumnInfo,
} from "@/bindings";
import { ErrorAlert } from "@/components/ErrorAlert";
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
import { ButtonGroup } from "@/components/ui/button-group";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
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
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { toUiError, type UiError } from "@/lib/errors";
import { DataGrid } from "./DataGrid";
import { buildUpdateOneQuery, DocumentJsonList, DocumentList } from "./DocumentList";
import { JsonInspector } from "./JsonInspector";

const LazyDocumentEditor = lazy(() => import("./LazyDocumentEditor"));

export type MongoSubTab = "documents" | "indexes" | "schema" | "aggregation" | "explain";
type FilterOp = "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in" | "nin" | "exists" | "regex";
interface FilterRow {
  id: string;
  field: string;
  op: FilterOp;
  value: string;
}
interface StageRow {
  id: string;
  stage: string;
  value: string;
}

const FILTER_OPS: { value: FilterOp; label: string }[] = [
  { value: "eq", label: "=" },
  { value: "ne", label: "!=" },
  { value: "gt", label: ">" },
  { value: "gte", label: ">=" },
  { value: "lt", label: "<" },
  { value: "lte", label: "<=" },
  { value: "in", label: "in" },
  { value: "nin", label: "nin" },
  { value: "exists", label: "exists" },
  { value: "regex", label: "regex" },
];

const AGG_STAGES = [
  "$match",
  "$group",
  "$sort",
  "$project",
  "$limit",
  "$skip",
  "$count",
  "$unwind",
  "$addFields",
];

function formatBytes(bytes: number | null | undefined): string {
  const n = bytes ?? 0;
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = n;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

function parseFilterValue(raw: string): unknown {
  const text = raw.trim();
  if (text === "") return "";
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text);
  if (text === "true") return true;
  if (text === "false") return false;
  if (text === "null") return null;
  if (text.startsWith('"') || text.startsWith("{") || text.startsWith("[")) {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }
  return text;
}

function isValidJsonObject(text: string): boolean {
  try {
    const parsed: unknown = JSON.parse(text.trim() || "{}");
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

function buildFilter(rows: FilterRow[]): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  for (const row of rows) {
    const field = row.field.trim();
    if (!field) continue;
    const value = parseFilterValue(row.value);
    switch (row.op) {
      case "eq":
        filter[field] = value;
        break;
      case "ne":
        filter[field] = { $ne: value };
        break;
      case "gt":
        filter[field] = { $gt: value };
        break;
      case "gte":
        filter[field] = { $gte: value };
        break;
      case "lt":
        filter[field] = { $lt: value };
        break;
      case "lte":
        filter[field] = { $lte: value };
        break;
      case "in":
        filter[field] = { $in: row.value.split(",").map((v) => parseFilterValue(v)) };
        break;
      case "nin":
        filter[field] = { $nin: row.value.split(",").map((v) => parseFilterValue(v)) };
        break;
      case "exists":
        filter[field] = { $exists: row.value.trim().toLowerCase() !== "false" };
        break;
      case "regex":
        filter[field] = { $regex: row.value.trim() };
        break;
    }
  }
  return filter;
}

const EXT_WRAPPERS = [
  "$oid",
  "$date",
  "$numberLong",
  "$numberDecimal",
  "$numberInt",
  "$numberDouble",
  "$binary",
  "$uuid",
];

function isWrapper(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return keys.length === 1 && EXT_WRAPPERS.includes(keys[0] ?? "");
}

function bsonTypeOf(value: unknown): string {
  if (value === null) return "Null";
  if (Array.isArray(value)) return "Array";
  if (typeof value === "object") {
    const rec = value as Record<string, unknown>;
    if ("$oid" in rec) return "ObjectId";
    if ("$date" in rec) return "DateTime";
    if ("$numberLong" in rec) return "Int64";
    if ("$numberDecimal" in rec) return "Decimal128";
    if ("$numberInt" in rec) return "Int32";
    if ("$numberDouble" in rec) return "Double";
    if ("$binary" in rec || "$uuid" in rec) return "Binary";
    return "Object";
  }
  if (typeof value === "string") return "String";
  if (typeof value === "boolean") return "Boolean";
  return "Number";
}

interface FieldStat {
  path: string;
  present: number;
  types: Map<string, number>;
  min: number | string | null;
  max: number | string | null;
  samples: string[];
}

function analyzeSchema(docs: unknown[]): FieldStat[] {
  const stats = new Map<string, FieldStat>();
  const visit = (value: unknown, path: string, depth: number, perDoc: Map<string, unknown>) => {
    if (path && !perDoc.has(path)) perDoc.set(path, value);
    if (Array.isArray(value)) {
      if (depth < 3) {
        for (const el of value) {
          if (typeof el === "object" && el !== null && !Array.isArray(el) && !isWrapper(el)) {
            visit(el, `${path}[]`, depth + 1, perDoc);
          }
        }
      }
      return;
    }
    if (typeof value === "object" && value !== null && !isWrapper(value) && depth < 3) {
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        visit(child, path ? `${path}.${key}` : key, depth + 1, perDoc);
      }
    }
  };

  for (const doc of docs) {
    const perDoc = new Map<string, unknown>();
    visit(doc, "", 0, perDoc);
    for (const [path, value] of perDoc) {
      let stat = stats.get(path);
      if (!stat) {
        stat = { path, present: 0, types: new Map(), min: null, max: null, samples: [] };
        stats.set(path, stat);
      }
      stat.present += 1;
      const type = bsonTypeOf(value);
      stat.types.set(type, (stat.types.get(type) ?? 0) + 1);
      if (stat.samples.length < 4 && (typeof value === "string" || typeof value === "number")) {
        const sample = String(value);
        if (!stat.samples.includes(sample)) stat.samples.push(sample);
      } else if (
        stat.samples.length < 4 &&
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value)
      ) {
        const sample = formatCellValue(value);
        if (!stat.samples.includes(sample)) stat.samples.push(sample);
      }
      if (typeof value === "number" || typeof value === "string") {
        if (stat.min === null || (value as never) < (stat.min as never)) stat.min = value;
        if (stat.max === null || (value as never) > (stat.max as never)) stat.max = value;
      }
    }
  }
  return [...stats.values()];
}

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "object") {
    const rec = value as Record<string, unknown>;
    if ("$oid" in rec) return `ObjectId('${String(rec.$oid)}')`;
    if ("$date" in rec) {
      const d = rec.$date;
      return `ISODate('${typeof d === "string" ? d : JSON.stringify(d)}')`;
    }
    if ("$numberLong" in rec) return `Long('${String(rec.$numberLong)}')`;
    if ("$numberDecimal" in rec) return `Decimal128('${String(rec.$numberDecimal)}')`;
    const compact = JSON.stringify(value) ?? "";
    return compact.length > 80 ? `${compact.slice(0, 80)}…` : compact;
  }
  return String(value);
}

/** Compass "Add to query" / "Remove from query" for a field context menu. */
export function applyFieldToQuery(currentText: string, fieldPath: string, value: unknown): string {
  let obj: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(currentText.trim() || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      obj = { ...(parsed as Record<string, unknown>) };
    }
  } catch {
    obj = {};
  }
  if (JSON.stringify(obj[fieldPath]) === JSON.stringify(value)) {
    delete obj[fieldPath];
  } else {
    obj[fieldPath] = value;
  }
  return JSON.stringify(obj, null, 2);
}

export function fieldInQueryText(currentText: string, fieldPath: string, value: unknown): boolean {
  try {
    const parsed: unknown = JSON.parse(currentText.trim() || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
    return JSON.stringify((parsed as Record<string, unknown>)[fieldPath]) === JSON.stringify(value);
  } catch {
    return false;
  }
}

/** Summary cards for the Explain tab, extracted from executionStats. */
function explainSummaryCards(raw: string): { label: string; value: string }[] {
  try {
    const root = JSON.parse(raw) as Record<string, unknown>;
    const stats = (root.executionStats ?? root) as Record<string, unknown>;
    const plan = (stats.winningPlan ?? {}) as Record<string, unknown>;
    const stages: string[] = [];
    let node: Record<string, unknown> | undefined = plan;
    while (node && stages.length < 6) {
      if (typeof node.stage === "string") stages.push(node.stage);
      const input = node.inputStage as Record<string, unknown> | undefined;
      node = input;
    }
    const firstStage = (plan.inputStage ?? plan) as Record<string, unknown>;
    const indexName =
      typeof firstStage.indexName === "string" ? firstStage.indexName : "Collection scan";
    const cards: { label: string; value: string }[] = [
      { label: "Winning plan", value: stages.length ? stages.join(" → ") : "—" },
      { label: "Index used", value: indexName },
    ];
    const num = (key: string) =>
      typeof stats[key] === "number" ? formatInt(stats[key] as number) : null;
    if (num("totalDocsExamined"))
      cards.push({ label: "Documents examined", value: num("totalDocsExamined") as string });
    if (num("totalKeysExamined"))
      cards.push({ label: "Keys examined", value: num("totalKeysExamined") as string });
    if (num("nReturned"))
      cards.push({ label: "Documents returned", value: num("nReturned") as string });
    if (typeof stats.executionTimeMillis === "number")
      cards.push({ label: "Execution time", value: `${stats.executionTimeMillis}ms` });
    return cards;
  } catch {
    return [];
  }
}

const SCHEMA_TYPE_COLORS = [
  "bg-emerald-500",
  "bg-amber-500",
  "bg-sky-500",
  "bg-violet-500",
  "bg-rose-500",
  "bg-teal-500",
];

const INSERT_TYPES = [
  "String",
  "NumberInt",
  "NumberLong",
  "Double",
  "Boolean",
  "ObjectId",
  "Date",
  "Null",
] as const;

interface MongoCollectionViewProps {
  session: SessionSafetyState;
  collectionName: string;
  dark: boolean;
  variant?: "data" | "full";
  initialSubTab?: MongoSubTab;
  onDiagnose?: () => void;
  onEditConnection?: () => void;
  onUnlockWrites?: () => void;
}

export function MongoCollectionView({
  session,
  collectionName,
  dark,
  variant = "full",
  initialSubTab = "documents",
  onDiagnose,
  onEditConnection,
  onUnlockWrites,
}: MongoCollectionViewProps) {
  const queryClient = useQueryClient();
  const readOnly = session.isReadOnly;
  const [subTab, setSubTab] = useState<MongoSubTab>(initialSubTab);
  // Data variant (collection tabs): data only until the user enters Query mode.
  const [queryMode, setQueryMode] = useState(
    variant === "data" ? initialSubTab !== "documents" : false,
  );
  const isFull = variant === "full" || queryMode;
  const effectiveSubTab: MongoSubTab = isFull ? subTab : "documents";

  // Documents state. Compass parity: the query bar defaults to the raw
  // filter editor (GUI builder stays available), and the default document
  // view is List.
  const [filterMode, setFilterMode] = useState<"builder" | "mql">("mql");
  const [rows, setRows] = useState<FilterRow[]>([
    { id: crypto.randomUUID(), field: "", op: "eq", value: "" },
  ]);
  const [mqlText, setMqlText] = useState("{}");
  const [sortText, setSortText] = useState("");
  const [projectionText, setProjectionText] = useState("");
  const [showOptions, setShowOptions] = useState(false);
  const [limit, setLimit] = useState(variant === "data" ? 100 : 25);
  const [viewMode, setViewMode] = useState<"list" | "json" | "table">("list");
  const [appliedQueryKey, setAppliedQueryKey] = useState<string | null>(null);
  const [expandSignal, setExpandSignal] = useState<{ expanded: boolean; nonce: number } | null>(
    null,
  );
  const [bulkUpdateOpen, setBulkUpdateOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkFilterText, setBulkFilterText] = useState("{}");
  const [bulkUpdateText, setBulkUpdateText] = useState('{\n  "$set": {}\n}');
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [docs, setDocs] = useState<string[]>([]);
  const [pageData, setPageData] = useState<DocumentPage | null>(null);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<UiError | string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [inspectRaw, setInspectRaw] = useState<string | null>(null);
  const [deleteRaw, setDeleteRaw] = useState<string | null>(null);
  const queryIdRef = useRef<string | null>(null);

  const statsQuery = useQuery({
    queryKey: ["mongo-stats", session.connectionId, collectionName],
    queryFn: () => commands.getCollectionStats(session.connectionId, collectionName),
    retry: false,
  });

  const buildFilterJson = useCallback((): string => {
    if (filterMode === "mql") {
      const parsed: unknown = JSON.parse(mqlText.trim() || "{}");
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error("Filter must be a JSON object");
      }
      return JSON.stringify(parsed);
    }
    return JSON.stringify(buildFilter(rows));
  }, [filterMode, mqlText, rows]);

  const filterDirty =
    filterMode === "mql"
      ? mqlText.trim() !== "{}" && mqlText.trim() !== ""
      : rows.some((r) => r.field.trim() || r.value.trim());
  const clearFilters = () => {
    if (filterMode === "mql") {
      setMqlText("{}");
    } else {
      setRows([{ id: crypto.randomUUID(), field: "", op: "eq", value: "" }]);
    }
  };
  const mqlInvalid = filterMode === "mql" && !isValidJsonObject(mqlText);
  const sortInvalid = sortText.trim() !== "" && !isValidJsonObject(sortText);
  const projectionInvalid = projectionText.trim() !== "" && !isValidJsonObject(projectionText);

  interface FindQuery {
    filterJson: string;
    sort: string;
    projection: string;
    limit: number;
  }

  const performFind = useCallback(
    async (nextPage: number, q: FindQuery) => {
      if (queryIdRef.current) void commands.cancelQuery(queryIdRef.current);
      const queryId = crypto.randomUUID();
      queryIdRef.current = queryId;
      setLoading(true);
      setError(null);
      try {
        const res = await commands.executeQuery({
          queryId,
          connectionId: session.connectionId,
          query: q.filterJson,
          collection: collectionName,
          mongoOperation: "find",
          mongoSort: q.sort.trim() || null,
          mongoProjection: q.projection.trim() || null,
          page: nextPage,
          pageSize: q.limit,
          timeoutMs: 15_000,
          destructiveConfirmed: false,
        });
        if (res.type !== "documents") throw new Error("Unexpected result type");
        setDocs(res.data.documents);
        setPageData(res.data);
        setPage(nextPage);
        setFetchedAt(Date.now());
        setAppliedQueryKey(
          JSON.stringify({
            filter: q.filterJson,
            sort: q.sort,
            projection: q.projection,
            limit: q.limit,
          }),
        );
        try {
          const countId = crypto.randomUUID();
          const countRes = await commands.executeQuery({
            queryId: countId,
            connectionId: session.connectionId,
            query: q.filterJson,
            collection: collectionName,
            mongoOperation: "countDocuments",
            mongoSort: null,
            mongoProjection: null,
            page: 0,
            pageSize: 1,
            timeoutMs: 15_000,
            destructiveConfirmed: false,
          });
          if (countRes.type === "documents") {
            const parsed = JSON.parse(countRes.data.documents[0] ?? "{}") as { count?: unknown };
            setTotal(typeof parsed.count === "number" ? parsed.count : null);
          }
        } catch {
          setTotal(null);
        }
      } catch (err) {
        setError(toUiError(err));
      } finally {
        if (queryIdRef.current === queryId) {
          queryIdRef.current = null;
          setLoading(false);
        }
      }
    },
    [collectionName, session.connectionId],
  );

  const snapshotQuery = useCallback(
    (overrides?: Partial<FindQuery>): FindQuery | null => {
      let filterJson: string;
      try {
        filterJson = overrides?.filterJson ?? buildFilterJson();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return null;
      }
      return {
        filterJson,
        sort: overrides?.sort ?? sortText,
        projection: overrides?.projection ?? projectionText,
        limit: overrides?.limit ?? limit,
      };
    },
    [buildFilterJson, limit, projectionText, sortText],
  );

  const runFind = useCallback(
    async (nextPage: number) => {
      const q = snapshotQuery();
      if (q) await performFind(nextPage, q);
    },
    [performFind, snapshotQuery],
  );

  // Compass query-bar semantics: Reset clears filter/options and re-runs;
  // editing the query after a Find marks results outdated until re-applied.
  const resetQuery = () => {
    setRows([{ id: crypto.randomUUID(), field: "", op: "eq", value: "" }]);
    setMqlText("{}");
    setSortText("");
    setProjectionText("");
    void performFind(0, { filterJson: "{}", sort: "", projection: "", limit });
  };

  const changeLimit = (next: number) => {
    const q = snapshotQuery({ limit: next });
    if (!q) return;
    setLimit(next);
    void performFind(0, q);
  };

  const currentQueryKey = useMemo(() => {
    try {
      return JSON.stringify({
        filter: buildFilterJson(),
        sort: sortText,
        projection: projectionText,
        limit,
      });
    } catch {
      return "invalid-query";
    }
  }, [buildFilterJson, limit, projectionText, sortText]);
  const queryOutdated = appliedQueryKey !== null && appliedQueryKey !== currentQueryKey;
  const queryResettable = filterDirty || sortText.trim() !== "" || projectionText.trim() !== "";

  const toggleFieldInQuery = useCallback(
    (fieldPath: string, value: unknown) => {
      const current = filterMode === "mql" ? mqlText : JSON.stringify(buildFilter(rows), null, 2);
      setFilterMode("mql");
      setMqlText(applyFieldToQuery(current, fieldPath, value));
    },
    [filterMode, mqlText, rows],
  );

  const fieldQueryActiveFor = useCallback(
    (fieldPath: string, value: unknown) => {
      const current = filterMode === "mql" ? mqlText : JSON.stringify(buildFilter(rows));
      return fieldInQueryText(current, fieldPath, value);
    },
    [filterMode, mqlText, rows],
  );

  const runFindRef = useRef(runFind);
  runFindRef.current = runFind;
  // biome-ignore lint/correctness/useExhaustiveDependencies: collection/session changes intentionally retrigger the fetch via runFindRef
  useEffect(() => {
    setDocs([]);
    setTotal(null);
    setPage(0);
    void runFindRef.current(0);
  }, [collectionName, session.connectionId]);

  const handleDocAction = useCallback(
    async (operation: string, queryText: string) => {
      setError(null);
      try {
        await commands.executeQuery({
          queryId: crypto.randomUUID(),
          connectionId: session.connectionId,
          query: queryText,
          collection: collectionName,
          mongoOperation: operation,
          mongoSort: null,
          mongoProjection: null,
          page: 0,
          pageSize: limit,
          timeoutMs: 15_000,
          destructiveConfirmed:
            operation === "deleteOne" || operation === "deleteMany" || operation === "drop",
        });
        await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
        await queryClient.invalidateQueries({
          queryKey: ["mongo-stats", session.connectionId, collectionName],
        });
        await runFind(page);
      } catch (err) {
        setError(toUiError(err));
      }
    },
    [collectionName, limit, page, queryClient, runFind, session.connectionId],
  );

  const confirmDelete = async () => {
    if (!deleteRaw) return;
    try {
      const parsed = JSON.parse(deleteRaw) as Record<string, unknown>;
      setDeleteRaw(null);
      await handleDocAction("deleteOne", JSON.stringify({ _id: parsed._id }));
    } catch {
      setDeleteRaw(null);
    }
  };

  const handleExport = async (format: ExportFormat) => {
    if (!pageData) return;
    const path = await save({
      defaultPath: `${collectionName}.${format}`,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    });
    if (!path) return;
    const result: QueryResult = { type: "documents", data: pageData };
    await commands.exportQueryResult(path, format, result);
  };

  const parsedDocs = useMemo(
    () =>
      docs.map((raw) => {
        try {
          return JSON.parse(raw) as Record<string, unknown>;
        } catch {
          return { _raw: raw } as Record<string, unknown>;
        }
      }),
    [docs],
  );

  const columns = useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    const push = (key: string) => {
      if (!seen.has(key)) {
        seen.add(key);
        ordered.push(key);
      }
    };
    for (const doc of parsedDocs) {
      if ("_id" in doc) push("_id");
    }
    for (const doc of parsedDocs) {
      for (const key of Object.keys(doc)) push(key);
    }
    return ordered;
  }, [parsedDocs]);

  const columnTypes = useMemo(() => {
    const types: Record<string, string> = {};
    for (const col of columns) {
      const doc = parsedDocs.find((d) => d[col] !== undefined && d[col] !== null);
      if (doc) types[col] = bsonTypeOf(doc[col]);
    }
    return types;
  }, [columns, parsedDocs]);

  // Documents rendered through the SQL DataGrid for a consistent table:
  // typed sortable headers, PK icon on _id, virtualization, JSON-cell inspect.
  const relationalData = useMemo((): { page: RowPage; structure: TableColumnInfo[] } => {
    const structure: TableColumnInfo[] = columns.map((col) => ({
      name: col,
      dataType: columnTypes[col] ?? "String",
      nullable: true,
      defaultValue: null,
      isPrimaryKey: col === "_id",
      isForeignKey: false,
    }));
    const rows: CellValue[][] = parsedDocs.map((doc) =>
      columns.map((col): CellValue => {
        if (!(col in doc) || doc[col] === undefined || doc[col] === null) {
          return { kind: "null" };
        }
        const value = doc[col];
        if (typeof value === "boolean") return { kind: "bool", value };
        if (typeof value === "number") {
          return Number.isInteger(value) && value >= -2147483648 && value <= 2147483647
            ? { kind: "int", value }
            : { kind: "float", value };
        }
        if (typeof value === "string") return { kind: "text", value };
        return { kind: "json", value: formatCellValue(value) };
      }),
    );
    return {
      page: {
        columns: columns.map((col) => ({
          name: col,
          dataType: columnTypes[col] ?? "String",
        })),
        rows,
        page,
        pageSize: limit,
        hasMore: pageData?.hasMore ?? false,
        elapsedMs: pageData?.elapsedMs ?? 0,
      },
      structure,
    };
  }, [columns, columnTypes, limit, page, pageData?.elapsedMs, pageData?.hasMore, parsedDocs]);

  const totalPages = total !== null ? Math.max(1, Math.ceil(total / limit)) : null;
  const stats = statsQuery.data;

  // Indexes state
  const indexesQuery = useQuery({
    queryKey: ["mongo-indexes", session.connectionId, collectionName],
    queryFn: () => commands.listIndexes(session.connectionId, collectionName),
    enabled: subTab === "indexes",
    retry: false,
  });
  const [indexDialogOpen, setIndexDialogOpen] = useState(false);
  const [idxRows, setIdxRows] = useState<{ id: string; field: string; order: string }[]>([
    { id: crypto.randomUUID(), field: "", order: "1" },
  ]);
  const [idxName, setIdxName] = useState("");
  const [idxUnique, setIdxUnique] = useState(false);
  const [idxError, setIdxError] = useState<string | null>(null);
  const [idxPending, setIdxPending] = useState(false);
  const [dropIndexTarget, setDropIndexTarget] = useState<string | null>(null);

  // Schema sample state
  const [sampleDocs, setSampleDocs] = useState<string[]>([]);
  const [schemaLoaded, setSchemaLoaded] = useState(false);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [schemaError, setSchemaError] = useState<UiError | string | null>(null);
  const loadSample = useCallback(async () => {
    setSchemaLoading(true);
    setSchemaError(null);
    try {
      const res = await commands.executeQuery({
        queryId: crypto.randomUUID(),
        connectionId: session.connectionId,
        query: "{}",
        collection: collectionName,
        mongoOperation: "find",
        mongoSort: null,
        mongoProjection: null,
        page: 0,
        pageSize: 200,
        timeoutMs: 15_000,
        destructiveConfirmed: false,
      });
      if (res.type !== "documents") throw new Error("Unexpected result type");
      setSampleDocs(res.data.documents);
      setSchemaLoaded(true);
    } catch (err) {
      setSchemaError(toUiError(err));
    } finally {
      setSchemaLoading(false);
    }
  }, [collectionName, session.connectionId]);
  useEffect(() => {
    if (subTab === "schema" && !schemaLoaded && !schemaLoading) void loadSample();
  }, [subTab, schemaLoaded, schemaLoading, loadSample]);
  const fieldStats = useMemo(
    () =>
      analyzeSchema(
        sampleDocs.map((raw) => {
          try {
            return JSON.parse(raw) as unknown;
          } catch {
            return raw;
          }
        }),
      ),
    [sampleDocs],
  );

  // Aggregation state
  const [stages, setStages] = useState<StageRow[]>([
    { id: crypto.randomUUID(), stage: "$match", value: "{}" },
  ]);
  const [aggMode, setAggMode] = useState<"builder" | "raw">("builder");
  const [aggRaw, setAggRaw] = useState('[\n  { "$match": {} }\n]');
  const [aggResult, setAggResult] = useState<DocumentPage | null>(null);
  const [aggLoading, setAggLoading] = useState(false);
  const [aggError, setAggError] = useState<UiError | string | null>(null);
  const runAggregation = async () => {
    let pipeline: unknown[];
    try {
      if (aggMode === "raw") {
        const parsed: unknown = JSON.parse(aggRaw);
        if (!Array.isArray(parsed)) throw new Error("Pipeline must be a JSON array");
        pipeline = parsed;
      } else {
        pipeline = stages.map((row) => {
          const trimmed = row.value.trim();
          let value: unknown;
          if (row.stage === "$count") {
            value = trimmed.startsWith('"') ? (JSON.parse(trimmed) as unknown) : trimmed;
          } else {
            value = trimmed ? (JSON.parse(trimmed) as unknown) : {};
          }
          return { [row.stage]: value };
        });
      }
    } catch (e) {
      setAggError(e instanceof Error ? e.message : String(e));
      return;
    }
    setAggLoading(true);
    setAggError(null);
    try {
      const res = await commands.executeQuery({
        queryId: crypto.randomUUID(),
        connectionId: session.connectionId,
        query: JSON.stringify(pipeline),
        collection: collectionName,
        mongoOperation: "aggregate",
        mongoSort: null,
        mongoProjection: null,
        page: 0,
        pageSize: 50,
        timeoutMs: 15_000,
        destructiveConfirmed: false,
      });
      if (res.type !== "documents") throw new Error("Unexpected result type");
      setAggResult(res.data);
    } catch (err) {
      setAggError(toUiError(err));
    } finally {
      setAggLoading(false);
    }
  };

  // Insert document: Compass modes — JSON (EJSON, object or array) and
  // field-by-field. (Shell-syntax parsing is not supported yet.)
  const [insertOpen, setInsertOpen] = useState(false);
  const [insertText, setInsertText] = useState("{}");
  const [insertError, setInsertError] = useState<string | null>(null);
  const [insertMode, setInsertMode] = useState<"json" | "fields">("json");
  const [insertRows, setInsertRows] = useState<
    { id: string; field: string; value: string; type: (typeof INSERT_TYPES)[number] }[]
  >([{ id: crypto.randomUUID(), field: "", value: "", type: "String" }]);

  const openInsertDocument = () => {
    setInsertText("{}");
    setInsertError(null);
    setInsertMode("json");
    setInsertRows([{ id: crypto.randomUUID(), field: "", value: "", type: "String" }]);
    setInsertOpen(true);
  };

  const buildInsertFromRows = (): Record<string, unknown> => {
    const doc: Record<string, unknown> = {};
    for (const row of insertRows) {
      const field = row.field.trim();
      if (!field) continue;
      const raw = row.value;
      switch (row.type) {
        case "String":
          doc[field] = raw;
          break;
        case "NumberInt":
          doc[field] = { $numberInt: String(Math.trunc(Number(raw)) || 0) };
          break;
        case "NumberLong":
          doc[field] = { $numberLong: raw.trim() || "0" };
          break;
        case "Double":
          doc[field] = { $numberDouble: raw.trim() || "0" };
          break;
        case "Boolean":
          doc[field] = raw.trim().toLowerCase() === "true";
          break;
        case "ObjectId":
          doc[field] = { $oid: raw.trim() };
          break;
        case "Date":
          doc[field] = { $date: raw.trim() };
          break;
        case "Null":
          doc[field] = null;
          break;
      }
    }
    if (Object.keys(doc).length === 0) throw new Error("Add at least one field.");
    return doc;
  };

  const handleInsertDocument = async () => {
    try {
      if (insertMode === "fields") {
        const doc = buildInsertFromRows();
        setInsertOpen(false);
        await handleDocAction("insertOne", JSON.stringify(doc));
        return;
      }
      const parsed: unknown = JSON.parse(insertText);
      if (Array.isArray(parsed)) {
        if (
          parsed.length === 0 ||
          parsed.some((d) => !d || typeof d !== "object" || Array.isArray(d))
        ) {
          throw new Error("Array must contain JSON objects.");
        }
        setInsertOpen(false);
        await handleDocAction("insertMany", insertText);
        return;
      }
      if (typeof parsed !== "object" || parsed === null) {
        throw new Error("Document must be a JSON object");
      }
    } catch (e) {
      setInsertError(e instanceof Error ? e.message : String(e));
      return;
    }
    setInsertOpen(false);
    await handleDocAction("insertOne", insertText);
  };

  // Bulk update / delete against the current query filter (Compass "Bulk").
  const openBulkDialog = (kind: "update" | "delete") => {
    try {
      const parsed: unknown = JSON.parse(buildFilterJson());
      setBulkFilterText(JSON.stringify(parsed, null, 2));
      setBulkError(null);
      if (kind === "update") setBulkUpdateOpen(true);
      else setBulkDeleteOpen(true);
    } catch (e) {
      setBulkError(e instanceof Error ? e.message : String(e));
      if (kind === "update") setBulkUpdateOpen(true);
      else setBulkDeleteOpen(true);
    }
  };

  const submitBulkUpdate = async () => {
    try {
      const filter: unknown = JSON.parse(bulkFilterText);
      const update: unknown = JSON.parse(bulkUpdateText);
      if (!update || typeof update !== "object" || Array.isArray(update)) {
        throw new Error('Update must be a JSON object, e.g. { "$set": { ... } }.');
      }
      setBulkUpdateOpen(false);
      await handleDocAction("updateMany", JSON.stringify({ filter, update }));
    } catch (e) {
      setBulkError(e instanceof Error ? e.message : String(e));
    }
  };

  const submitBulkDelete = async () => {
    try {
      const filter: unknown = JSON.parse(bulkFilterText);
      setBulkDeleteOpen(false);
      await handleDocAction("deleteMany", JSON.stringify({ filter }));
    } catch (e) {
      setBulkError(e instanceof Error ? e.message : String(e));
    }
  };

  // Explain state
  const [explainFilter, setExplainFilter] = useState("{}");
  const [explainSort, setExplainSort] = useState("");
  const [explainProj, setExplainProj] = useState("");
  const [explainResult, setExplainResult] = useState<string | null>(null);
  const [explainLoading, setExplainLoading] = useState(false);
  const [explainError, setExplainError] = useState<UiError | string | null>(null);
  const runExplain = async () => {
    setExplainLoading(true);
    setExplainError(null);
    try {
      const plan = await commands.explainFind(
        session.connectionId,
        collectionName,
        explainFilter,
        explainSort.trim() || null,
        explainProj.trim() || null,
      );
      setExplainResult(plan);
    } catch (err) {
      setExplainError(toUiError(err));
    } finally {
      setExplainLoading(false);
    }
  };

  return (
    <div className="h-full w-full flex flex-col min-h-0 overflow-hidden">
      {isFull && (
        <div className="shrink-0 px-4 pt-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="font-mono text-base font-semibold">{collectionName}</h2>
            {stats && (
              <>
                <Badge variant="secondary">{formatInt(stats.documentCount)} documents</Badge>
                <Badge variant="outline">{formatBytes(stats.storageSize)} on disk</Badge>
                <Badge variant="outline">{formatInt(stats.indexCount)} indexes</Badge>
                {stats.capped && <Badge variant="warning">Capped</Badge>}
              </>
            )}
          </div>
          {/* Compass collection tabs live under the title, not in the footer. */}
          <div
            className="mt-2 flex items-center gap-1 border-b border-border"
            role="tablist"
            aria-label="Collection"
          >
            {(
              [
                ["documents", "Documents"],
                ["indexes", "Indexes"],
                ["schema", "Schema"],
                ["aggregation", "Aggregation"],
                ["explain", "Explain Plan"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={subTab === value}
                onClick={() => setSubTab(value)}
                className={`-mb-px border-b-2 px-3 py-2 text-sm ${
                  subTab === value
                    ? "border-primary font-medium text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex-1 min-h-0 flex flex-col">
        {effectiveSubTab === "documents" && (
          <div className="flex-1 min-h-0 flex flex-col">
            {isFull && (
              <div className="shrink-0 border-b border-border bg-muted/20 px-4 py-3">
                <div className="space-y-2.5">
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2">
                      <ButtonGroup aria-label="Filter mode">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className={`px-2.5 ${filterMode === "builder" ? "bg-primary text-primary-foreground hover:bg-primary/90" : ""}`}
                          aria-pressed={filterMode === "builder"}
                          onClick={() => setFilterMode("builder")}
                        >
                          Builder
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className={`px-2.5 font-mono text-xs ${filterMode === "mql" ? "bg-primary text-primary-foreground hover:bg-primary/90" : ""}`}
                          aria-pressed={filterMode === "mql"}
                          onClick={() => setFilterMode("mql")}
                        >
                          {"{ }"} MQL
                        </Button>
                      </ButtonGroup>
                      {variant === "data" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="ml-auto px-2 text-xs text-muted-foreground hover:text-foreground"
                          onClick={() => setQueryMode(false)}
                        >
                          Data view
                        </Button>
                      )}
                      {filterDirty && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className={`px-2 text-xs ${variant === "data" ? "" : "ml-auto"}`}
                          onClick={() => {
                            clearFilters();
                            setSortText("");
                            setProjectionText("");
                          }}
                        >
                          Clear
                        </Button>
                      )}
                    </div>

                    {filterMode === "builder" ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {rows.map((row) => (
                          <div key={row.id} className="flex items-center gap-2">
                            <Input
                              value={row.field}
                              onChange={(e) =>
                                setRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id ? { ...r, field: e.target.value } : r,
                                  ),
                                )
                              }
                              placeholder="field"
                              className="h-8 w-44 font-mono text-xs"
                              aria-label="Filter field"
                            />
                            <Select
                              value={row.op}
                              onValueChange={(op) =>
                                setRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id ? { ...r, op: op as FilterOp } : r,
                                  ),
                                )
                              }
                            >
                              <SelectTrigger
                                size="sm"
                                className="h-8 w-32 text-xs"
                                aria-label="Filter operator"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {FILTER_OPS.map((op) => (
                                  <SelectItem
                                    key={op.value}
                                    value={op.value}
                                    className="text-xs font-mono"
                                  >
                                    {op.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <Input
                              value={row.value}
                              onChange={(e) =>
                                setRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id ? { ...r, value: e.target.value } : r,
                                  ),
                                )
                              }
                              placeholder={row.op === "exists" ? "true / false" : "value"}
                              className="h-8 w-64 max-w-full font-mono text-xs"
                              aria-label="Filter value"
                              onKeyDown={(e) => {
                                if (e.key === "Enter") void runFind(0);
                              }}
                            />
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  type="button"
                                  size="icon-sm"
                                  variant="ghost"
                                  className="shrink-0 text-muted-foreground"
                                  aria-label="Remove filter row"
                                  onClick={() =>
                                    setRows((prev) =>
                                      prev.length > 1 ? prev.filter((r) => r.id !== row.id) : prev,
                                    )
                                  }
                                >
                                  <X />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>Remove filter</TooltipContent>
                            </Tooltip>
                          </div>
                        ))}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="px-2 text-xs"
                          onClick={() =>
                            setRows((prev) => [
                              ...prev,
                              { id: crypto.randomUUID(), field: "", op: "eq", value: "" },
                            ])
                          }
                        >
                          Add filter
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <div
                          className={`h-[76px] overflow-hidden rounded-md border ${mqlInvalid ? "border-destructive" : "border-input"}`}
                        >
                          <Suspense
                            fallback={
                              <p className="p-3 text-xs text-muted-foreground">Loading editor…</p>
                            }
                          >
                            <LazyDocumentEditor
                              value={mqlText}
                              onChange={setMqlText}
                              dark={dark}
                              ariaLabel="Filter document (MQL)"
                            />
                          </Suspense>
                        </div>
                        {mqlInvalid && (
                          <p role="alert" className="text-xs text-destructive">
                            Filter must be a valid JSON object.
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {showOptions && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <div className="flex items-center gap-2">
                        <Label
                          htmlFor="mongo-sort"
                          className="shrink-0 text-xs text-muted-foreground"
                        >
                          Sort
                        </Label>
                        <Input
                          id="mongo-sort"
                          value={sortText}
                          onChange={(e) => setSortText(e.target.value)}
                          placeholder='{"price": -1}'
                          className="h-8 w-44 font-mono text-xs"
                          aria-invalid={sortInvalid}
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <Label
                          htmlFor="mongo-project"
                          className="shrink-0 text-xs text-muted-foreground"
                        >
                          Project
                        </Label>
                        <Input
                          id="mongo-project"
                          value={projectionText}
                          onChange={(e) => setProjectionText(e.target.value)}
                          placeholder='{"name": 1, "_id": 0}'
                          className="h-8 w-56 font-mono text-xs"
                          aria-invalid={projectionInvalid}
                        />
                      </div>
                    </div>
                  )}
                  {(sortInvalid || projectionInvalid) && (
                    <p role="alert" className="text-xs text-destructive">
                      Sort and Projection must be valid JSON objects.
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={loading}
                      onClick={() => void runFind(0)}
                    >
                      Find
                    </Button>
                    {queryResettable && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="px-2 text-muted-foreground hover:text-foreground"
                        onClick={resetQuery}
                      >
                        Reset
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="px-2 text-muted-foreground hover:text-foreground"
                      onClick={() => setShowOptions((prev) => !prev)}
                      aria-expanded={showOptions}
                    >
                      <ChevronDown
                        className={`size-3.5 transition-transform ${showOptions ? "" : "-rotate-90"}`}
                      />
                      Options
                    </Button>
                    <span className="text-xs text-muted-foreground">
                      {loading ? "Running…" : fetchedAt ? `${pageData?.elapsedMs ?? 0}ms` : ""}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Compass CrudToolbar row: Add data / Bulk / Export on the left;
                per-page, count, refresh, prev/next, Output Options and the
                List/E-JSON/Table view switcher on the right. */}
            <div className="shrink-0 flex flex-wrap items-center gap-2 px-4 py-2">
              <div className="flex items-center gap-2">
                {!isFull && variant === "data" && (
                  <Button
                    type="button"
                    size="sm"
                    className="px-2.5"
                    onClick={() => setQueryMode(true)}
                  >
                    Query
                  </Button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" size="sm" className="px-2.5" disabled={readOnly}>
                      Add data
                      <ChevronDown className="size-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem onSelect={openInsertDocument}>
                      Insert document…
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="px-2.5"
                      disabled={readOnly}
                      aria-label="Bulk actions"
                    >
                      Bulk
                      <ChevronDown className="size-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem onSelect={() => openBulkDialog("update")}>
                      Bulk update documents
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => openBulkDialog("delete")}>
                      Bulk delete documents
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="px-2.5"
                      disabled={!pageData || docs.length === 0}
                      aria-label="Export data"
                    >
                      Export
                      <ChevronDown className="size-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem onSelect={() => void handleExport("json")}>
                      Export current page as JSON
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <div className="ml-auto flex items-center gap-1.5">
                <Select
                  value={String(limit)}
                  onValueChange={(v) => changeLimit(Number(v))}
                  disabled={loading}
                >
                  <SelectTrigger size="sm" aria-label="Documents per page" className="w-[70px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[25, 50, 75, 100].map((n) => (
                      <SelectItem key={n} value={String(n)} className="text-xs">
                        {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                  {docs.length === 0 ? 0 : page * limit + 1} – {page * limit + docs.length} of{" "}
                  {total !== null ? (
                    formatInt(total)
                  ) : (
                    <span
                      className="underline decoration-dotted underline-offset-2"
                      title="The count is not available for this query."
                    >
                      N/A
                    </span>
                  )}
                </span>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      className="text-foreground/80"
                      aria-label="Refresh documents"
                      disabled={loading}
                      onClick={() => void runFind(page)}
                    >
                      <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Refresh documents</TooltipContent>
                </Tooltip>
                <ButtonGroup aria-label="Pagination">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="outline"
                        aria-label="Previous page"
                        disabled={loading || page === 0}
                        onClick={() => void runFind(page - 1)}
                      >
                        <ChevronLeft />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Previous page</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="outline"
                        aria-label="Next page"
                        disabled={loading || !(pageData?.hasMore ?? false)}
                        onClick={() => void runFind(page + 1)}
                      >
                        <ChevronRight />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Next page</TooltipContent>
                  </Tooltip>
                </ButtonGroup>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            className="text-foreground/80"
                            aria-label="Output Options"
                            disabled={viewMode === "table" || docs.length === 0}
                          >
                            <ChevronsUpDown />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() => setExpandSignal({ expanded: true, nonce: Date.now() })}
                          >
                            Expand all documents
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => setExpandSignal({ expanded: false, nonce: Date.now() })}
                          >
                            Collapse all documents
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>Output options</TooltipContent>
                </Tooltip>
                <ButtonGroup aria-label="View">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="outline"
                        aria-label="Document list view"
                        aria-pressed={viewMode === "list"}
                        onClick={() => setViewMode("list")}
                        className={`${viewMode === "list" ? "bg-primary text-primary-foreground hover:bg-primary/90" : "text-foreground/80 [&_svg]:stroke-[2.5]"}`}
                      >
                        <List className="size-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Document list view</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="outline"
                        aria-label="E-JSON view"
                        aria-pressed={viewMode === "json"}
                        onClick={() => setViewMode("json")}
                        className={`${viewMode === "json" ? "bg-primary text-primary-foreground hover:bg-primary/90" : "text-foreground/80 [&_svg]:stroke-[2.5]"}`}
                      >
                        <Braces className="size-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>E-JSON view</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="outline"
                        aria-label="Table view"
                        aria-pressed={viewMode === "table"}
                        onClick={() => setViewMode("table")}
                        className={`${viewMode === "table" ? "bg-primary text-primary-foreground hover:bg-primary/90" : "text-foreground/80 [&_svg]:stroke-[2.5]"}`}
                      >
                        <Table2 className="size-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Table view</TooltipContent>
                  </Tooltip>
                </ButtonGroup>
              </div>
            </div>
            {isFull && queryOutdated && !loading && (
              <p
                role="status"
                className="shrink-0 mx-4 mb-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-muted-foreground"
              >
                The content is outdated and no longer in sync with the current query. Press
                &ldquo;Find&rdquo; again to see the results for the current query.
              </p>
            )}

            <div className="flex-1 min-h-0 flex flex-col">
              {error && (
                <div className="px-4 pt-3">
                  <ErrorAlert
                    error={error}
                    onRetry={() => void runFind(page)}
                    onDiagnose={onDiagnose}
                    onEditConnection={onEditConnection}
                    onUnlockWrites={onUnlockWrites}
                  />
                </div>
              )}
              {loading && docs.length === 0 ? (
                <div
                  className="space-y-2 px-4 py-3"
                  role="status"
                  aria-busy="true"
                  aria-label="Loading documents"
                >
                  {["a", "b", "c"].map((k) => (
                    <Skeleton key={k} className="h-28 w-full" />
                  ))}
                </div>
              ) : viewMode === "list" ? (
                <div className="flex-1 min-h-0 px-4 py-3">
                  <DocumentList
                    className="h-full px-1 py-1"
                    data={{
                      documents: docs,
                      page,
                      pageSize: limit,
                      hasMore: pageData?.hasMore ?? false,
                      elapsedMs: pageData?.elapsedMs ?? 0,
                    }}
                    readOnly={readOnly}
                    dark={dark}
                    expandAllSignal={expandSignal}
                    onFieldQuery={toggleFieldInQuery}
                    fieldQueryActive={fieldQueryActiveFor}
                    onMongoDocumentAction={(operation, queryText) =>
                      void handleDocAction(operation, queryText)
                    }
                  />
                </div>
              ) : viewMode === "json" ? (
                <div className="flex-1 min-h-0 px-4 py-3">
                  <DocumentJsonList documents={docs} className="h-full px-1 py-1" />
                </div>
              ) : docs.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-10 text-muted-foreground">
                  <Braces className="size-6 opacity-50" />
                  <p className="text-xs">0 documents matched.</p>
                </div>
              ) : (
                <div className="flex-1 min-h-0 px-4 py-3">
                  <div className="h-full overflow-hidden rounded-md border border-border">
                    <DataGrid
                      data={relationalData.page}
                      structure={relationalData.structure}
                      isReadOnly={readOnly}
                      canInlineEdit={false}
                      onInspectJson={(title) => {
                        const match = /\(row (\d+)\)$/.exec(title);
                        const idx = match ? Number(match[1]) - 1 : -1;
                        const raw = idx >= 0 ? docs[idx] : undefined;
                        if (raw) setInspectRaw(raw);
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {effectiveSubTab === "indexes" && (
          <div className="flex-1 min-h-0 flex flex-col px-4 pt-3">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                {indexesQuery.data ? `${indexesQuery.data.length} indexes` : ""}
              </p>
              <Button
                type="button"
                size="sm"
                disabled={readOnly}
                onClick={() => {
                  setIdxError(null);
                  setIdxRows([{ id: crypto.randomUUID(), field: "", order: "1" }]);
                  setIndexDialogOpen(true);
                }}
              >
                Create Index
              </Button>
            </div>
            <ErrorAlert
              error={indexesQuery.isError ? indexesQuery.error : null}
              onRetry={() => void indexesQuery.refetch()}
            />
            <div className="mt-3 flex-1 min-h-0 overflow-auto rounded-md border border-border">
              {indexesQuery.isLoading ? (
                <div
                  className="space-y-2 p-3"
                  role="status"
                  aria-busy="true"
                  aria-label="Loading indexes"
                >
                  {["a", "b", "c"].map((k) => (
                    <Skeleton key={k} className="h-10 w-full" />
                  ))}
                </div>
              ) : (indexesQuery.data ?? []).length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-10 text-muted-foreground">
                  <Database className="size-6 opacity-50" />
                  <p className="text-xs">No indexes.</p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Keys</TableHead>
                      <TableHead>Unique</TableHead>
                      <TableHead>Size</TableHead>
                      <TableHead>Accesses</TableHead>
                      <TableHead>Last accessed</TableHead>
                      <TableHead className="w-16 text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(indexesQuery.data ?? []).map((index) => (
                      <TableRow key={index.name}>
                        <TableCell className="font-mono text-xs">{index.name}</TableCell>
                        <TableCell className="font-mono text-xs">
                          {index.keys.map((k) => `${k.field}: ${k.order}`).join(", ")}
                        </TableCell>
                        <TableCell className="text-xs">{index.unique ? "Yes" : "No"}</TableCell>
                        <TableCell className="text-xs">
                          {index.sizeBytes === null ? "—" : formatBytes(index.sizeBytes)}
                        </TableCell>
                        <TableCell className="text-xs">
                          {index.accesses === null ? "—" : formatInt(index.accesses)}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {index.lastAccessedAt ?? "—"}
                        </TableCell>
                        <TableCell className="text-right">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                size="icon-sm"
                                variant="ghost"
                                className="text-destructive hover:text-destructive"
                                aria-label={`Drop index ${index.name}`}
                                disabled={readOnly || index.name === "_id_"}
                                onClick={() => setDropIndexTarget(index.name)}
                              >
                                <Trash2 />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Drop index</TooltipContent>
                          </Tooltip>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          </div>
        )}

        {effectiveSubTab === "schema" && (
          <div className="flex-1 min-h-0 flex flex-col px-4 pt-3">
            <ErrorAlert error={schemaError} onRetry={() => void loadSample()} />
            {schemaLoading ? (
              <div
                className="space-y-2"
                role="status"
                aria-busy="true"
                aria-label="Sampling documents"
              >
                {["a", "b", "c", "d", "e"].map((k) => (
                  <Skeleton key={k} className="h-9 w-full" />
                ))}
              </div>
            ) : fieldStats.length === 0 && schemaLoaded ? (
              <p className="p-4 text-xs text-muted-foreground">No documents to analyze.</p>
            ) : (
              <>
                <div className="flex shrink-0 items-center justify-between pb-2">
                  <p className="text-xs text-muted-foreground">
                    {fieldStats.length} fields analyzed from {sampleDocs.length} sampled documents
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="px-2.5"
                    disabled={schemaLoading}
                    onClick={() => {
                      setSchemaLoaded(false);
                      void loadSample();
                    }}
                  >
                    Refresh analysis
                  </Button>
                </div>
                <div className="flex-1 min-h-0 overflow-auto rounded-md border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Field</TableHead>
                        <TableHead className="w-52">% of documents</TableHead>
                        <TableHead className="w-56">Types</TableHead>
                        <TableHead>Sample values</TableHead>
                        <TableHead>Min</TableHead>
                        <TableHead>Max</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {fieldStats.map((field) => {
                        const pct = sampleDocs.length
                          ? Math.round((field.present / sampleDocs.length) * 100)
                          : 0;
                        return (
                          <TableRow key={field.path}>
                            <TableCell className="font-mono text-xs">{field.path}</TableCell>
                            <TableCell>
                              <div className="flex items-center gap-2">
                                <Progress value={pct} className="h-1.5 w-24 shrink-0" />
                                <span className="text-xs text-muted-foreground">{pct}%</span>
                              </div>
                            </TableCell>
                            <TableCell className="text-xs">
                              <div
                                className="flex h-2.5 w-44 overflow-hidden rounded-full bg-muted"
                                title={[...field.types.entries()]
                                  .map(
                                    ([type, count]) =>
                                      `${type} ${Math.round((count / field.present) * 100)}%`,
                                  )
                                  .join(" · ")}
                              >
                                {[...field.types.entries()]
                                  .sort((a, b) => b[1] - a[1])
                                  .map(([type, count], i) => (
                                    <span
                                      key={type}
                                      className={SCHEMA_TYPE_COLORS[i % SCHEMA_TYPE_COLORS.length]}
                                      style={{
                                        width: `${Math.round((count / field.present) * 100)}%`,
                                      }}
                                    />
                                  ))}
                              </div>
                              <span className="mt-1 block text-muted-foreground">
                                {[...field.types.entries()]
                                  .sort((a, b) => b[1] - a[1])
                                  .slice(0, 2)
                                  .map(
                                    ([type, count]) =>
                                      `${type} ${Math.round((count / field.present) * 100)}%`,
                                  )
                                  .join(" · ")}
                              </span>
                            </TableCell>
                            <TableCell
                              className="max-w-56 truncate font-mono text-xs"
                              title={field.samples.join(" · ")}
                            >
                              {field.samples.length ? field.samples.join(" · ") : "—"}
                            </TableCell>
                            <TableCell
                              className="max-w-40 truncate font-mono text-xs"
                              title={field.min === null ? undefined : String(field.min)}
                            >
                              {field.min === null ? "—" : String(field.min)}
                            </TableCell>
                            <TableCell
                              className="max-w-40 truncate font-mono text-xs"
                              title={field.max === null ? undefined : String(field.max)}
                            >
                              {field.max === null ? "—" : String(field.max)}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
                <p className="shrink-0 py-2 text-xs text-muted-foreground">
                  Based on {sampleDocs.length} sampled documents (top-level and nested fields, up to
                  2 levels).
                </p>
              </>
            )}
          </div>
        )}

        {effectiveSubTab === "aggregation" && (
          <div className="flex-1 min-h-0 flex flex-col px-4 pt-3">
            <div className="shrink-0 space-y-2">
              <div className="flex items-center gap-2">
                <ButtonGroup aria-label="Aggregation mode">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className={`px-2.5 ${aggMode === "builder" ? "bg-primary text-primary-foreground hover:bg-primary/90" : ""}`}
                    aria-pressed={aggMode === "builder"}
                    onClick={() => setAggMode("builder")}
                  >
                    Builder
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className={`px-2.5 font-mono text-xs ${aggMode === "raw" ? "bg-primary text-primary-foreground hover:bg-primary/90" : ""}`}
                    aria-pressed={aggMode === "raw"}
                    onClick={() => setAggMode("raw")}
                  >
                    {"[ ]"} Raw
                  </Button>
                </ButtonGroup>
                <Button
                  type="button"
                  size="sm"
                  disabled={aggLoading}
                  onClick={() => void runAggregation()}
                >
                  Run Pipeline
                </Button>
              </div>
              <ErrorAlert error={aggError} onRetry={() => void runAggregation()} />
              {aggMode === "builder" ? (
                <div className="space-y-2">
                  {stages.map((row, idx) => (
                    <div key={row.id} className="flex items-center gap-2">
                      <Select
                        value={row.stage}
                        onValueChange={(stage) =>
                          setStages((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, stage } : r)),
                          )
                        }
                      >
                        <SelectTrigger
                          size="sm"
                          className="h-8 w-36 font-mono text-xs"
                          aria-label="Aggregation stage"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {AGG_STAGES.map((stage) => (
                            <SelectItem key={stage} value={stage} className="font-mono text-xs">
                              {stage}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Textarea
                        value={row.value}
                        onChange={(e) =>
                          setStages((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? { ...r, value: e.target.value } : r,
                            ),
                          )
                        }
                        rows={2}
                        placeholder={row.stage === "$count" ? "total" : "{}"}
                        className="min-h-8 flex-1 font-mono text-xs"
                        aria-label="Stage value (JSON)"
                      />
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            className="text-foreground/80"
                            aria-label="Move stage up"
                            disabled={idx === 0}
                            onClick={() =>
                              setStages((prev) => {
                                const next = [...prev];
                                const cur = next[idx];
                                const other = next[idx - 1];
                                if (!cur || !other) return prev;
                                next[idx - 1] = cur;
                                next[idx] = other;
                                return next;
                              })
                            }
                          >
                            <ArrowUp />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Move stage up</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            className="text-foreground/80"
                            aria-label="Move stage down"
                            disabled={idx === stages.length - 1}
                            onClick={() =>
                              setStages((prev) => {
                                const next = [...prev];
                                const cur = next[idx];
                                const other = next[idx + 1];
                                if (!cur || !other) return prev;
                                next[idx] = other;
                                next[idx + 1] = cur;
                                return next;
                              })
                            }
                          >
                            <ArrowDown />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Move stage down</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            className="text-muted-foreground"
                            aria-label="Remove stage"
                            disabled={stages.length <= 1}
                            onClick={() => setStages((prev) => prev.filter((r) => r.id !== row.id))}
                          >
                            <X />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Remove stage</TooltipContent>
                      </Tooltip>
                    </div>
                  ))}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="px-2 text-xs"
                    onClick={() =>
                      setStages((prev) => [
                        ...prev,
                        { id: crypto.randomUUID(), stage: "$match", value: "{}" },
                      ])
                    }
                  >
                    Add stage
                  </Button>
                </div>
              ) : (
                <div className="h-40 overflow-hidden rounded-md border border-input">
                  <Suspense
                    fallback={<p className="p-3 text-xs text-muted-foreground">Loading editor…</p>}
                  >
                    <LazyDocumentEditor
                      value={aggRaw}
                      onChange={setAggRaw}
                      dark={dark}
                      ariaLabel="Aggregation pipeline (JSON array)"
                    />
                  </Suspense>
                </div>
              )}
            </div>
            <div className="mt-3 flex-1 min-h-0 overflow-auto rounded-md border border-border">
              {aggLoading ? (
                <p className="p-4 text-xs text-muted-foreground">Running pipeline…</p>
              ) : aggResult ? (
                <DocumentList data={aggResult} readOnly />
              ) : (
                <p className="p-4 text-xs text-muted-foreground">
                  Run the pipeline to see output. Output is read-only.
                </p>
              )}
            </div>
          </div>
        )}

        {effectiveSubTab === "explain" && (
          <div className="flex-1 min-h-0 flex flex-col px-4 pt-3">
            <div className="shrink-0 grid grid-cols-1 lg:grid-cols-3 gap-3">
              <div className="space-y-1 lg:col-span-1">
                <Label htmlFor="explain-filter" className="text-xs">
                  Filter
                </Label>
                <Input
                  id="explain-filter"
                  value={explainFilter}
                  onChange={(e) => setExplainFilter(e.target.value)}
                  className="h-8 font-mono text-xs"
                  placeholder="{}"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="explain-sort" className="text-xs">
                  Sort
                </Label>
                <Input
                  id="explain-sort"
                  value={explainSort}
                  onChange={(e) => setExplainSort(e.target.value)}
                  className="h-8 font-mono text-xs"
                  placeholder='{"price": -1}'
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="explain-proj" className="text-xs">
                  Projection
                </Label>
                <Input
                  id="explain-proj"
                  value={explainProj}
                  onChange={(e) => setExplainProj(e.target.value)}
                  className="h-8 font-mono text-xs"
                  placeholder='{"name": 1}'
                />
              </div>
            </div>
            <div className="shrink-0 pt-3 flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={explainLoading}
                onClick={() => void runExplain()}
              >
                Run Explain
              </Button>
              <span className="text-xs text-muted-foreground">executionStats verbosity</span>
            </div>
            <ErrorAlert error={explainError} onRetry={() => void runExplain()} className="mt-3" />
            <div className="mt-3 flex-1 min-h-0 overflow-auto rounded-md border border-border">
              {explainLoading ? (
                <p className="p-4 text-xs text-muted-foreground">Running explain…</p>
              ) : explainResult ? (
                <div className="space-y-3 p-3">
                  {explainSummaryCards(explainResult).length > 0 && (
                    <div className="grid grid-cols-2 gap-2 lg:grid-cols-3 xl:grid-cols-6">
                      {explainSummaryCards(explainResult).map((card) => (
                        <div
                          key={card.label}
                          className="rounded-md border border-border bg-muted/30 px-3 py-2"
                        >
                          <p className="text-[11px] tracking-wide text-muted-foreground uppercase">
                            {card.label}
                          </p>
                          <p
                            className="mt-0.5 truncate font-mono text-sm font-medium"
                            title={card.value}
                          >
                            {card.value}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                  <JsonInspector rawJson={explainResult} title="Execution plan" readOnly />
                </div>
              ) : (
                <p className="p-4 text-xs text-muted-foreground">
                  Run explain to inspect the execution plan.
                </p>
              )}
            </div>
          </div>
        )}

        {/* Bottom status/navigation bar — mirrors the SQL table layout footer. */}
        <div className="shrink-0 flex h-11 items-center gap-3 border-t border-border px-4">
          <div className="flex min-w-0 items-center gap-3 text-xs text-muted-foreground">
            <span className="truncate font-mono">{collectionName}</span>
            {effectiveSubTab === "documents" && (
              <>
                <span>
                  Page {page + 1}
                  {totalPages !== null ? ` of ${totalPages}` : ""}
                </span>
                <span className="tabular-nums">{pageData?.elapsedMs ?? 0}ms</span>
              </>
            )}
            {effectiveSubTab === "indexes" && indexesQuery.data && (
              <span>{indexesQuery.data.length} indexes</span>
            )}
            {effectiveSubTab === "schema" && schemaLoaded && (
              <span>Sampled {sampleDocs.length} documents</span>
            )}
            {effectiveSubTab === "aggregation" && aggResult && (
              <span>{aggResult.documents.length} results</span>
            )}
            {effectiveSubTab === "explain" && <span>executionStats</span>}
          </div>
        </div>
      </div>

      <Dialog open={insertOpen} onOpenChange={setInsertOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Insert Document</DialogTitle>
            <DialogDescription>
              Insert a new document into{" "}
              <span className="font-mono font-semibold">{collectionName}</span>.
            </DialogDescription>
          </DialogHeader>
          <ButtonGroup aria-label="Insert mode">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={`px-2.5 font-mono text-xs ${insertMode === "json" ? "bg-primary text-primary-foreground hover:bg-primary/90" : ""}`}
              aria-pressed={insertMode === "json"}
              onClick={() => setInsertMode("json")}
            >
              {"{}"} JSON
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={`px-2.5 ${insertMode === "fields" ? "bg-primary text-primary-foreground hover:bg-primary/90" : ""}`}
              aria-pressed={insertMode === "fields"}
              onClick={() => setInsertMode("fields")}
            >
              Field-by-field
            </Button>
          </ButtonGroup>
          {insertMode === "json" ? (
            <>
              <p className="text-xs text-muted-foreground">
                Extended JSON. Paste a single document or an array to insert many.
              </p>
              <div className="h-80 overflow-hidden rounded-md border border-input">
                <Suspense
                  fallback={<p className="p-4 text-sm text-muted-foreground">Loading editor…</p>}
                >
                  <LazyDocumentEditor
                    value={insertText}
                    onChange={setInsertText}
                    dark={dark}
                    ariaLabel="New document JSON"
                  />
                </Suspense>
              </div>
            </>
          ) : (
            <div className="space-y-2">
              {insertRows.map((row) => (
                <div key={row.id} className="flex items-center gap-2">
                  <Input
                    value={row.field}
                    onChange={(e) =>
                      setInsertRows((prev) =>
                        prev.map((r) => (r.id === row.id ? { ...r, field: e.target.value } : r)),
                      )
                    }
                    placeholder="field"
                    aria-label="Insert field name"
                    className="h-8 w-44 font-mono text-xs"
                  />
                  <Input
                    value={row.value}
                    onChange={(e) =>
                      setInsertRows((prev) =>
                        prev.map((r) => (r.id === row.id ? { ...r, value: e.target.value } : r)),
                      )
                    }
                    placeholder="value"
                    aria-label="Insert field value"
                    className="h-8 flex-1 font-mono text-xs"
                  />
                  <Select
                    value={row.type}
                    onValueChange={(type) =>
                      setInsertRows((prev) =>
                        prev.map((r) =>
                          r.id === row.id
                            ? { ...r, type: type as (typeof INSERT_TYPES)[number] }
                            : r,
                        ),
                      )
                    }
                  >
                    <SelectTrigger
                      size="sm"
                      aria-label="Insert field type"
                      className="h-8 w-32 text-xs font-mono"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {INSERT_TYPES.map((t) => (
                        <SelectItem key={t} value={t} className="font-mono text-xs">
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        className="shrink-0 text-muted-foreground"
                        aria-label="Remove insert field"
                        disabled={insertRows.length <= 1}
                        onClick={() => setInsertRows((prev) => prev.filter((r) => r.id !== row.id))}
                      >
                        <X />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Remove field</TooltipContent>
                  </Tooltip>
                </div>
              ))}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="px-2 text-xs"
                onClick={() =>
                  setInsertRows((prev) => [
                    ...prev,
                    { id: crypto.randomUUID(), field: "", value: "", type: "String" },
                  ])
                }
              >
                Add field
              </Button>
            </div>
          )}
          {insertError && (
            <p role="alert" className="text-sm text-destructive">
              {insertError}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setInsertOpen(false)}>
              Cancel
            </Button>
            <Button disabled={readOnly} onClick={() => void handleInsertDocument()}>
              Insert Document
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkUpdateOpen} onOpenChange={setBulkUpdateOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Update Documents</DialogTitle>
            <DialogDescription>
              Applies to {total !== null ? formatInt(total) : "matching"} documents in{" "}
              <span className="font-mono font-semibold">{collectionName}</span> for the current
              filter.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Filter</Label>
            <pre className="max-h-28 overflow-auto rounded-md border border-border bg-muted/40 px-3 py-2 font-mono text-xs">
              {bulkFilterText}
            </pre>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Update</Label>
            <div className="h-44 overflow-hidden rounded-md border border-input">
              <Suspense
                fallback={<p className="p-4 text-sm text-muted-foreground">Loading editor…</p>}
              >
                <LazyDocumentEditor
                  value={bulkUpdateText}
                  onChange={setBulkUpdateText}
                  dark={dark}
                  ariaLabel="Bulk update document"
                />
              </Suspense>
            </div>
          </div>
          {bulkError && (
            <p role="alert" className="text-sm text-destructive">
              {bulkError}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setBulkUpdateOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={readOnly || bulkError !== null}
              onClick={() => void submitBulkUpdate()}
            >
              Update Documents
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete matching documents?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes {total !== null ? formatInt(total) : "all matching"}{" "}
              documents matching the current filter in{" "}
              <span className="font-mono font-semibold">{collectionName}</span>. This cannot be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <pre className="max-h-28 overflow-auto rounded-md border border-border bg-muted/40 px-3 py-2 font-mono text-xs">
            {bulkFilterText}
          </pre>
          {bulkError && (
            <p role="alert" className="text-sm text-destructive">
              {bulkError}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void submitBulkDelete()}>
              Delete Documents
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Sheet
        open={inspectRaw !== null}
        onOpenChange={(open) => {
          if (!open) setInspectRaw(null);
        }}
      >
        <SheetContent side="right" className="w-[min(560px,92vw)] flex flex-col">
          <SheetHeader>
            <SheetTitle>Document</SheetTitle>
            <SheetDescription>{collectionName}</SheetDescription>
          </SheetHeader>
          <div className="flex-1 min-h-0 overflow-auto px-4 pb-4">
            {inspectRaw && (
              <JsonInspector
                rawJson={inspectRaw}
                title="Document"
                readOnly={readOnly}
                dark={dark}
                onEdit={
                  readOnly
                    ? undefined
                    : (document) => {
                        let original: Record<string, unknown> = {};
                        try {
                          original = JSON.parse(inspectRaw ?? "{}") as Record<string, unknown>;
                        } catch {
                          original = {};
                        }
                        const query = buildUpdateOneQuery(original, document);
                        setInspectRaw(null);
                        if (query) void handleDocAction("updateOne", query);
                      }
                }
                onReplace={
                  readOnly
                    ? undefined
                    : (document) => {
                        if (!("_id" in document)) return;
                        setInspectRaw(null);
                        void handleDocAction(
                          "replaceOne",
                          JSON.stringify({ filter: { _id: document._id }, replacement: document }),
                        );
                      }
                }
                onDuplicate={
                  readOnly
                    ? undefined
                    : (document) => {
                        const { _id: _ignored, ...copy } = document;
                        void handleDocAction("insertOne", JSON.stringify(copy));
                      }
                }
                onDelete={
                  readOnly
                    ? undefined
                    : () => {
                        const raw = inspectRaw;
                        setInspectRaw(null);
                        setDeleteRaw(raw);
                      }
                }
              />
            )}
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog
        open={deleteRaw !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteRaw(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete document?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes the selected document from{" "}
              <span className="font-mono font-semibold">{collectionName}</span>. This cannot be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void confirmDelete()}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={dropIndexTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDropIndexTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-destructive">Drop index?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently drops index{" "}
              <span className="font-mono font-semibold">{dropIndexTarget}</span> from{" "}
              <span className="font-mono font-semibold">{collectionName}</span>.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                const target = dropIndexTarget;
                setDropIndexTarget(null);
                if (!target) return;
                try {
                  await commands.dropIndex(session.connectionId, collectionName, target);
                  await queryClient.invalidateQueries({
                    queryKey: ["mongo-indexes", session.connectionId, collectionName],
                  });
                  await queryClient.invalidateQueries({
                    queryKey: ["mongo-stats", session.connectionId, collectionName],
                  });
                  await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
                } catch (err) {
                  setError(toUiError(err));
                }
              }}
            >
              Drop Index
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={indexDialogOpen} onOpenChange={setIndexDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create Index</DialogTitle>
            <DialogDescription>Index {collectionName} by a field.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const keys: Record<string, unknown> = {};
              for (const row of idxRows) {
                const field = row.field.trim();
                if (!field) continue;
                keys[field] = row.order === "1" ? 1 : row.order === "-1" ? -1 : row.order;
              }
              if (Object.keys(keys).length === 0) return;
              setIdxPending(true);
              setIdxError(null);
              try {
                await commands.createIndex(
                  session.connectionId,
                  collectionName,
                  JSON.stringify(keys),
                  idxName.trim() || null,
                  idxUnique,
                );
                setIndexDialogOpen(false);
                await queryClient.invalidateQueries({
                  queryKey: ["mongo-indexes", session.connectionId, collectionName],
                });
                await queryClient.invalidateQueries({
                  queryKey: ["mongo-stats", session.connectionId, collectionName],
                });
                await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
              } catch (err) {
                setIdxError(err instanceof Error ? err.message : String(err));
              } finally {
                setIdxPending(false);
              }
            }}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label>
                Keys <span className="text-destructive">*</span>
              </Label>
              {idxRows.map((row, idx) => (
                <div key={row.id} className="flex items-center gap-2">
                  <Input
                    id={idx === 0 ? "idx-field" : undefined}
                    required={idx === 0}
                    value={row.field}
                    onChange={(e) =>
                      setIdxRows((prev) =>
                        prev.map((r) => (r.id === row.id ? { ...r, field: e.target.value } : r)),
                      )
                    }
                    placeholder="email"
                    aria-label={`Index field ${idx + 1}`}
                    className="h-8 flex-1 font-mono text-xs"
                  />
                  <Select
                    value={row.order}
                    onValueChange={(order) =>
                      setIdxRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, order } : r)))
                    }
                  >
                    <SelectTrigger
                      size="sm"
                      aria-label={`Index type for ${row.field || idx + 1}`}
                      className="h-8 w-36 text-xs"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1" className="text-xs">
                        Ascending (1)
                      </SelectItem>
                      <SelectItem value="-1" className="text-xs">
                        Descending (-1)
                      </SelectItem>
                      <SelectItem value="text" className="text-xs">
                        Text
                      </SelectItem>
                      <SelectItem value="hashed" className="text-xs">
                        Hashed
                      </SelectItem>
                      <SelectItem value="2dsphere" className="text-xs">
                        2dsphere
                      </SelectItem>
                      <SelectItem value="2d" className="text-xs">
                        2d
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        className="shrink-0 text-muted-foreground"
                        aria-label="Remove index key"
                        disabled={idxRows.length <= 1}
                        onClick={() => setIdxRows((prev) => prev.filter((r) => r.id !== row.id))}
                      >
                        <X />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Remove key</TooltipContent>
                  </Tooltip>
                </div>
              ))}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="px-2 text-xs"
                onClick={() =>
                  setIdxRows((prev) => [
                    ...prev,
                    { id: crypto.randomUUID(), field: "", order: "1" },
                  ])
                }
              >
                Add key
              </Button>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="idx-name">Name (optional)</Label>
              <Input
                id="idx-name"
                value={idxName}
                onChange={(e) => setIdxName(e.target.value)}
                placeholder="auto-generated"
                className="font-mono text-xs"
              />
            </div>
            <div className="flex items-center gap-2 text-sm">
              <Checkbox
                id="idx-unique"
                checked={idxUnique}
                onCheckedChange={(v) => setIdxUnique(v === true)}
              />
              <Label htmlFor="idx-unique">Unique</Label>
            </div>
            {idxError && (
              <p role="alert" className="text-sm text-destructive">
                {idxError}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIndexDialogOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={idxPending || !idxRows.some((r) => r.field.trim() !== "")}
              >
                Create Index
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function formatInt(value: number | null | undefined): string {
  return Math.round(value ?? 0).toLocaleString();
}
