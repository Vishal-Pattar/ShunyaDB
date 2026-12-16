import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Code2,
  Copy,
  CopyPlus,
  Expand,
  Pencil,
  Plus,
  Shrink,
  Trash2,
  X,
} from "lucide-react";
import { lazy, type ReactNode, Suspense, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const LazyDocumentEditor = lazy(() => import("./LazyDocumentEditor"));

const NODE_PAGE_SIZE = 20;

type MongoFieldType =
  | "String"
  | "Number"
  | "Int32"
  | "Int64"
  | "Double"
  | "Decimal128"
  | "Boolean"
  | "Null"
  | "ObjectId"
  | "Date"
  | "UUID"
  | "Binary"
  | "Timestamp"
  | "RegExp"
  | "MinKey"
  | "MaxKey"
  | "Object"
  | "Array";

// Compass (hadron-document) treats these as not directly editable values.
const UNEDITABLE_LEAF_TYPES: MongoFieldType[] = [
  "Binary",
  "Timestamp",
  "RegExp",
  "MinKey",
  "MaxKey",
];

const MONGO_FIELD_TYPES: MongoFieldType[] = [
  "String",
  "Number",
  "Int32",
  "Int64",
  "Double",
  "Decimal128",
  "Boolean",
  "Null",
  "ObjectId",
  "Date",
  "UUID",
  "Binary",
  "Timestamp",
  "RegExp",
  "MinKey",
  "MaxKey",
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
      if ("$numberDecimal" in rec) return "Decimal128";
      if ("$numberInt" in rec) return "Int32";
      if ("$numberDouble" in rec) return "Double";
      if ("$uuid" in rec) return "UUID";
      if ("$binary" in rec) return "Binary";
      if ("$timestamp" in rec) return "Timestamp";
      if ("$regularExpression" in rec) return "RegExp";
      if ("$minKey" in rec) return "MinKey";
      if ("$maxKey" in rec) return "MaxKey";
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
    case "Int32": {
      const n = Number(current);
      return { $numberInt: Number.isFinite(n) ? String(Math.trunc(n)) : "0" };
    }
    case "Int64": {
      const n = Number(current);
      return { $numberLong: Number.isFinite(n) ? String(Math.trunc(n)) : "0" };
    }
    case "Double": {
      const n = Number(current);
      return { $numberDouble: Number.isFinite(n) ? String(n) : "0" };
    }
    case "Decimal128": {
      const n = Number(current);
      return { $numberDecimal: Number.isFinite(n) ? String(n) : "0" };
    }
    case "UUID": {
      const raw =
        typeof current === "string"
          ? current
          : current && typeof current === "object" && "$uuid" in current
            ? String((current as { $uuid?: unknown }).$uuid ?? "")
            : "";
      return {
        $uuid: /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(
          raw,
        )
          ? raw
          : "00000000-0000-0000-0000-000000000000",
      };
    }
    case "Binary":
      return { $binary: { base64: "", subType: "00" } };
    case "Timestamp":
      return { $timestamp: { t: 0, i: 0 } };
    case "RegExp":
      return { $regularExpression: { pattern: "", options: "" } };
    case "MinKey":
      return { $minKey: 1 };
    case "MaxKey":
      return { $maxKey: 1 };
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
  if (type === "Int32") return String((value as { $numberInt?: string }).$numberInt ?? "0");
  if (type === "Int64") return String((value as { $numberLong?: string }).$numberLong ?? "0");
  if (type === "Double") return String((value as { $numberDouble?: string }).$numberDouble ?? "0");
  if (type === "Decimal128")
    return String((value as { $numberDecimal?: string }).$numberDecimal ?? "0");
  if (type === "UUID") return String((value as { $uuid?: string }).$uuid ?? "");
  if (UNEDITABLE_LEAF_TYPES.includes(type)) return "";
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
    case "Int32":
      return { $numberInt: raw.trim() || "0" };
    case "Int64":
      return { $numberLong: raw.trim() || "0" };
    case "Double":
      return { $numberDouble: raw.trim() || "0" };
    case "Decimal128":
      return { $numberDecimal: raw.trim() || "0" };
    case "UUID":
      return { $uuid: raw.trim() };
    case "Binary":
      return { $binary: { base64: "", subType: "00" } };
    case "Timestamp":
      return { $timestamp: { t: 0, i: 0 } };
    case "RegExp":
      return { $regularExpression: { pattern: "", options: "" } };
    case "MinKey":
      return { $minKey: 1 };
    case "MaxKey":
      return { $maxKey: 1 };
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

function humanDate(iso: string): string | undefined {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
      timeZoneName: "longOffset",
    }).format(date);
  } catch {
    return undefined;
  }
}

