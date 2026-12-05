import { useEffect, useState } from "react";
import type {
  ConnectionInput,
  ConnectionProfile,
  DatabaseEngine,
  EnvironmentTag,
  SslMode,
} from "@/bindings";
import { Button } from "@/components/ui/button";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { parseConnectionUrl } from "@/lib/parseConnectionUrl";

interface ConnectionDialogProps {
  open: boolean;
  editing: ConnectionProfile | null;
  onClose: () => void;
  onSave: (input: ConnectionInput) => Promise<void>;
  isSaving: boolean;
  errorMessage: string | null;
}

const DEFAULT_PORTS: Record<DatabaseEngine, number> = {
  postgres: 5432,
  mongoDb: 27017,
  sqlite: 0,
};

export function ConnectionDialog({
  open,
  editing,
  onClose,
  onSave,
  isSaving,
  errorMessage,
}: ConnectionDialogProps) {
  const [name, setName] = useState("");
  const [engine, setEngine] = useState<DatabaseEngine>("sqlite");
  const [host, setHost] = useState("127.0.0.1");
  const [port, setPort] = useState(0);
  const [database, setDatabase] = useState("");
  const [username, setUsername] = useState("");
  const [environment, setEnvironment] = useState<EnvironmentTag>("dev");
  const [sslMode, setSslMode] = useState<SslMode>("prefer");
  const [secret, setSecret] = useState("");
  const [importUrl, setImportUrl] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setImportUrl("");
    setUrlError(null);
    if (editing) {
      setName(editing.name);
      setEngine(editing.engine);
      setHost(editing.host);
      setPort(editing.port);
      setDatabase(editing.database);
      setUsername(editing.username);
      setEnvironment(editing.environment);
      setSslMode(editing.sslMode);
      setSecret("");
    } else {
      setName("");
      setEngine("sqlite");
      setHost("localhost");
      setPort(0);
      setDatabase("");
      setUsername("");
      setEnvironment("dev");
      setSslMode("prefer");
      setSecret("");
    }
  }, [open, editing]);

  const isSqlite = engine === "sqlite";

  const handleEngineChange = (next: DatabaseEngine) => {
    setEngine(next);
    if (!editing) {
      setPort(DEFAULT_PORTS[next]);
      setHost(next === "sqlite" ? "local" : "127.0.0.1");
    }
  };

  const handleImportUrl = (raw?: string) => {
    setUrlError(null);
    try {
      const parsed = parseConnectionUrl(raw ?? importUrl);
      if (!name.trim()) setName(parsed.name);
      setEngine(parsed.engine);
      setHost(parsed.host);
      setPort(parsed.port);
      setDatabase(parsed.database);
      setUsername(parsed.username);
      setSslMode(parsed.sslMode);
      setSecret(parsed.secret);
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : "Could not parse URL");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave({
      id: editing?.id ?? null,
      name,
      engine,
      host: isSqlite ? "local" : host,
      port: isSqlite ? 0 : port,
      database,
      username: isSqlite ? "" : username,
      environment,
      sslMode: isSqlite ? "disable" : sslMode,
      secret: secret.length > 0 ? secret : null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit Connection" : "New Connection"}</DialogTitle>
          <DialogDescription>
            Secrets are stored exclusively in Windows Credential Manager.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          <div className="space-y-1.5 rounded-md border border-border bg-muted/30 p-2.5">
            <Label htmlFor="conn-import-url">Quick Import from URL</Label>
            <div className="flex items-center gap-1.5">
              <Input
                id="conn-import-url"
                type="password"
                placeholder="postgres://... or mongodb+srv://... or sqlite:///..."
                value={importUrl}
                onChange={(e) => setImportUrl(e.target.value)}
                className="h-8 text-xs font-mono"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-8 text-xs shrink-0"
                disabled={!importUrl.trim()}
                onClick={() => handleImportUrl()}
              >
                Import
              </Button>
            </div>
            {urlError && <p className="text-[11px] text-destructive">{urlError}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="conn-name">Connection Name</Label>
            <Input
              id="conn-name"
              required
              placeholder="Local SQLite / Prod Postgres"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Engine</Label>
              <Select value={engine} onValueChange={(v) => handleEngineChange(v as DatabaseEngine)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="sqlite">SQLite</SelectItem>
                  <SelectItem value="postgres">PostgreSQL</SelectItem>
                  <SelectItem value="mongoDb">MongoDB</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Environment</Label>
              <Select
                value={environment}
                onValueChange={(v) => setEnvironment(v as EnvironmentTag)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="dev">dev</SelectItem>
                  <SelectItem value="staging">staging</SelectItem>
                  <SelectItem value="prod">prod (read-only default)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {!isSqlite && (
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2 space-y-1.5">
                <Label htmlFor="conn-host">Host</Label>
                <Input
                  id="conn-host"
                  required
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="conn-port">Port</Label>
                <Input
                  id="conn-port"
                  type="number"
                  min={1}
                  max={65535}
                  required
                  value={port}
                  onChange={(e) => setPort(Number(e.target.value))}
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="conn-db">{isSqlite ? "SQLite File Path" : "Database Name"}</Label>
            <Input
              id="conn-db"
              required
              placeholder={isSqlite ? "K:\\data\\local.db" : "postgres"}
              value={database}
              onChange={(e) => setDatabase(e.target.value)}
            />
          </div>

          {!isSqlite && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="conn-user">Username</Label>
                  <Input
                    id="conn-user"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>SSL / TLS Mode</Label>
                  <Select value={sslMode} onValueChange={(v) => setSslMode(v as SslMode)}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="disable">disable</SelectItem>
                      <SelectItem value="prefer">prefer</SelectItem>
                      <SelectItem value="require">require</SelectItem>
                      <SelectItem value="verifyFull">verify-full</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="conn-secret">Password / Connection URI</Label>
                <Input
                  id="conn-secret"
                  type="password"
                  placeholder={
                    editing?.hasSecret ? "•••••••• (leave blank to keep)" : "Enter secret"
                  }
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                />
              </div>
            </>
          )}

          {errorMessage && (
            <div className="rounded-md border border-destructive/50 bg-destructive/10 p-2.5 text-xs text-destructive">
              {errorMessage}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSaving}>
              {isSaving ? "Saving..." : editing ? "Save Changes" : "Create Connection"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
