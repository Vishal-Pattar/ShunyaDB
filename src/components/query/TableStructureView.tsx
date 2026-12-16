import { Pencil, Plus, RefreshCw, Table2, Trash2 } from "lucide-react";
import { useState } from "react";
import type { CreateColumnDef, TableColumnInfo } from "@/bindings";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { toUiError, type UiError } from "@/lib/errors";

interface TableStructureViewProps {
  title: string;
  isCollection: boolean;
  isReadOnly?: boolean;
  columns: TableColumnInfo[];
  isLoading: boolean;
  errorMessage: UiError | string | null;
  onRefresh: () => void;
  onOpenData: () => void;
  onDiagnose?: () => void;
  onEditConnection?: () => void;
  onUnlockWrites?: () => void;
  onAddColumn?: (column: CreateColumnDef) => Promise<void>;
  onRenameColumn?: (oldName: string, newName: string) => Promise<void>;
  onDropColumn?: (name: string) => Promise<void>;
}

export function TableStructureView({
  title,
  isCollection,
  isReadOnly = true,
  columns,
  isLoading,
  errorMessage,
  onRefresh,
  onOpenData,
  onDiagnose,
  onEditConnection,
  onUnlockWrites,
  onAddColumn,
  onRenameColumn,
  onDropColumn,
}: TableStructureViewProps) {
  const canEdit = !isReadOnly && !isCollection;
  const [addOpen, setAddOpen] = useState(false);
  const [colName, setColName] = useState("");
  const [colType, setColType] = useState("TEXT");
  const [colNullable, setColNullable] = useState(true);
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [dropConfirmText, setDropConfirmText] = useState("");
  const [actionError, setActionError] = useState<UiError | null>(null);
  const [pending, setPending] = useState(false);

  const handleAdd = async () => {
    if (!onAddColumn || !colName.trim() || !colType.trim()) return;
    setPending(true);
    setActionError(null);
    try {
      await onAddColumn({
        name: colName.trim(),
        dataType: colType.trim(),
        nullable: colNullable,
        isPrimaryKey: false,
      });
      setAddOpen(false);
      setColName("");
      setColType("TEXT");
      setColNullable(true);
    } catch (err) {
      setActionError(toUiError(err));
    } finally {
      setPending(false);
    }
  };

  const handleRename = async () => {
    if (!onRenameColumn || !renameTarget || !renameValue.trim()) return;
    setPending(true);
    setActionError(null);
    try {
      await onRenameColumn(renameTarget, renameValue.trim());
      setRenameTarget(null);
    } catch (err) {
      setActionError(toUiError(err));
    } finally {
      setPending(false);
    }
  };

  const handleDrop = async () => {
    if (!onDropColumn || !dropTarget) return;
    setPending(true);
    setActionError(null);
    try {
      await onDropColumn(dropTarget);
      setDropTarget(null);
    } catch (err) {
      setActionError(toUiError(err));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="h-full w-full flex flex-col min-h-0 overflow-hidden bg-background">
      {(errorMessage || actionError) && (
        <ErrorAlert
          error={errorMessage ?? actionError}
          className="m-3 shrink-0"
          onRetry={onRefresh}
          onDiagnose={onDiagnose}
          onEditConnection={onEditConnection}
          onUnlockWrites={onUnlockWrites}
          onDismiss={actionError ? () => setActionError(null) : undefined}
        />
      )}

      {isLoading ? (
        <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground">
          Loading schema for {title}...
        </div>
      ) : columns.length === 0 ? (
        <div className="flex-1 flex items-center justify-center p-6 text-sm text-muted-foreground">
          {isCollection
            ? "No documents found to infer fields."
            : "No columns found for this object."}
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-auto p-4">
          <div className="rounded-md border border-border">
            <Table className="text-sm">
              <TableHeader>
                <TableRow>
                  <TableHead>{isCollection ? "Field" : "Column"}</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Nullable</TableHead>
                  <TableHead>Default</TableHead>
                  <TableHead>Key</TableHead>
                  {canEdit && <TableHead className="w-24 text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody className="font-mono">
                {columns.map((col) => (
                  <TableRow key={col.name}>
                    <TableCell className="font-medium text-foreground">{col.name}</TableCell>
                    <TableCell className="text-primary">{col.dataType}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {col.nullable ? "YES" : "NO"}
                    </TableCell>
                    <TableCell className="text-muted-foreground max-w-xs truncate">
                      {col.defaultValue ?? "—"}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        {col.isPrimaryKey && (
                          <Badge
                            variant="outline"
                            className="border-amber-500/40 text-amber-500 text-xs uppercase"
                          >
                            PK
                          </Badge>
                        )}
                        {col.isForeignKey && (
                          <Badge
                            variant="outline"
                            className="border-sky-500/40 text-sky-500 text-xs uppercase"
                          >
                            FK
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    {canEdit && (
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-0.5">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-7"
                                aria-label={`Rename ${col.name}`}
                                onClick={() => {
                                  setActionError(null);
                                  setRenameTarget(col.name);
                                  setRenameValue(col.name);
                                }}
                              >
                                <Pencil className="size-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Rename column</TooltipContent>
                          </Tooltip>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-7 text-destructive hover:text-destructive"
                                aria-label={`Drop ${col.name}`}
                                onClick={() => {
                                  setActionError(null);
                                  setDropTarget(col.name);
                                }}
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Drop column</TooltipContent>
                          </Tooltip>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <div className="h-11 shrink-0 border-t border-border bg-sidebar px-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-xs font-mono font-medium truncate">{title}</span>
          <span className="text-xs font-mono text-muted-foreground shrink-0">
            {columns.length} {isCollection ? "fields" : "columns"}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {canEdit && onAddColumn && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              onClick={() => {
                setActionError(null);
                setAddOpen(true);
              }}
            >
              <Plus className="size-3.5" />
              Add column
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            onClick={onOpenData}
          >
            <Table2 className="size-3.5" />
            Data
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7"
            aria-label="Refresh schema"
            disabled={isLoading}
            onClick={onRefresh}
          >
            <RefreshCw className={`size-3.5 ${isLoading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add column</DialogTitle>
            <DialogDescription>Add a new column to {title}.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAdd();
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="add-col-name">
                Column name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="add-col-name"
                required
                value={colName}
                onChange={(e) => setColName(e.target.value)}
                placeholder="e.g. status"
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="add-col-type">
                Data type <span className="text-destructive">*</span>
              </Label>
              <Input
                id="add-col-type"
                required
                value={colType}
                onChange={(e) => setColType(e.target.value)}
                placeholder="e.g. TEXT, INTEGER, BOOLEAN, JSONB"
                className="font-mono"
              />
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="add-col-nullable"
                checked={colNullable}
                onCheckedChange={(v) => setColNullable(v === true)}
              />
              <Label htmlFor="add-col-nullable">Nullable</Label>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending || !colName.trim()}>
                Add column
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(renameTarget)} onOpenChange={(open) => !open && setRenameTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename column</DialogTitle>
            <DialogDescription>Rename column {renameTarget}.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleRename();
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="rename-col-name">
                New name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="rename-col-name"
                required
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                className="font-mono"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRenameTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending || !renameValue.trim()}>
                Rename
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(dropTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setDropTarget(null);
            setDropConfirmText("");
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Drop column &ldquo;{dropTarget}&rdquo;?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the column and all its data from {title}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="drop-col-confirm" className="text-xs">
              Type <span className="font-mono font-semibold">{dropTarget}</span> to confirm{" "}
              <span className="text-destructive">*</span>
            </Label>
            <Input
              id="drop-col-confirm"
              value={dropConfirmText}
              onChange={(e) => setDropConfirmText(e.target.value)}
              placeholder={dropTarget ?? ""}
              className="h-8 font-mono text-xs"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={pending || dropConfirmText.trim() !== (dropTarget ?? "")}
              onClick={() => void handleDrop()}
            >
              Drop column
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
