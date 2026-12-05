import { LoaderCircle } from "lucide-react";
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

function redactUrlCredentials(value: string): string {
  return value.replace(
    /^([a-z][a-z\d+.-]*:\/\/)([^/?#@]+)@/i,
    (_match, scheme: string, credentials: string) =>
      `${scheme}${credentials.includes(":") ? "*****:*****" : "*****"}@`,
  );
}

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
  const [isImportUrlFocused, setIsImportUrlFocused] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setImportUrl("");
    setIsImportUrlFocused(false);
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
      <DialogContent className="flex max-h-[90vh] flex-col gap-5 overflow-y-auto sm:max-w-xl">
        <DialogHeader className="pr-8">
          <DialogTitle>{editing ? "Edit connection" : "Add a database connection"}</DialogTitle>
          <DialogDescription>
            Credentials are stored in Windows Credential Manager.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-5">
          <details className="group rounded-lg border border-border bg-muted/30 px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium marker:text-muted-foreground">
              Import connection URL
            </summary>
            <div className="mt-3 flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <Input
                  id="conn-import-url"
                  type="text"
                  aria-label="Connection URL"
                  placeholder="Paste connection URL"
                  autoComplete="off"
                  value={isImportUrlFocused ? importUrl : redactUrlCredentials(importUrl)}
                  onFocus={() => setIsImportUrlFocused(true)}
                  onBlur={() => setIsImportUrlFocused(false)}
                  onChange={(e) => setImportUrl(e.target.value)}
                  className="font-mono"
                />
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!importUrl.trim()}
                  onClick={() => handleImportUrl()}
                >
                  Import
                </Button>
              </div>
              {urlError && (
                <p role="alert" className="text-sm text-destructive">
                  {urlError}
                </p>
              )}
            </div>
          </details>

          <section className="flex flex-col gap-4" aria-labelledby="connection-details-heading">
            <div>
              <h3 id="connection-details-heading" className="text-sm font-semibold">
                Connection details
              </h3>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="conn-engine">Database type</Label>
                <Select
                  value={engine}
                  onValueChange={(v) => handleEngineChange(v as DatabaseEngine)}
                >
                  <SelectTrigger id="conn-engine" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="sqlite">SQLite</SelectItem>
                    <SelectItem value="postgres">PostgreSQL</SelectItem>
                    <SelectItem value="mongoDb">MongoDB</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="conn-name">Connection name</Label>
                <Input
                  id="conn-name"
                  required
                  placeholder="e.g. Local development"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            </div>

            {!isSqlite && (
              <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="conn-host">Host</Label>
                  <Input
                    id="conn-host"
                    required
                    placeholder="localhost"
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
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

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="conn-db">{isSqlite ? "Database file" : "Database name"}</Label>
              <Input
                id="conn-db"
                required
                placeholder={isSqlite ? "C:\\data\\local.db" : "e.g. app_database"}
                value={database}
                onChange={(e) => setDatabase(e.target.value)}
              />
            </div>
          </section>

          {!isSqlite && (
            <section
              className="flex flex-col gap-4 border-t border-border pt-4"
              aria-labelledby="authentication-heading"
            >
              <div>
                <h3 id="authentication-heading" className="text-sm font-semibold">
                  Authentication & security
                </h3>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="conn-user">Username</Label>
                  <Input
                    id="conn-user"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="conn-secret">Password or connection URI</Label>
                  <Input
                    id="conn-secret"
                    type="password"
                    autoComplete="new-password"
                    placeholder={
                      editing?.hasSecret ? "Saved — leave blank to keep" : "Enter password or URI"
                    }
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="conn-environment">Environment</Label>
                  <Select
                    value={environment}
                    onValueChange={(v) => setEnvironment(v as EnvironmentTag)}
                  >
                    <SelectTrigger id="conn-environment" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="dev">Development</SelectItem>
                      <SelectItem value="staging">Staging</SelectItem>
                      <SelectItem value="prod">Production (read-only)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="conn-ssl">SSL / TLS mode</Label>
                  <Select value={sslMode} onValueChange={(v) => setSslMode(v as SslMode)}>
                    <SelectTrigger id="conn-ssl" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="disable">Disabled</SelectItem>
                      <SelectItem value="prefer">Prefer TLS</SelectItem>
                      <SelectItem value="require">Require TLS</SelectItem>
                      <SelectItem value="verifyFull">Verify server certificate</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </section>
          )}

          {isSqlite && (
            <section className="flex flex-col gap-1.5 border-t border-border pt-4">
              <Label htmlFor="conn-environment">Environment</Label>
              <Select
                value={environment}
                onValueChange={(v) => setEnvironment(v as EnvironmentTag)}
              >
                <SelectTrigger id="conn-environment" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="dev">Development</SelectItem>
                  <SelectItem value="staging">Staging</SelectItem>
                  <SelectItem value="prod">Production (read-only)</SelectItem>
                </SelectContent>
              </Select>
            </section>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {errorMessage}
            </div>
          )}

          <DialogFooter className="sticky bottom-0 -mx-1 border-t border-border bg-popover px-1 pt-4">
            <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSaving}>
              {isSaving && <LoaderCircle className="animate-spin" data-icon="inline-start" />}
              {isSaving ? "Saving…" : editing ? "Save connection" : "Add connection"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
