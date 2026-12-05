import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  CopyPlus,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const NODE_PAGE_SIZE = 20;

type MongoFieldType =
  | "String"
  | "Number"
  | "Int64"
  | "Boolean"
  | "Null"
  | "ObjectId"
  | "Date"
  | "Object"
  | "Array";

const MONGO_FIELD_TYPES: MongoFieldType[] = [
  "String",
  "Number",
  "Int64",
  "Boolean",
  "Null",
  "ObjectId",
  "Date",
  "Object",
  "Array",
];

function detectFieldType(value: unknown): MongoFieldType {
  if (value === null) return "Null";
  if (typeof value === "boolean") return "Boolean";
  if (typeof value === "number") return "Number";
  if (typeof value === "string") return "String";
  if (Array.isArray(value)) return "Array";
  if (typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const keys = Object.keys(rec);
    if (keys.length === 1) {
      if ("$oid" in rec) return "ObjectId";
      if ("$date" in rec) return "Date";
      if ("$numberLong" in rec) return "Int64";
    }
    return "Object";
  }
  return "String";
}

function defaultValueForType(type: MongoFieldType, current: unknown): unknown {
  switch (type) {
    case "String":
      return current === null || typeof current === "object" ? "" : String(current);
    case "Number": {
      const n = Number(current);
      return Number.isFinite(n) ? n : 0;
    }
    case "Int64": {
      const n = Number(current);
      return { $numberLong: Number.isFinite(n) ? String(Math.trunc(n)) : "0" };
    }
    case "Boolean":
      return Boolean(current);
    case "Null":
      return null;
    case "ObjectId":
      return {
        $oid:
          typeof current === "string" && /^[0-9a-fA-F]{24}$/.test(current)
            ? current
            : "000000000000000000000000",
      };
    case "Date":
      return { $date: new Date().toISOString() };
    case "Object":
      return {};
    case "Array":
      return [];
  }
}

function scalarDisplayDraft(value: unknown, type: MongoFieldType): string {
  if (type === "ObjectId") return String((value as { $oid?: string }).$oid ?? "");
  if (type === "Date") {
    const d = (value as { $date?: unknown }).$date;
    if (typeof d === "string") return d;
    if (d && typeof d === "object" && "$numberLong" in d) {
      return new Date(Number((d as { $numberLong: string }).$numberLong)).toISOString();
    }
    return "";
  }
  if (type === "Int64") return String((value as { $numberLong?: string }).$numberLong ?? "0");
  if (value === null) return "null";
  return String(value);
}

function valueFromTypedDraft(raw: string, type: MongoFieldType): unknown {
  switch (type) {
    case "String":
      return raw;
    case "Number": {
      const n = Number(raw);
      return Number.isFinite(n) ? n : 0;
    }
    case "Int64":
      return { $numberLong: raw.trim() || "0" };
    case "Boolean":
      return raw === "true";
    case "Null":
      return null;
    case "ObjectId":
      return { $oid: raw.trim() };
    case "Date":
      return { $date: raw.trim() };
    case "Object":
      return {};
    case "Array":
      return [];
  }
}

function formatMongoLeaf(value: unknown): { text: string; className: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== 1) return null;
  const key = keys[0];
  const inner = record[key ?? ""];
  if (key === "$oid" && typeof inner === "string") {
    return { text: `ObjectId('${inner}')`, className: "text-amber-600 dark:text-amber-400" };
  }
  if (key === "$date") {
    if (typeof inner === "string") {
      return { text: `ISODate('${inner}')`, className: "text-purple-600 dark:text-purple-400" };
    }
    if (inner && typeof inner === "object" && "$numberLong" in inner) {
      const ms = Number((inner as Record<string, unknown>).$numberLong);
      if (Number.isFinite(ms)) {
        return {
          text: `ISODate('${new Date(ms).toISOString()}')`,
          className: "text-purple-600 dark:text-purple-400",
        };
      }
    }
  }
  if (key === "$numberLong" && (typeof inner === "string" || typeof inner === "number")) {
    return { text: `NumberLong('${inner}')`, className: "text-amber-700 dark:text-amber-300" };
  }
  if (key === "$numberDecimal" && typeof inner === "string") {
    return { text: `Decimal128('${inner}')`, className: "text-amber-700 dark:text-amber-300" };
  }
  return null;
}