// Compass parity (compass-components BSONValue + hadron-document idiomatic
// EJSON): numbers and dates share one color, only Int64/Decimal128/ObjectId/
// Date/UUID get a type label, Int32/Double render as bare numbers, and long
// binary payloads are truncated in the display text.
const NUMBER_CLASS = "text-amber-700 dark:text-amber-300";

function compassIsoDate(raw: string): string {
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? raw : date.toISOString().replace("Z", "+00:00");
}

function truncateDisplay(str: string, length: number): string {
  return str.length > length ? `${str.slice(0, length)}…` : str;
}

function formatMongoLeaf(
  value: unknown,
): { text: string; className: string; human?: string } | null {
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
      return {
        text: `ISODate('${compassIsoDate(inner)}')`,
        className: NUMBER_CLASS,
        human: humanDate(inner),
      };
    }
    if (inner && typeof inner === "object" && "$numberLong" in inner) {
      const ms = Number((inner as Record<string, unknown>).$numberLong);
      if (Number.isFinite(ms)) {
        const iso = new Date(ms).toISOString();
        return {
          text: `ISODate('${compassIsoDate(iso)}')`,
          className: NUMBER_CLASS,
          human: humanDate(iso),
        };
      }
    }
  }
  if (key === "$numberLong" && (typeof inner === "string" || typeof inner === "number")) {
    return { text: `Long('${inner}')`, className: NUMBER_CLASS };
  }
  if (key === "$numberDecimal" && typeof inner === "string") {
    return { text: `Decimal128('${inner}')`, className: NUMBER_CLASS };
  }
  if (
    (key === "$numberInt" || key === "$numberDouble") &&
    (typeof inner === "string" || typeof inner === "number")
  ) {
    return { text: String(inner), className: NUMBER_CLASS };
  }
  if (key === "$uuid" && typeof inner === "string") {
    return { text: `UUID('${inner}')`, className: "text-foreground" };
  }
  if (key === "$binary" && inner && typeof inner === "object") {
    const bin = inner as Record<string, unknown>;
    const base64 = typeof bin.base64 === "string" ? bin.base64 : "";
    const subType = Number.parseInt(String(bin.subType ?? "0"), 16) || 0;
    return {
      text: `Binary.createFromBase64('${truncateDisplay(base64, 100)}', ${subType})`,
      className: "text-foreground",
    };
  }
  if (key === "$timestamp" && inner && typeof inner === "object") {
    const ts = inner as Record<string, unknown>;
    return {
      text: `Timestamp({ t: ${String(ts.t ?? 0)}, i: ${String(ts.i ?? 0)} })`,
      className: "text-foreground",
    };
  }
  if (key === "$regularExpression" && inner && typeof inner === "object") {
    const re = inner as Record<string, unknown>;
    return {
      text: `/${String(re.pattern ?? "")}/${String(re.options ?? "")}`,
      className: "text-foreground",
    };
  }
  if (key === "$minKey") return { text: "MinKey()", className: "text-foreground" };
  if (key === "$maxKey") return { text: "MaxKey()", className: "text-foreground" };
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

