import { Check, ChevronDown, ChevronRight, Copy, CopyPlus, Pencil, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

const NODE_PAGE_SIZE = 20;

interface JsonNodeProps {
  label?: string;
  value: unknown;
  depth?: number;
  expandAll: boolean | null;
}

function JsonNode({ label, value, depth = 0, expandAll }: JsonNodeProps) {
  const [expanded, setExpanded] = useState(depth < 1);
  const [visibleCount, setVisibleCount] = useState(NODE_PAGE_SIZE);

  useEffect(() => {
    if (expandAll !== null) setExpanded(expandAll);
  }, [expandAll]);

  if (value === null) {
    return (
      <div className="font-mono text-sm leading-6">
        {label !== undefined && <span className="text-foreground">{label}: </span>}
        <span className="italic text-muted-foreground">null</span>
      </div>
    );
  }

  if (typeof value !== "object") {
    const colorClass =
      typeof value === "string"
        ? "text-emerald-700 dark:text-emerald-300"
        : typeof value === "number"
          ? "text-amber-700 dark:text-amber-300"
          : "text-sky-700 dark:text-sky-300";
    return (
      <div className="font-mono text-sm leading-6 break-all">
        {label !== undefined && <span className="text-foreground">{label}: </span>}
        <span className={colorClass}>{JSON.stringify(value)}</span>
      </div>
    );
  }

  const isArray = Array.isArray(value);
  const entries = isArray
    ? value.map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);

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
          {isArray ? `[${entries.length}]` : `{${entries.length}}`}
        </span>
      </button>

      {expanded && (
        <div className="ml-4 border-l border-border pl-3 flex flex-col gap-1">
          {entries.slice(0, visibleCount).map(([k, v]) => (
            <JsonNode key={k} label={k} value={v} depth={depth + 1} expandAll={expandAll} />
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
  const [editOpen, setEditOpen] = useState(false);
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

  const saveEdit = () => {
    try {
      const edited: unknown = JSON.parse(editText);
      if (!edited || typeof edited !== "object" || Array.isArray(edited)) {
        setEditError("A document must be a JSON object.");
        return;
      }
      onEdit?.(edited as Record<string, unknown>);
      setEditOpen(false);
      setEditError(null);
    } catch {
      setEditError("Enter valid JSON before saving.");
    }
  };

  return (
    <div className="group relative rounded-lg border border-border bg-card px-4 py-3">
      <div className="flex items-center justify-between gap-2 pb-1">
        <span className="text-sm font-mono text-muted-foreground">{title ?? "JSON"}</span>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => setExpandAll((value) => value !== true)}>
            {expandAll === true ? "Collapse all" : "Expand all"}
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Copy JSON"
            onClick={() => void handleCopy()}
          >
            {copied ? <Check className="text-primary" /> : <Copy />}
          </Button>
          {document && onEdit && (
            <Button
              size="icon"
              variant="ghost"
              aria-label="Edit document"
              disabled={readOnly}
              onClick={() => {
                setEditText(JSON.stringify(document, null, 2));
                setEditOpen(true);
              }}
            >
              <Pencil />
            </Button>
          )}
          {document && onDuplicate && (
            <Button
              size="icon"
              variant="ghost"
              aria-label="Duplicate document"
              disabled={readOnly}
              onClick={() => onDuplicate(document)}
            >
              <CopyPlus />
            </Button>
          )}
          {documentId !== undefined && onDelete && (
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
          )}
        </div>
      </div>

      {isValidJson ? (
        <div>
          <JsonNode value={parsed} expandAll={expandAll} />
        </div>
      ) : (
        <pre className="text-sm font-mono whitespace-pre-wrap break-all">{rawJson}</pre>
      )}

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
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
            <Button variant="outline" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button disabled={readOnly} onClick={saveEdit}>
              Save document
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
