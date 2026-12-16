import { Braces, Check, Copy } from "lucide-react";
import { useState } from "react";
import type { DocumentPage } from "@/bindings";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { JsonInspector, shellSyntaxValue } from "./JsonInspector";

interface DocumentListProps {
  data: DocumentPage;
  readOnly?: boolean;
  dark?: boolean;
  className?: string;
  onMongoDocumentAction?: (operation: string, queryText: string) => void;
  expandAllSignal?: { expanded: boolean; nonce: number } | null;
  onFieldQuery?: (fieldPath: string, value: unknown) => void;
  fieldQueryActive?: (fieldPath: string, value: unknown) => boolean;
}

/**
 * Compass list-view semantics: build an `updateOne` envelope carrying only
 * `$set` (changed/new top-level fields) and `$unset` (removed fields), so
 * inline edits never overwrite untouched fields. Returns null when unchanged.
 */
export function buildUpdateOneQuery(
  original: Record<string, unknown>,
  edited: Record<string, unknown>,
): string | null {
  const set: Record<string, unknown> = {};
  const unset: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(edited)) {
    if (key === "_id") continue;
    if (JSON.stringify(original[key]) !== JSON.stringify(value)) {
      set[key] = value;
    }
  }
  for (const key of Object.keys(original)) {
    if (key !== "_id" && !(key in edited)) {
      unset[key] = "";
    }
  }
  if (Object.keys(set).length === 0 && Object.keys(unset).length === 0) return null;
  const update: Record<string, unknown> = {};
  if (Object.keys(set).length > 0) update.$set = set;
  if (Object.keys(unset).length > 0) update.$unset = unset;
  return JSON.stringify({ filter: { _id: edited._id }, update });
}

export function DocumentList({
  data,
  readOnly = false,
  dark = false,
  className,
  onMongoDocumentAction,
  expandAllSignal,
  onFieldQuery,
  fieldQueryActive,
}: DocumentListProps) {
  const [deleteTarget, setDeleteTarget] = useState<Record<string, unknown> | null>(null);

  if (data.documents.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-10 text-muted-foreground">
        <Braces className="size-6 opacity-50" />
        <p className="text-xs">0 documents matched.</p>
      </div>
    );
  }

  return (
    <>
      <ScrollArea className={className ?? "h-full p-3"}>
        <div className="space-y-2.5">
          {data.documents.map((doc) => (
            <JsonInspector
              key={doc}
              rawJson={doc}
              readOnly={readOnly}
              dark={dark}
              expandAllSignal={expandAllSignal}
              onFieldQuery={onFieldQuery}
              fieldQueryActive={fieldQueryActive}
              onEdit={
                onMongoDocumentAction
                  ? (document) => {
                      let original: Record<string, unknown> = {};
                      try {
                        original = JSON.parse(doc) as Record<string, unknown>;
                      } catch {
                        original = {};
                      }
                      const query = buildUpdateOneQuery(original, document);
                      if (query) onMongoDocumentAction("updateOne", query);
                    }
                  : undefined
              }
              onReplace={
                onMongoDocumentAction
                  ? (document) => {
                      if (!("_id" in document)) return;
                      onMongoDocumentAction(
                        "replaceOne",
                        JSON.stringify({ filter: { _id: document._id }, replacement: document }),
                      );
                    }
                  : undefined
              }
              onDuplicate={
                onMongoDocumentAction
                  ? (document) => {
                      const { _id: _ignored, ...copy } = document;
                      onMongoDocumentAction("insertOne", JSON.stringify(copy));
                    }
                  : undefined
              }
              onDelete={
                onMongoDocumentAction
                  ? (documentId) => {
                      let parsed: Record<string, unknown> = {};
                      try {
                        parsed = JSON.parse(doc) as Record<string, unknown>;
                      } catch {
                        parsed = {};
                      }
                      setDeleteTarget({ ...parsed, _id: documentId as unknown });
                    }
                  : undefined
              }
            />
          ))}
        </div>
      </ScrollArea>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete document?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes document{" "}
              <span className="font-mono font-semibold">
                {typeof deleteTarget?._id === "object"
                  ? JSON.stringify(deleteTarget._id)
                  : String(deleteTarget?._id ?? "")}
              </span>
              . This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (!deleteTarget || !onMongoDocumentAction) return;
                onMongoDocumentAction("deleteOne", JSON.stringify({ _id: deleteTarget._id }));
                setDeleteTarget(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function JsonDocumentCard({ raw }: { raw: string }) {
  const [copied, setCopied] = useState(false);
  let pretty = raw;
  try {
    pretty = JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    pretty = raw;
  }
  const copyShellSyntax = async () => {
    try {
      await navigator.clipboard.writeText(shellSyntaxValue(JSON.parse(raw)));
    } catch {
      await navigator.clipboard?.writeText(pretty).catch(() => undefined);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="group relative rounded-lg border border-border bg-card px-4 py-3">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Copy document to clipboard"
            className="absolute top-2 right-2 opacity-0 transition-opacity group-hover:opacity-100"
            onClick={() => void copyShellSyntax()}
          >
            {copied ? <Check className="text-primary" /> : <Copy />}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{copied ? "Copied!" : "Copy to clipboard"}</TooltipContent>
      </Tooltip>
      <pre className="overflow-x-auto font-mono text-sm leading-6">{pretty}</pre>
    </div>
  );
}

/**
 * Compass E-JSON view: documents as pretty-printed Extended JSON cards.
 */
export function DocumentJsonList({
  documents,
  className,
}: {
  documents: string[];
  className?: string;
}) {
  if (documents.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-10 text-muted-foreground">
        <Braces className="size-6 opacity-50" />
        <p className="text-xs">0 documents matched.</p>
      </div>
    );
  }
  return (
    <ScrollArea className={className ?? "h-full p-3"}>
      <div className="space-y-2.5">
        {documents.map((doc) => (
          <JsonDocumentCard key={doc} raw={doc} />
        ))}
      </div>
    </ScrollArea>
  );
}