/**
 * Compass `element.toShellSyntax()` equivalent: render a BSON/EJSON value in
 * mongosh shell syntax (`ObjectId('…')`, `ISODate('…')`, `NumberLong('…')`),
 * pretty-printed with 2-space indent for containers.
 */
export function shellSyntaxValue(value: unknown, level = 0): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const pad = "  ".repeat(level + 1);
    const closing = "  ".repeat(level);
    const items = value.map((item) => `${pad}${shellSyntaxValue(item, level + 1)}`);
    return `[\n${items.join(",\n")}\n${closing}]`;
  }
  if (typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const keys = Object.keys(rec);
    if (keys.length === 1) {
      const key = keys[0] ?? "";
      const inner = rec[key];
      if (key === "$oid" && typeof inner === "string") return `ObjectId('${inner}')`;
      if (key === "$date" && typeof inner === "string")
        return `ISODate('${compassIsoDate(inner)}')`;
      if (key === "$date" && inner && typeof inner === "object" && "$numberLong" in inner) {
        const ms = Number((inner as Record<string, unknown>).$numberLong);
        if (Number.isFinite(ms)) return `ISODate('${compassIsoDate(new Date(ms).toISOString())}')`;
      }
      if (key === "$numberLong") return `NumberLong('${String(inner)}')`;
      if (key === "$numberInt") return `NumberInt('${String(inner)}')`;
      if (key === "$numberDecimal") return `Decimal128('${String(inner)}')`;
      if (key === "$numberDouble") return String(inner);
      if (key === "$uuid") return `UUID('${String(inner)}')`;
      if (key === "$binary" && inner && typeof inner === "object") {
        const bin = inner as Record<string, unknown>;
        const subType = Number.parseInt(String(bin.subType ?? "0"), 16) || 0;
        return `Binary.createFromBase64('${String(bin.base64 ?? "")}', ${subType})`;
      }
      if (key === "$timestamp" && inner && typeof inner === "object") {
        const ts = inner as Record<string, unknown>;
        return `Timestamp({ t: ${String(ts.t ?? 0)}, i: ${String(ts.i ?? 0)} })`;
      }
      if (key === "$regularExpression" && inner && typeof inner === "object") {
        const re = inner as Record<string, unknown>;
        return `/${String(re.pattern ?? "")}/${String(re.options ?? "")}`;
      }
      if (key === "$minKey") return "MinKey()";
      if (key === "$maxKey") return "MaxKey()";
    }
    if (keys.length === 0) return "{}";
    const pad = "  ".repeat(level + 1);
    const closing = "  ".repeat(level);
    const items = keys.map((k) => {
      const name = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
      return `${pad}${name}: ${shellSyntaxValue(rec[k], level + 1)}`;
    });
    return `{\n${items.join(",\n")}\n${closing}}`;
  }
  return String(value);
}

/** Compass "Add field after this element" for inline editing. */
function addSiblingAtPath(root: unknown, path: (string | number)[]): unknown {
  if (path.length === 0) return root;
  const [head, ...rest] = path;
  if (path.length === 1) {
    if (Array.isArray(root) && typeof head === "number") {
      const copy = [...root];
      copy.splice(head + 1, 0, "");
      return copy;
    }
    if (root && typeof root === "object" && !Array.isArray(root) && typeof head === "string") {
      const rec = root as Record<string, unknown>;
      let candidate = "newField";
      let idx = 1;
      while (candidate in rec) candidate = `newField${idx++}`;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(rec)) {
        out[k] = v;
        if (k === head) out[candidate] = "";
      }
      return out;
    }
    return root;
  }
  if (Array.isArray(root) && typeof head === "number") {
    const copy = [...root];
    copy[head] = addSiblingAtPath(copy[head], rest);
    return copy;
  }
  if (root && typeof root === "object" && !Array.isArray(root) && typeof head === "string") {
    return {
      ...(root as Record<string, unknown>),
      [head]: addSiblingAtPath((root as Record<string, unknown>)[head], rest),
    };
  }
  return root;
}