function setAtPath(root: unknown, path: (string | number)[], newValue: unknown): unknown {
  if (path.length === 0) return newValue;
  const [head, ...rest] = path;
  if (Array.isArray(root) && typeof head === "number") {
    const copy = [...root];
    copy[head] = setAtPath(copy[head], rest, newValue);
    return copy;
  }
  if (root && typeof root === "object" && !Array.isArray(root) && typeof head === "string") {
    return {
      ...(root as Record<string, unknown>),
      [head]: setAtPath((root as Record<string, unknown>)[head], rest, newValue),
    };
  }
  return root;
}

function removeAtPath(root: unknown, path: (string | number)[]): unknown {
  if (path.length === 0) return root;
  if (path.length === 1) {
    const target = path[0];
    if (Array.isArray(root) && typeof target === "number") {
      return root.filter((_, idx) => idx !== target);
    }
    if (root && typeof root === "object" && !Array.isArray(root) && typeof target === "string") {
      const copy = { ...(root as Record<string, unknown>) };
      delete copy[target];
      return copy;
    }
    return root;
  }
  const [head, ...rest] = path;
  if (Array.isArray(root) && typeof head === "number") {
    const copy = [...root];
    copy[head] = removeAtPath(copy[head], rest);
    return copy;
  }
  if (root && typeof root === "object" && !Array.isArray(root) && typeof head === "string") {
    return {
      ...(root as Record<string, unknown>),
      [head]: removeAtPath((root as Record<string, unknown>)[head], rest),
    };
  }
  return root;
}

function renameKeyAtPath(root: unknown, path: (string | number)[], newKey: string): unknown {
  if (path.length === 0) return root;
  if (path.length === 1) {
    const oldKey = path[0];
    if (
      root &&
      typeof root === "object" &&
      !Array.isArray(root) &&
      typeof oldKey === "string" &&
      newKey &&
      oldKey !== newKey &&
      !(newKey in (root as Record<string, unknown>))
    ) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(root as Record<string, unknown>)) {
        out[k === oldKey ? newKey : k] = v;
      }
      return out;
    }
    return root;
  }
  const [head, ...rest] = path;
  if (Array.isArray(root) && typeof head === "number") {
    const copy = [...root];
    copy[head] = renameKeyAtPath(copy[head], rest, newKey);
    return copy;
  }
  if (root && typeof root === "object" && !Array.isArray(root) && typeof head === "string") {
    return {
      ...(root as Record<string, unknown>),
      [head]: renameKeyAtPath((root as Record<string, unknown>)[head], rest, newKey),
    };
  }
  return root;
}

function addChildAtPath(root: unknown, path: (string | number)[]): unknown {
  if (path.length === 0) {
    if (Array.isArray(root)) {
      return [...root, ""];
    }
    if (root && typeof root === "object") {
      const rec = root as Record<string, unknown>;
      let idx = 1;
      let candidate = "newField";
      while (candidate in rec) {
        candidate = `newField${idx++}`;
      }
      return { ...rec, [candidate]: "" };
    }
    return root;
  }
  const [head, ...rest] = path;
  if (Array.isArray(root) && typeof head === "number") {
    const copy = [...root];
    copy[head] = addChildAtPath(copy[head], rest);
    return copy;
  }
  if (root && typeof root === "object" && !Array.isArray(root) && typeof head === "string") {
    return {
      ...(root as Record<string, unknown>),
      [head]: addChildAtPath((root as Record<string, unknown>)[head], rest),
    };
  }
  return root;
}

interface JsonNodeProps {
  label?: string;
  isArrayItem?: boolean;
  value: unknown;
  path: (string | number)[];
  depth?: number;
  expandAll: boolean | null;
  editMode: boolean;
  onUpdateValue: (path: (string | number)[], newValue: unknown) => void;
  onRenameKey: (path: (string | number)[], newKey: string) => void;
  onRemoveNode: (path: (string | number)[]) => void;
  onAddChild: (path: (string | number)[]) => void;
}

