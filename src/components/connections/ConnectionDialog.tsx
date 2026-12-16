import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import type {
  ConnectionInput,
  ConnectionProfile,
  DatabaseEngine,
  EnvironmentTag,
  SshAuthType,
  SslMode,
} from "@/bindings";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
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
  mysql: 3306,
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
  const [readOnlyDefault, setReadOnlyDefault] = useState(false);
  const [sshEnabled, setSshEnabled] = useState(false);
  const [sshHost, setSshHost] = useState("");
  const [sshPort, setSshPort] = useState(22);
  const [sshUsername, setSshUsername] = useState("");
  const [sshAuthType, setSshAuthType] = useState<SshAuthType>("password");
  const [sshKeyPath, setSshKeyPath] = useState("");
  const [sshSecret, setSshSecret] = useState("");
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
      setReadOnlyDefault(editing.readOnlyDefault || editing.environment === "prod");
      setSshEnabled(editing.sshEnabled);
      setSshHost(editing.sshHost);
      setSshPort(editing.sshPort);
      setSshUsername(editing.sshUsername);
      setSshAuthType(editing.sshAuthType);
      setSshKeyPath(editing.sshKeyPath);
      setSshSecret("");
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
      setReadOnlyDefault(false);
      setSshEnabled(false);
      setSshHost("");
      setSshPort(22);
      setSshUsername("");
      setSshAuthType("password");
      setSshKeyPath("");
      setSshSecret("");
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

  const pickSshKeyFile = async () => {
    const picked = await openFileDialog({
      multiple: false,
      filters: [{ name: "SSH private key", extensions: ["pem", "key", "ppk"] }],
    });
    if (typeof picked === "string") setSshKeyPath(picked);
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
      sshEnabled: !isSqlite && sshEnabled,
      sshHost: sshEnabled ? sshHost : "",
      sshPort: sshPort || 22,
      sshUsername: sshEnabled ? sshUsername : "",
      sshAuthType,
      sshKeyPath: sshEnabled && sshAuthType === "privateKey" ? sshKeyPath : "",
      sshSecret: sshEnabled && sshSecret.length > 0 ? sshSecret : null,
      readOnlyDefault: environment === "prod" ? true : readOnlyDefault,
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
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="conn-import-url">Connection URL</Label>
            <div className="flex items-start gap-2">
              <Textarea
                id="conn-import-url"
                rows={2}
                aria-label="Connection URL"
                placeholder="Paste postgres://, mysql://, mongodb://, or sqlite:// URL"
                autoComplete="off"
                value={importUrl}
                onChange={(e) => setImportUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleImportUrl();
                  }
                }}
                className="min-h-14 resize-none font-mono text-xs break-all"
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
                    <SelectItem value="mysql">MySQL</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="conn-name">
                  Connection name <span className="text-destructive">*</span>
                </Label>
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
                  <Label htmlFor="conn-host">
                    Host <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="conn-host"
                    required
                    placeholder="localhost"
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="conn-port">
                    Port <span className="text-destructive">*</span>
                  </Label>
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
              <Label htmlFor="conn-db">
                {isSqlite ? "Database file" : "Default database"}
                <span className="text-destructive"> *</span>
              </Label>
              <Input
                id="conn-db"
                required
                placeholder={isSqlite ? "C:\\data\\local.db" : "e.g. kagaz or postgres"}
                value={database}
                onChange={(e) => setDatabase(e.target.value)}
              />
            </div>
          </section>

          {!isSqlite && (
            <section className="flex flex-col gap-4" aria-labelledby="authentication-heading">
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
                    onValueChange={(v) => {
                      const nextEnv = v as EnvironmentTag;
                      setEnvironment(nextEnv);
                      if (nextEnv === "prod") setReadOnlyDefault(true);
                    }}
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
                  <Label htmlFor="conn-access-mode">
                    Access mode <span className="text-destructive">*</span>
                  </Label>
                  <Select
                    value={environment === "prod" || readOnlyDefault ? "readOnly" : "full"}
                    disabled={environment === "prod"}
                    onValueChange={(v) => setReadOnlyDefault(v === "readOnly")}
                  >
                    <SelectTrigger id="conn-access-mode" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="readOnly">Read-only (Safe)</SelectItem>
                      <SelectItem value="full">Full privileges (Read &amp; Write)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5 sm:col-span-2">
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
              <div className="flex items-center gap-2">
                <Checkbox
                  id="conn-ssh-enabled"
                  checked={sshEnabled}
                  onCheckedChange={(v) => setSshEnabled(v === true)}
                />
                <Label htmlFor="conn-ssh-enabled">Connect through SSH tunnel</Label>
              </div>
              {sshEnabled && (
                <div className="space-y-4 rounded-md border border-border p-3">
                  <div className="grid gap-4 sm:grid-cols-[1fr_110px]">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="conn-ssh-host">
                        SSH host <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="conn-ssh-host"
                        placeholder="jump.example.com"
                        value={sshHost}
                        onChange={(e) => setSshHost(e.target.value)}
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="conn-ssh-port">SSH port</Label>
                      <Input
                        id="conn-ssh-port"
                        type="number"
                        value={sshPort}
                        onChange={(e) => setSshPort(Number(e.target.value))}
                      />
                    </div>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="conn-ssh-user">
                        SSH username <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="conn-ssh-user"
                        autoComplete="username"
                        value={sshUsername}
                        onChange={(e) => setSshUsername(e.target.value)}
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="conn-ssh-auth">SSH authentication</Label>
                      <Select
                        value={sshAuthType}
                        onValueChange={(v) => setSshAuthType(v as SshAuthType)}
                      >
                        <SelectTrigger id="conn-ssh-auth" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="password">Password</SelectItem>
                          <SelectItem value="privateKey">Private key file</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {sshAuthType === "password" ? (
                      <div className="flex flex-col gap-1.5 sm:col-span-2">
                        <Label htmlFor="conn-ssh-password">SSH password</Label>
                        <Input
                          id="conn-ssh-password"
                          type="password"
                          autoComplete="new-password"
                          placeholder={
                            editing?.hasSshSecret
                              ? "Saved — leave blank to keep"
                              : "Enter SSH password"
                          }
                          value={sshSecret}
                          onChange={(e) => setSshSecret(e.target.value)}
                        />
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-col gap-1.5 sm:col-span-2">
                          <Label htmlFor="conn-ssh-key-path">
                            Private key file <span className="text-destructive">*</span>
                          </Label>
                          <div className="flex gap-2">
                            <Input
                              id="conn-ssh-key-path"
                              placeholder="C:\\Users\\you\\.ssh\\id_ed25519"
                              value={sshKeyPath}
                              onChange={(e) => setSshKeyPath(e.target.value)}
                              className="flex-1 font-mono text-xs"
                            />
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => void pickSshKeyFile()}
                            >
                              Browse…
                            </Button>
                          </div>
                        </div>
                        <div className="flex flex-col gap-1.5 sm:col-span-2">
                          <Label htmlFor="conn-ssh-passphrase">Key passphrase (if any)</Label>
                          <Input
                            id="conn-ssh-passphrase"
                            type="password"
                            autoComplete="new-password"
                            placeholder={
                              editing?.hasSshSecret
                                ? "Saved — leave blank to keep"
                                : "Enter passphrase"
                            }
                            value={sshSecret}
                            onChange={(e) => setSshSecret(e.target.value)}
                          />
                        </div>
                      </>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    The database host/port above is reached from the jump host, so use its private
                    address there.
                  </p>
                </div>
              )}
            </section>
          )}

          {isSqlite && (
            <section className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="conn-environment">Environment</Label>
                <Select
                  value={environment}
                  onValueChange={(v) => {
                    const nextEnv = v as EnvironmentTag;
                    setEnvironment(nextEnv);
                    if (nextEnv === "prod") setReadOnlyDefault(true);
                  }}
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
                <Label htmlFor="conn-access-mode-sqlite">
                  Access mode <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={environment === "prod" || readOnlyDefault ? "readOnly" : "full"}
                  disabled={environment === "prod"}
                  onValueChange={(v) => setReadOnlyDefault(v === "readOnly")}
                >
                  <SelectTrigger id="conn-access-mode-sqlite" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="readOnly">Read-only (Safe)</SelectItem>
                    <SelectItem value="full">Full privileges (Read &amp; Write)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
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

          <DialogFooter className="sticky bottom-0 -mx-1 bg-popover px-1 pt-2">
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
