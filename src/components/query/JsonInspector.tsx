import { Check, ChevronDown, ChevronRight, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

interface JsonNodeProps {
  label?: string;
  value: unknown;
  depth?: number;
}

function JsonNode({ label, value, depth = 0 }: JsonNodeProps) {
  const [expanded, setExpanded] = useState(depth < 2);

  if (value === null) {
    return (
      <div className="font-mono text-[12px] leading-5">
        {label !== undefined && (
          <span className="text-slate-700 dark:text-slate-300">{label}: </span>
        )}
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
      <div className="font-mono text-[12px] leading-5 break-all">
        {label !== undefined && (
          <span className="text-slate-700 dark:text-slate-300">{label}: </span>
        )}
        <span className={colorClass}>{JSON.stringify(value)}</span>
      </div>
    );
  }

  const isArray = Array.isArray(value);
  const entries = isArray
    ? value.map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);

  return (
    <div className="font-mono text-[12px] leading-5">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="inline-flex items-center gap-1 hover:bg-muted/60 rounded px-0.5 text-left"
      >
        {expanded ? (
          <ChevronDown className="size-3 text-muted-foreground" />
        ) : (
          <ChevronRight className="size-3 text-muted-foreground" />
        )}
        {label !== undefined && (
          <span className="text-slate-700 dark:text-slate-300">{label}: </span>
        )}
        <span className="text-muted-foreground">
          {isArray ? `[${entries.length}]` : `{${entries.length}}`}
        </span>
      </button>

      {expanded && (
        <div className="ml-3.5 border-l border-border/70 pl-2.5 space-y-0.5">
          {entries.map(([k, v]) => (
            <JsonNode key={k} label={k} value={v} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

interface JsonInspectorProps {
  rawJson: string;
  title?: string;
}

export function JsonInspector({ rawJson, title }: JsonInspectorProps) {
  const [copied, setCopied] = useState(false);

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

  return (
    <div className="group relative rounded-md border border-border bg-card/70 px-3 py-2">
      <div className="flex items-center justify-between gap-2 pb-1">
        <span className="text-[11px] font-mono text-muted-foreground">{title ?? "JSON"}</span>
        <Button
          size="icon"
          variant="ghost"
          className="size-6 opacity-70 hover:opacity-100"
          aria-label="Copy JSON"
          onClick={() => void handleCopy()}
        >
          {copied ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
        </Button>
      </div>

      {isValidJson ? (
        <div className="max-h-72 overflow-auto">
          <JsonNode value={parsed} />
        </div>
      ) : (
        <pre className="text-[12px] font-mono whitespace-pre-wrap break-all max-h-72 overflow-auto">
          {rawJson}
        </pre>
      )}
    </div>
  );
}