function JsonNode({
  label,
  isArrayItem = false,
  value,
  path,
  depth = 0,
  expandAll,
  editMode,
  onUpdateValue,
  onRenameKey,
  onRemoveNode,
  onAddChild,
}: JsonNodeProps) {
  const [expanded, setExpanded] = useState(depth < 1);
  const [visibleCount, setVisibleCount] = useState(NODE_PAGE_SIZE);
  const [keyDraft, setKeyDraft] = useState(label ?? "");

  useEffect(() => {
    setKeyDraft(label ?? "");
  }, [label]);

  useEffect(() => {
    if (expandAll !== null) setExpanded(expandAll);
  }, [expandAll]);

  const fieldType = detectFieldType(value);
  const mongoLeaf = formatMongoLeaf(value);
  const isContainer = fieldType === "Object" || fieldType === "Array";
  const isLockedId = path.length === 1 && label === "_id";

  if (editMode && path.length > 0) {
    const canDelete = !isLockedId;
    const isNullType = fieldType === "Null";
    const isBoolType = fieldType === "Boolean";
    const scalarText = isContainer ? "" : scalarDisplayDraft(value, fieldType);

    const typeSelect = (
      <Select
        value={fieldType}
        disabled={isLockedId}
        onValueChange={(nextType) =>
          onUpdateValue(path, defaultValueForType(nextType as MongoFieldType, value))
        }
      >
        <SelectTrigger
          aria-label={`Type for ${label}`}
          className="h-6 w-24 px-1.5 text-[11px] font-mono shrink-0"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {MONGO_FIELD_TYPES.map((t) => (
            <SelectItem key={t} value={t} className="text-xs font-mono">
              {t}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );

    const keyControl = isArrayItem ? (
      <span className="text-xs text-muted-foreground font-mono w-10 shrink-0">{label}:</span>
    ) : (
      <Input
        value={keyDraft}
        disabled={isLockedId}
        aria-label={`Field name ${label}`}
        onChange={(e) => setKeyDraft(e.target.value)}
        onBlur={() => {
          const trimmed = keyDraft.trim();
          if (trimmed && trimmed !== label) {
            onRenameKey(path, trimmed);
          } else {
            setKeyDraft(label ?? "");
          }
        }}
        className="h-6 w-36 px-1.5 text-xs font-mono shrink-0"
      />
    );

    if (!isContainer) {
      return (
        <div className="flex items-center gap-1.5 font-mono text-xs py-0.5">
          {keyControl}
          <span className="text-muted-foreground">:</span>
          {isBoolType ? (
            <Select value={String(value)} onValueChange={(v) => onUpdateValue(path, v === "true")}>
              <SelectTrigger
                aria-label={`Value for ${label}`}
                className="h-6 w-28 px-1.5 text-xs font-mono"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="true">true</SelectItem>
                <SelectItem value="false">false</SelectItem>
              </SelectContent>
            </Select>
          ) : (
            <Input
              value={scalarText}
              disabled={isLockedId || isNullType}
              aria-label={`Value for ${label}`}
              onChange={(e) => onUpdateValue(path, valueFromTypedDraft(e.target.value, fieldType))}
              className="h-6 flex-1 min-w-32 px-1.5 text-xs font-mono"
            />
          )}
          {typeSelect}
          {canDelete && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={`Remove ${label}`}
              onClick={() => onRemoveNode(path)}
              className="size-6 shrink-0 text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </div>
      );
    }

    const childEntries = Array.isArray(value)
      ? value.map((v, i) => [String(i), v, i, true] as const)
      : Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, v, k, false] as const);

    return (
      <div className="font-mono text-xs py-0.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center text-muted-foreground hover:text-foreground"
            aria-label={`Toggle ${label}`}
          >
            {expanded ? (
              <ChevronDown className="size-3.5" />
            ) : (
              <ChevronRight className="size-3.5" />
            )}
          </button>
          {keyControl}
          <span className="text-muted-foreground">
            {fieldType === "Array" ? `[${childEntries.length}]` : `{${childEntries.length}}`}
          </span>
          {typeSelect}
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={`Add field to ${label}`}
            onClick={() => {
              setExpanded(true);
              onAddChild(path);
            }}
            className="size-6 shrink-0 text-muted-foreground hover:text-foreground"
          >
            <Plus className="size-3.5" />
          </Button>
          {canDelete && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={`Remove ${label}`}
              onClick={() => onRemoveNode(path)}
              className="size-6 shrink-0 text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </div>
        {expanded && (
          <div className="ml-4 mt-1 border-l border-border pl-3 flex flex-col gap-1">
            {childEntries.map(([k, v, seg, arrItem]) => (
              <JsonNode
                key={k}
                label={k}
                isArrayItem={arrItem}
                value={v}
                path={[...path, seg]}
                depth={depth + 1}
                expandAll={expandAll}
                editMode={editMode}
                onUpdateValue={onUpdateValue}
                onRenameKey={onRenameKey}
                onRemoveNode={onRemoveNode}
                onAddChild={onAddChild}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  if (!isContainer) {
    let displayText: string;
    let colorClass: string;
    if (mongoLeaf) {
      displayText = mongoLeaf.text;
      colorClass = mongoLeaf.className;
    } else if (value === null) {
      displayText = "null";
      colorClass = "italic text-muted-foreground";
    } else {
      displayText = JSON.stringify(value);
      colorClass =
        typeof value === "string"
          ? "text-emerald-700 dark:text-emerald-300"
          : typeof value === "number"
            ? "text-amber-700 dark:text-amber-300"
            : "text-sky-700 dark:text-sky-300";
    }

    return (
      <div className="font-mono text-sm leading-6 break-all">
        {label !== undefined && <span className="text-foreground">{label}: </span>}
        <span className={colorClass}>{displayText}</span>
      </div>
    );
  }

  const isArray = Array.isArray(value);
  const entries = isArray
    ? value.map((v, i) => [String(i), v, i, true] as const)
    : Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, v, k, false] as const);

  return (
    <div className="font-mono text-sm leading-6">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="inline-flex items-center gap-1.5 hover:bg-muted/80 rounded px-1 text-left"
      >
        {expanded ? (
          <ChevronDown className="size-4 text-muted-foreground" />
        ) : (
          <ChevronRight className="size-4 text-muted-foreground" />
        )}
        {label !== undefined && <span className="text-foreground">{label}: </span>}
        <span className="text-muted-foreground">
          {isArray ? `Array (${entries.length})` : `Object (${entries.length})`}
        </span>
      </button>

      {expanded && (
        <div className="ml-4 border-l border-border pl-3 flex flex-col gap-1">
          {entries.slice(0, visibleCount).map(([k, v, seg, arrItem]) => (
            <JsonNode
              key={k}
              label={k}
              isArrayItem={arrItem}
              value={v}
              path={[...path, seg]}
              depth={depth + 1}
              expandAll={expandAll}
              editMode={editMode}
              onUpdateValue={onUpdateValue}
              onRenameKey={onRenameKey}
              onRemoveNode={onRemoveNode}
              onAddChild={onAddChild}
            />
          ))}
          {visibleCount < entries.length && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="self-start"
              onClick={() => setVisibleCount((count) => count + NODE_PAGE_SIZE)}
            >
              Load more ({entries.length - visibleCount} remaining)
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

interface JsonInspectorProps {
  rawJson: string;
  title?: string;
  readOnly?: boolean;
  onEdit?: (document: Record<string, unknown>) => void;
  onDuplicate?: (document: Record<string, unknown>) => void;
  onDelete?: (documentId: unknown) => void;
}

export function JsonInspector({
  rawJson,
  title,
  readOnly = true,
  onEdit,
  onDuplicate,
  onDelete,
}: JsonInspectorProps) {
  const [copied, setCopied] = useState(false);
  const [expandAll, setExpandAll] = useState<boolean | null>(null);
  const [inlineEditMode, setInlineEditMode] = useState(false);
  const [draftDoc, setDraftDoc] = useState<Record<string, unknown> | null>(null);
  const [jsonModalOpen, setJsonModalOpen] = useState(false);
  const [editText, setEditText] = useState(rawJson);
  const [editError, setEditError] = useState<string | null>(null);

  let parsed: unknown = rawJson;
  let isValidJson = false;
  try {
    parsed = JSON.parse(rawJson);
    isValidJson = true;
  } catch {
    isValidJson = false;
  }

  const handleCopy = async () => {
    await navigator.clipboard.writeText(rawJson);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const document =
    isValidJson && parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  const documentId = document?._id;

  const enterInlineEdit = () => {
    if (!document || readOnly || !onEdit) return;
    setDraftDoc(structuredClone(document));
    setInlineEditMode(true);
  };

  const commitInlineEdit = () => {
    if (!draftDoc || !onEdit) return;
    onEdit(draftDoc);
    setInlineEditMode(false);
    setDraftDoc(null);
  };

  const cancelInlineEdit = () => {
    setInlineEditMode(false);
    setDraftDoc(null);
  };

  const saveJsonModal = () => {
    try {
      const edited: unknown = JSON.parse(editText);
      if (!edited || typeof edited !== "object" || Array.isArray(edited)) {
        setEditError("A document must be a JSON object.");
        return;
      }
      onEdit?.(edited as Record<string, unknown>);
      setJsonModalOpen(false);
      setEditError(null);
    } catch {
      setEditError("Enter valid JSON before saving.");
    }
  };

  const displayValue = inlineEditMode && draftDoc ? draftDoc : parsed;

  return (
    <div
      className={`group relative rounded-lg border bg-card px-4 py-3 ${
        inlineEditMode ? "border-primary" : "border-border"
      }`}
    >
      <div className="flex items-center justify-between gap-2 pb-1">
        <span className="text-sm font-mono text-muted-foreground">{title ?? "JSON"}</span>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => setExpandAll((value) => value !== true)}>
            {expandAll === true ? "Collapse all" : "Expand all"}
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Copy JSON"
                onClick={() => void handleCopy()}
              >
                {copied ? <Check className="text-primary" /> : <Copy />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{copied ? "Copied!" : "Copy document"}</TooltipContent>
          </Tooltip>
          {document && onEdit && (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon"
                    variant={inlineEditMode ? "secondary" : "ghost"}
                    aria-label="Edit document"
                    disabled={readOnly}
                    onClick={inlineEditMode ? cancelInlineEdit : enterInlineEdit}
                  >
                    <Pencil />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Edit document fields</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Edit document JSON"
                    disabled={readOnly}
                    onClick={() => {
                      setEditText(JSON.stringify(document, null, 2));
                      setJsonModalOpen(true);
                    }}
                  >
                    <Code2 />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Edit raw JSON</TooltipContent>
              </Tooltip>
            </>
          )}
          {document && onDuplicate && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Duplicate document"
                  disabled={readOnly}
                  onClick={() => onDuplicate(document)}
                >
                  <CopyPlus />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Clone document</TooltipContent>
            </Tooltip>
          )}
          {documentId !== undefined && onDelete && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Delete document"
                  className="text-destructive hover:text-destructive"
                  disabled={readOnly}
                  onClick={() => onDelete(documentId)}
                >
                  <Trash2 />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Delete document</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      {isValidJson ? (
        <div>
          <JsonNode
            value={displayValue}
            path={[]}
            expandAll={expandAll}
            editMode={inlineEditMode}
            onUpdateValue={(path, newValue) =>
              setDraftDoc((prev) =>
                prev ? (setAtPath(prev, path, newValue) as Record<string, unknown>) : prev,
              )
            }
            onRenameKey={(path, newKey) =>
              setDraftDoc((prev) =>
                prev ? (renameKeyAtPath(prev, path, newKey) as Record<string, unknown>) : prev,
              )
            }
            onRemoveNode={(path) =>
              setDraftDoc((prev) =>
                prev ? (removeAtPath(prev, path) as Record<string, unknown>) : prev,
              )
            }
            onAddChild={(path) =>
              setDraftDoc((prev) =>
                prev ? (addChildAtPath(prev, path) as Record<string, unknown>) : prev,
              )
            }
          />
        </div>
      ) : (
        <pre className="text-sm font-mono whitespace-pre-wrap break-all">{rawJson}</pre>
      )}

      {inlineEditMode && draftDoc && (
        <div className="mt-3 pt-2 border-t border-border flex items-center justify-between gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-xs"
            onClick={() =>
              setDraftDoc((prev) =>
                prev ? (addChildAtPath(prev, []) as Record<string, unknown>) : prev,
              )
            }
          >
            <Plus className="size-3.5" />
            Add field
          </Button>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2.5 text-xs"
              onClick={cancelInlineEdit}
            >
              <X className="size-3.5" />
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-7 px-3 text-xs"
              disabled={readOnly}
              onClick={commitInlineEdit}
            >
              <Check className="size-3.5" />
              Update
            </Button>
          </div>
        </div>
      )}

      <Dialog open={jsonModalOpen} onOpenChange={setJsonModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit document</DialogTitle>
          </DialogHeader>
          <Textarea
            value={editText}
            onChange={(event) => setEditText(event.target.value)}
            className="min-h-72 font-mono"
            aria-label="Document JSON"
          />
          {editError && (
            <p role="alert" className="text-sm text-destructive">
              {editError}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setJsonModalOpen(false)}>
              Cancel
            </Button>
            <Button disabled={readOnly} onClick={saveJsonModal}>
              Save document
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
