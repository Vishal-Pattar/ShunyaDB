import { LoaderCircle, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  commands,
  type DatabaseEngine,
  type SchemaItem,
  type TruncateTableDependencies,
} from "@/bindings";
import { ErrorAlert } from "@/components/ErrorAlert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import { toUiError, type UiError } from "@/lib/errors";

interface TruncateObjectsDialogProps {
  open: boolean;
  connectionId: string;
  databaseName: string;
  engine: DatabaseEngine;
  items: SchemaItem[];
  initialSelectedKeys: string[];
  onOpenChange: (open: boolean) => void;
  onTruncated: () => void;
}

function itemKey(item: Pick<SchemaItem, "schema" | "name">): string {
  return `${item.schema}.${item.name}`;
}

export function TruncateObjectsDialog({
  open,
  connectionId,
  databaseName,
  engine,
  items,
  initialSelectedKeys,
  onOpenChange,
  onTruncated,
}: TruncateObjectsDialogProps) {
  const truncatableItems = useMemo(() => items.filter((i) => i.kind !== "view"), [items]);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [filter, setFilter] = useState("");
  const [cascade, setCascade] = useState(false);
  const [deps, setDeps] = useState<TruncateTableDependencies[]>([]);
  const [checkingDeps, setCheckingDeps] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [error, setError] = useState<UiError | null>(null);

  const objectWord = engine === "mongoDb" ? "collection" : "table";

  useEffect(() => {
    if (!open) return;
    setSelectedKeys(initialSelectedKeys);
    setFilter("");
    setCascade(false);
    setConfirmText("");
    setDeps([]);
    setError(null);
  }, [open, initialSelectedKeys]);

  const selectedTargets = useMemo(() => {
    const selectedSet = new Set(selectedKeys);
    return truncatableItems
      .filter((i) => selectedSet.has(itemKey(i)))
      .map((i) => ({ schema: i.schema, name: i.name }));
  }, [truncatableItems, selectedKeys]);

  const requiredConfirmText =
    selectedTargets.length === 1 ? (selectedTargets[0]?.name ?? "") : databaseName;
  const isConfirmed = requiredConfirmText.length > 0 && confirmText.trim() === requiredConfirmText;

  useEffect(() => {
    if (!open || engine === "mongoDb" || selectedTargets.length === 0) {
      setDeps([]);
      setCheckingDeps(false);
      return;
    }
    let cancelled = false;
    setCheckingDeps(true);
    void commands
      .inspectTruncateDependencies(connectionId, selectedTargets)
      .then((res) => {
        if (!cancelled) setDeps(res);
      })
      .catch(() => {
        if (!cancelled) setDeps([]);
      })
      .finally(() => {
        if (!cancelled) setCheckingDeps(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, engine, connectionId, selectedTargets]);

  const filteredItems = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return truncatableItems;
    return truncatableItems.filter(
      (i) => i.name.toLowerCase().includes(q) || i.schema.toLowerCase().includes(q),
    );
  }, [truncatableItems, filter]);

  const toggleKey = (key: string, checked: boolean) => {
    setSelectedKeys((prev) => {
      if (checked) return prev.includes(key) ? prev : [...prev, key];
      return prev.filter((k) => k !== key);
    });
  };

  const handleConfirm = async () => {
    if (selectedTargets.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await commands.truncateSchemaObjects({
        connectionId,
        targets: selectedTargets,
        cascade: engine === "postgres" ? cascade : false,
        destructiveConfirmed: true,
      });
      onOpenChange(false);
      onTruncated();
    } catch (err) {
      setError(toUiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const allSelected =
    truncatableItems.length > 0 && selectedKeys.length === truncatableItems.length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Truncate {objectWord}s</DialogTitle>
          <DialogDescription>
            Remove all rows from selected {objectWord}s in{" "}
            <span className="font-mono font-medium">{databaseName}</span> without deleting their
            structure.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder={`Filter ${truncatableItems.length} ${objectWord}s...`}
                className="h-8 pl-8 text-xs"
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant={allSelected ? "secondary" : "outline"}
              className="h-8 px-2.5 text-xs"
              onClick={() => setSelectedKeys(truncatableItems.map(itemKey))}
            >
              All ({truncatableItems.length})
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-8 px-2 text-xs"
              disabled={selectedKeys.length === 0}
              onClick={() => setSelectedKeys([])}
            >
              Clear
            </Button>
          </div>

          <ScrollArea className="h-56 rounded-md border border-border p-2">
            {filteredItems.length === 0 ? (
              <p className="p-2 text-xs text-muted-foreground">No matching {objectWord}s.</p>
            ) : (
              <div className="space-y-1">
                {filteredItems.map((item) => {
                  const key = itemKey(item);
                  const label =
                    item.kind === "collection" || item.schema === "main" ? item.name : key;
                  const isChecked = selectedKeys.includes(key);
                  const checkboxId = `truncate-${key}`;
                  return (
                    <div
                      key={key}
                      className="flex items-center gap-2.5 rounded px-2 py-1.5 text-xs font-mono hover:bg-muted/60"
                    >
                      <Checkbox
                        id={checkboxId}
                        checked={isChecked}
                        onCheckedChange={(checked) => toggleKey(key, Boolean(checked))}
                      />
                      <Label
                        htmlFor={checkboxId}
                        className="min-w-0 flex-1 truncate text-xs font-mono font-normal cursor-pointer"
                      >
                        {label}
                      </Label>
                    </div>
                  );
                })}
              </div>
            )}
          </ScrollArea>

          {checkingDeps && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <LoaderCircle className="size-3.5 animate-spin" />
              Checking foreign-key dependencies...
            </div>
          )}

          {!checkingDeps && deps.length > 0 && (
            <div
              role="status"
              className="rounded-md border border-amber-500/45 bg-amber-500/10 p-2.5 text-xs space-y-2"
            >
              <div className="font-semibold text-amber-600 dark:text-amber-400">
                Foreign-key dependencies detected
              </div>
              <ul className="space-y-1 text-[11px] font-mono text-foreground">
                {deps.map((dep) => (
                  <li key={`${dep.schema}.${dep.name}`}>
                    <span className="font-semibold">
                      {dep.schema === "main" ? dep.name : `${dep.schema}.${dep.name}`}
                    </span>{" "}
                    ← referenced by {dep.referencedBy.join(", ")}
                  </li>
                ))}
              </ul>
              {engine === "postgres" && (
                <div className="flex items-center gap-2 pt-0.5">
                  <Checkbox
                    id="truncate-cascade"
                    checked={cascade}
                    onCheckedChange={(checked) => setCascade(Boolean(checked))}
                  />
                  <Label htmlFor="truncate-cascade" className="text-xs font-normal cursor-pointer">
                    Truncate dependent tables too (CASCADE)
                  </Label>
                </div>
              )}
            </div>
          )}

          {error && <ErrorAlert error={error} onDismiss={() => setError(null)} />}

          {selectedTargets.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="truncate-confirm-input" className="text-xs">
                Type <span className="font-mono font-semibold">{requiredConfirmText}</span> to
                confirm <span className="text-destructive">*</span>
              </Label>
              <Input
                id="truncate-confirm-input"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={requiredConfirmText}
                className="h-8 font-mono text-xs"
              />
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={submitting || selectedTargets.length === 0 || !isConfirmed}
            onClick={() => void handleConfirm()}
          >
            {submitting
              ? "Truncating..."
              : selectedTargets.length === 0
                ? `Select ${objectWord}s`
                : `Truncate ${selectedTargets.length} ${objectWord}${selectedTargets.length === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