function scalarLeafDisplay(
  value: unknown,
  mongoLeaf: { text: string; className: string } | null,
): { displayText: string; colorClass: string } {
  if (mongoLeaf) return { displayText: mongoLeaf.text, colorClass: mongoLeaf.className };
  if (value === null) return { displayText: "null", colorClass: "italic text-muted-foreground" };
  return {
    displayText: JSON.stringify(value),
    colorClass:
      typeof value === "string"
        ? "text-emerald-700 dark:text-emerald-300"
        : typeof value === "number"
          ? "text-amber-700 dark:text-amber-300"
          : "text-sky-700 dark:text-sky-300",
  };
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
  onAddSibling: (path: (string | number)[]) => void;
  onFieldQuery?: (fieldPath: string, value: unknown) => void;
  fieldQueryActive?: (fieldPath: string, value: unknown) => boolean;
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
  onAddSibling,
  onFieldQuery,
  fieldQueryActive,
}: JsonNodeProps) {
  const [expanded, setExpanded] = useState(depth < 1);
  // First level shows all fields by default; deeper levels chunk with Load more when expanded.
  const [visibleCount, setVisibleCount] = useState(
    depth === 0 ? Number.MAX_SAFE_INTEGER : NODE_PAGE_SIZE,
  );
  const [keyDraft, setKeyDraft] = useState(label ?? "");
  const [valueExpanded, setValueExpanded] = useState(false);
  const [fieldMenu, setFieldMenu] = useState<{ x: number; y: number } | null>(null);
  const [editingPart, setEditingPart] = useState<"key" | "value" | null>(null);
  const [valueDraft, setValueDraft] = useState("");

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
    // Compass editable element model: rows keep read-view typography and
    // colors; clicking a key or value swaps in a borderless, content-sized
    // editor for that one part (blur/Enter commits, Escape reverts), with
    // the type selector shown only while editing. Hover reveals the
    // add-field-after / remove actions at the row end.
    const canDelete = !isLockedId;
    const isNullType = fieldType === "Null";
    const isBoolType = fieldType === "Boolean";
    const scalarText = isContainer ? "" : scalarDisplayDraft(value, fieldType);
    const { displayText, colorClass } = scalarLeafDisplay(value, mongoLeaf);
    const uneditableValue = isLockedId || isNullType || UNEDITABLE_LEAF_TYPES.includes(fieldType);
    const isLongString = typeof value === "string" && scalarText.length > 60;

    const startValueEdit = () => {
      if (uneditableValue || isContainer) return;
      setValueDraft(scalarText);
      setEditingPart("value");
    };
    const commitValueEdit = () => {
      onUpdateValue(path, valueFromTypedDraft(valueDraft, fieldType));
      setEditingPart(null);
    };
    const cancelValueEdit = () => {
      setValueDraft(scalarText);
      setEditingPart(null);
    };

    const typeSelect = (
      <Select
        value={fieldType}
        disabled={isLockedId}
        onValueChange={(nextType) => {
          onUpdateValue(path, defaultValueForType(nextType as MongoFieldType, value));
          setEditingPart(null);
        }}
      >
        <SelectTrigger
          aria-label={`Type for ${label}`}
          className="ml-2 h-8 w-36 shrink-0 font-mono text-sm"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {MONGO_FIELD_TYPES.map((t) => (
            <SelectItem key={t} value={t} className="font-mono text-sm">
              {t}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );

    const keyControl = isArrayItem ? (
      <span className="shrink-0 font-mono text-sm text-muted-foreground">{label}</span>
    ) : editingPart === "key" ? (
      <input
        value={keyDraft}
        ref={(el) => {
          el?.focus();
        }}
        spellCheck={false}
        aria-label={`Field name ${label}`}
        onChange={(e) => setKeyDraft(e.target.value)}
        onBlur={() => {
          const trimmed = keyDraft.trim();
          if (trimmed && trimmed !== label) {
            onRenameKey(path, trimmed);
          } else {
            setKeyDraft(label ?? "");
          }
          setEditingPart(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setKeyDraft(label ?? "");
            setEditingPart(null);
          }
        }}
        style={{ width: `${Math.max(keyDraft.length + 1, 4)}ch` }}
        className="max-w-full shrink-0 rounded-sm bg-transparent px-0.5 font-mono text-sm font-medium text-foreground outline-none focus:ring-2 focus:ring-ring"
      />
    ) : (
      <button
        type="button"
        disabled={isLockedId}
        onClick={() => {
          setKeyDraft(label ?? "");
          setEditingPart("key");
        }}
        title={isLockedId ? undefined : "Click to edit field name"}
        className="shrink-0 cursor-text rounded-sm px-0.5 -mx-0.5 font-mono text-sm font-medium text-foreground hover:bg-accent disabled:cursor-default disabled:hover:bg-transparent"
      >
        {label}
      </button>
    );

    const hoverReveal = editingPart
      ? "opacity-100"
      : "opacity-0 group-hover:opacity-100 focus-within:opacity-100";
    const removeButton = canDelete ? (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={`Remove ${label}`}
            onClick={() => onRemoveNode(path)}
            className="shrink-0 text-muted-foreground hover:text-destructive"
          >
            <Trash2 />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Remove field</TooltipContent>
      </Tooltip>
    ) : null;
    const addSiblingButton = !isLockedId ? (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={`Add field after ${label}`}
            onClick={() => onAddSibling(path)}
            className="shrink-0 text-muted-foreground hover:text-foreground"
          >
            <Plus />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Add field after</TooltipContent>
      </Tooltip>
    ) : null;

    if (!isContainer) {
      const wrapperMatch = mongoLeaf?.text.match(/^([A-Za-z][A-Za-z0-9]*)\('(.*)'\)$/s);
      const valuePrefix = wrapperMatch
        ? `${wrapperMatch[1]}('`
        : typeof value === "string"
          ? '"'
          : "";
      const valueSuffix = wrapperMatch ? "')" : typeof value === "string" ? '"' : "";

      let valueControl: ReactNode;
      if (editingPart === "value" && isBoolType) {
        valueControl = (
          <>
            <Select
              value={String(value)}
              onValueChange={(v) => {
                onUpdateValue(path, v === "true");
                setEditingPart(null);
              }}
            >
              <SelectTrigger
                aria-label={`Value for ${label}`}
                className="h-8 w-32 shrink-0 font-mono text-sm"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="true" className="font-mono text-sm">
                  true
                </SelectItem>
                <SelectItem value="false" className="font-mono text-sm">
                  false
                </SelectItem>
              </SelectContent>
            </Select>
            {typeSelect}
          </>
        );
      } else if (editingPart === "value" && isNullType) {
        valueControl = (
          <>
            <span className="italic text-muted-foreground">null</span>
            {typeSelect}
          </>
        );
      } else if (editingPart === "value" && isLongString) {
        valueControl = (
          <>
            <span className={`inline-flex flex-wrap items-start ${colorClass}`}>
              <span aria-hidden>"</span>
              <Textarea
                value={valueDraft}
                ref={(el) => {
                  el?.focus();
                }}
                rows={3}
                spellCheck={false}
                aria-label={`Value for ${label}`}
                onChange={(e) => setValueDraft(e.target.value)}
                onBlur={commitValueEdit}
                onKeyDown={(e) => {
                  if (e.key === "Escape") cancelValueEdit();
                }}
                className="min-h-20 w-full max-w-xl font-mono text-sm"
              />
              <span aria-hidden>"</span>
            </span>
            {typeSelect}
          </>
        );
      } else if (editingPart === "value") {
        valueControl = (
          <>
            <span className={`inline-flex items-center ${colorClass}`}>
              {valuePrefix && <span aria-hidden>{valuePrefix}</span>}
              <input
                value={valueDraft}
                ref={(el) => {
                  el?.focus();
                }}
                spellCheck={false}
                aria-label={`Value for ${label}`}
                onChange={(e) => setValueDraft(e.target.value)}
                onBlur={commitValueEdit}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") cancelValueEdit();
                }}
                style={{ width: `${Math.max(valueDraft.length + 1, 4)}ch` }}
                className="max-w-full rounded-sm bg-transparent px-0.5 font-mono text-sm outline-none focus:ring-2 focus:ring-ring"
              />
              {valueSuffix && <span aria-hidden>{valueSuffix}</span>}
            </span>
            {typeSelect}
          </>
        );
      } else if (uneditableValue) {
        valueControl = <span className={colorClass}>{displayText}</span>;
      } else {
        valueControl = (
          <button
            type="button"
            onClick={startValueEdit}
            title="Click to edit value"
            className={`${colorClass} cursor-text rounded-sm px-0.5 -mx-0.5 text-left hover:bg-accent ${
              displayText.length > 120 && !valueExpanded
                ? "line-clamp-1 break-all"
                : "break-all whitespace-pre-wrap"
            }`}
          >
            {displayText}
          </button>
        );
      }

      return (
        <div className="group flex items-center gap-1.5 font-mono text-sm leading-6">
          {keyControl}
          <span className="text-muted-foreground">:</span>
          {valueControl}
          {(addSiblingButton || removeButton) && (
            <span
              className={`ml-auto flex shrink-0 items-center gap-0.5 transition-opacity ${hoverReveal}`}
            >
              {addSiblingButton}
              {removeButton}
            </span>
          )}
        </div>
      );
    }

    const childEntries = Array.isArray(value)
      ? value.map((v, i) => [String(i), v, i, true] as const)
      : Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, v, k, false] as const);
    const containerLabel =
      childEntries.length === 0
        ? fieldType === "Array"
          ? "Array (empty)"
          : "Object (empty)"
        : fieldType === "Array"
          ? `Array (${childEntries.length})`
          : `Object (${childEntries.length})`;

    return (
      <div className="group font-mono text-sm leading-6">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center text-muted-foreground hover:text-foreground"
            aria-label={`Toggle ${label}`}
          >
            {expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </button>
          {keyControl}
          <span className="text-muted-foreground">:</span>
          <span className="text-muted-foreground">{containerLabel}</span>
          {editingPart === "key" && typeSelect}
          {!isLockedId && (
            <span
              className={`ml-auto flex shrink-0 items-center gap-0.5 transition-opacity ${hoverReveal}`}
            >
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Add field to ${label}`}
                    onClick={() => {
                      setExpanded(true);
                      onAddChild(path);
                    }}
                    className="shrink-0 text-muted-foreground hover:text-foreground"
                  >
                    <Plus />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{`Add field to ${label}`}</TooltipContent>
              </Tooltip>
              {addSiblingButton}
              {removeButton}
            </span>
          )}
        </div>
        {expanded && (
          <div className="ml-4 mt-1 pl-3 flex flex-col gap-1">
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
                onAddSibling={onAddSibling}
                onFieldQuery={onFieldQuery}
                fieldQueryActive={fieldQueryActive}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  if (!isContainer) {
    const { displayText, colorClass } = scalarLeafDisplay(value, mongoLeaf);

    // Compass BSONValue never wraps leaf values: they render on one line with
    // ellipsis truncation (full text in the title), except strings which may
    // show up to 3 lines. Long values here get an explicit expand toggle so
    // the full text stays reachable inside the inspector sheet.
    const truncatable = displayText.length > 120;

    // Compass field context menu: Add/Remove from query, Copy value,
    // Copy field & value, Open URL in browser (for URL strings).
    const fieldPath = path.map((seg) => String(seg)).join(".");
    const inQuery = onFieldQuery ? (fieldQueryActive?.(fieldPath, value) ?? false) : false;
    const urlValue =
      typeof value === "string" && /^https?:\/\/\S+$/.test(value.trim()) ? value.trim() : null;
    const copyText = (text: string) => {
      void navigator.clipboard?.writeText(text).catch(() => undefined);
      setFieldMenu(null);
    };
    const menuItemClass =
      "flex w-full items-center px-3 py-1.5 text-left text-sm text-foreground hover:bg-accent whitespace-nowrap";

    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: Compass-style right-click field menu on leaf text; keyboard users can use the hover copy actions.
      <div
        className="font-mono text-sm leading-6"
        onContextMenu={(e) => {
          e.preventDefault();
          setFieldMenu({ x: e.clientX, y: e.clientY });
        }}
      >
        {label !== undefined && <span className="font-medium text-foreground">{label}: </span>}
        <span
          title={displayText}
          className={`${colorClass} ${
            truncatable && !valueExpanded
              ? "line-clamp-1 break-all"
              : "break-all whitespace-pre-wrap"
          }`}
        >
          {displayText}
        </span>
        {truncatable && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className="ml-1 align-middle text-muted-foreground"
                aria-label={valueExpanded ? `Collapse ${label} value` : `Expand ${label} value`}
                aria-expanded={valueExpanded}
                onClick={() => setValueExpanded((prev) => !prev)}
              >
                {valueExpanded ? <ChevronUp /> : <ChevronDown />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {valueExpanded ? `Collapse ${label} value` : `Expand ${label} value`}
            </TooltipContent>
          </Tooltip>
        )}
        {mongoLeaf?.human && (
          <span
            className="ml-1.5 text-xs text-muted-foreground underline decoration-dotted underline-offset-2"
            title={mongoLeaf.text}
          >
            {mongoLeaf.human}
          </span>
        )}
        {fieldMenu && (
          <>
            <button
              type="button"
              aria-label="Close field menu"
              className="fixed inset-0 z-40 cursor-default"
              onClick={() => setFieldMenu(null)}
              onContextMenu={(e) => {
                e.preventDefault();
                setFieldMenu(null);
              }}
            >
              <span className="sr-only">Close menu</span>
            </button>
            <div
              role="menu"
              aria-label={`Actions for ${label}`}
              className="fixed z-50 min-w-44 rounded-md border border-border bg-popover py-1 shadow-md"
              style={{
                left: Math.min(fieldMenu.x, window.innerWidth - 200),
                top: Math.min(fieldMenu.y, window.innerHeight - 180),
              }}
            >
              {onFieldQuery && label !== undefined && (
                <button
                  type="button"
                  role="menuitem"
                  className={menuItemClass}
                  onClick={() => {
                    onFieldQuery(fieldPath, value);
                    setFieldMenu(null);
                  }}
                >
                  {inQuery ? "Remove from query" : "Add to query"}
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className={menuItemClass}
                onClick={() => copyText(shellSyntaxValue(value))}
              >
                Copy value
              </button>
              <button
                type="button"
                role="menuitem"
                className={menuItemClass}
                onClick={() => copyText(`${label}: ${shellSyntaxValue(value)}`)}
              >
                Copy field &amp; value
              </button>
              {urlValue && (
                <button
                  type="button"
                  role="menuitem"
                  className={menuItemClass}
                  onClick={() => {
                    window.open(urlValue, "_blank", "noopener");
                    setFieldMenu(null);
                  }}
                >
                  Open URL in browser
                </button>
              )}
            </div>
          </>
        )}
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
        {label !== undefined && <span className="font-medium text-foreground">{label}: </span>}
        <span className="text-muted-foreground">
          {entries.length === 0
            ? isArray
              ? "Array (empty)"
              : "Object (empty)"
            : isArray
              ? `Array (${entries.length})`
              : `Object (${entries.length})`}
        </span>
      </button>

      {expanded && (
        <div className="ml-4 pl-3 flex flex-col gap-1">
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
              onAddSibling={onAddSibling}
              onFieldQuery={onFieldQuery}
              fieldQueryActive={fieldQueryActive}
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
  dark?: boolean;
  onEdit?: (document: Record<string, unknown>) => void;
  onReplace?: (document: Record<string, unknown>) => void;
  onDuplicate?: (document: Record<string, unknown>) => void;
  onDelete?: (documentId: unknown) => void;
  /** Compass "Expand all documents" / "Collapse all documents" toolbar signal. */
  expandAllSignal?: { expanded: boolean; nonce: number } | null;
  onFieldQuery?: (fieldPath: string, value: unknown) => void;
  fieldQueryActive?: (fieldPath: string, value: unknown) => boolean;
}

export function JsonInspector({
  rawJson,
  title,
  readOnly = true,
  dark = false,
  onEdit,
  onReplace,
  onDuplicate,
  onDelete,
  expandAllSignal,
  onFieldQuery,
  fieldQueryActive,
}: JsonInspectorProps) {
  const [copied, setCopied] = useState(false);
  const [expandAll, setExpandAll] = useState<boolean | null>(null);

  useEffect(() => {
    if (expandAllSignal) setExpandAll(expandAllSignal.expanded);
  }, [expandAllSignal]);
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
    // Compass copies documents in shell syntax, not raw EJSON.
    await navigator.clipboard.writeText(isValidJson ? shellSyntaxValue(parsed) : rawJson);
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
      (onReplace ?? onEdit)?.(edited as Record<string, unknown>);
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
      {title ? <p className="pb-1 font-mono text-xs text-muted-foreground">{title}</p> : null}
      {/* Compass DocumentActionsGroup: small icon actions pinned top-right,
          revealed on card hover (always visible while editing). */}
      <div
        className={`absolute top-2 right-2 flex items-center gap-0.5 rounded-md bg-card/90 p-0.5 transition-opacity ${
          inlineEditMode
            ? "opacity-100"
            : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
        }`}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={expandAll === true ? "Collapse all" : "Expand all"}
              aria-pressed={expandAll === true}
              onClick={() => setExpandAll((value) => value !== true)}
            >
              {expandAll === true ? <Shrink /> : <Expand />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{expandAll === true ? "Collapse all" : "Expand all"}</TooltipContent>
        </Tooltip>
        {document && (onEdit || onReplace) && (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon-sm"
                  variant="ghost"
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
                  size="icon-sm"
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
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Copy document to clipboard"
              onClick={() => void handleCopy()}
            >
              {copied ? <Check className="text-primary" /> : <Copy />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{copied ? "Copied!" : "Copy to clipboard"}</TooltipContent>
        </Tooltip>
        {document && onDuplicate && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Clone document"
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
                size="icon-sm"
                variant="ghost"
                aria-label="Remove document"
                className="text-destructive hover:text-destructive"
                disabled={readOnly}
                onClick={() => onDelete(documentId)}
              >
                <Trash2 />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Remove document</TooltipContent>
          </Tooltip>
        )}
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
            onAddSibling={(path) =>
              setDraftDoc((prev) =>
                prev ? (addSiblingAtPath(prev, path) as Record<string, unknown>) : prev,
              )
            }
            onFieldQuery={onFieldQuery}
            fieldQueryActive={fieldQueryActive}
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
            onClick={() =>
              setDraftDoc((prev) =>
                prev ? (addChildAtPath(prev, []) as Record<string, unknown>) : prev,
              )
            }
          >
            <Plus />
            Add field
          </Button>
          <div className="flex items-center gap-1.5">
            <Button type="button" size="sm" variant="ghost" onClick={cancelInlineEdit}>
              <X />
              Cancel
            </Button>
            <Button type="button" size="sm" disabled={readOnly} onClick={commitInlineEdit}>
              <Check />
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
          <div className="h-80 overflow-hidden rounded-md border border-input">
            <Suspense
              fallback={<p className="p-4 text-sm text-muted-foreground">Loading editor…</p>}
            >
              <LazyDocumentEditor
                value={editText}
                onChange={setEditText}
                dark={dark}
                ariaLabel="Document JSON"
              />
            </Suspense>
          </div>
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
