import { X } from "lucide-react";
import { useEffect, useState } from "react";
import type {
  ConnectionInput,
  ConnectionProfile,
  DatabaseEngine,
  EnvironmentTag,
  SslMode,
} from "@/bindings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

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

  useEffect(() => {
    if (!open) return;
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

  if (!open) return null;

  const isSqlite = engine === "sqlite";

  const handleEngineChange = (next: DatabaseEngine) => {
    setEngine(next);
    if (!editing) {
      setPort(DEFAULT_PORTS[next]);
      setHost(next === "sqlite" ? "local" : "127.0.0.1");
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
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="conn-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div className="w-full max-w-md rounded-lg border border-border bg-card text-card-foreground shadow-lg">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h2 id="conn-dialog-title" className="text-sm font-semibold">
            {editing ? "Edit Connection" : "New Connection"}
          </h2>
          <Button variant="ghost" size="icon" aria-label="Close dialog" onClick={onClose}>
            <X className="size-4" />
          </Button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5 p-5">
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

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="conn-engine">Engine</Label>
              <select
                id="conn-engine"
                value={engine}
                onChange={(e) => handleEngineChange(e.target.value as DatabaseEngine)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="sqlite">SQLite</option>
                <option value="postgres">PostgreSQL</option>
                <option value="mongoDb">MongoDB</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="conn-env">Environment</Label>
              <select
                id="conn-env"
                value={environment}
                onChange={(e) => setEnvironment(e.target.value as EnvironmentTag)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="dev">dev</option>
                <option value="staging">staging</option>
                <option value="prod">prod (read-only default)</option>
              </select>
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
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="conn-user">Username</Label>
                  <Input
                    id="conn-user"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="conn-ssl">SSL / TLS Mode</Label>
                  <select
                    id="conn-ssl"
                    value={sslMode}
                    onChange={(e) => setSslMode(e.target.value as SslMode)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="disable">disable</option>
                    <option value="prefer">prefer</option>
                    <option value="require">require</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="conn-secret">
                  Password / Connection URI{" "}
                  <span className="text-muted-foreground font-normal">
                    (stored in Windows Credential Manager)
                  </span>
                </Label>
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

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSaving}>
              {isSaving ? "Saving..." : editing ? "Save Changes" : "Create Connection"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
