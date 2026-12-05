import { CheckCircle2, Lock, MoreVertical, Pencil, Plug, Plus, Trash2, Unplug } from "lucide-react";
import { useEffect, useState } from "react";
import type {
  ConnectionProfile,
  ConnectionTestResult,
  SchemaItem,
  SessionSafetyState,
} from "@/bindings";
import { SchemaExplorer } from "@/components/explorer/SchemaExplorer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface ConnectionSidebarProps {
  connections: ConnectionProfile[];
  isLoading: boolean;
  errorMessage: string | null;
  activeSession: SessionSafetyState | null;
  schemaItems: SchemaItem[];
  schemaLoading: boolean;
  schemaError: string | null;
  selectedSchemaItem: string | null;
  testFeedback: { id: string; result?: ConnectionTestResult; error?: string } | null;
  isConnecting: boolean;
  onNewConnection: () => void;
  onConnect: (id: string) => void;
  onDisconnect: () => void;
  onTest: (id: string) => void;
  onEdit: (conn: ConnectionProfile) => void;
  onDelete: (id: string) => void;
  onRefreshSchema: () => void;
  onSelectSchemaItem: (item: SchemaItem) => void;
}

export function ConnectionSidebar({
  connections,
  isLoading,
  errorMessage,
  activeSession,
  schemaItems,
  schemaLoading,
  schemaError,
  selectedSchemaItem,
  testFeedback,
  isConnecting,
  onNewConnection,
  onConnect,
  onDisconnect,
  onTest,
  onEdit,
  onDelete,
  onRefreshSchema,
  onSelectSchemaItem,
}: ConnectionSidebarProps) {
  const [tab, setTab] = useState<"connections" | "explorer">("connections");

  useEffect(() => {
    if (activeSession) {
      setTab("explorer");
    } else {
      setTab("connections");
    }
  }, [activeSession]);

  return (
    <Tabs
      value={tab}
      onValueChange={(v) => setTab(v as "connections" | "explorer")}
      className="h-full flex flex-col min-h-0"
    >
      <div className="px-3 pt-1 border-b border-border flex items-center justify-between gap-2 shrink-0">
        <TabsList variant="line" className="grid grid-cols-2 flex-1 h-9">
          <TabsTrigger value="connections" className="text-xs">
            Profiles
          </TabsTrigger>
          <TabsTrigger value="explorer" disabled={!activeSession} className="text-xs">
            Explorer
          </TabsTrigger>
        </TabsList>
        <Button
          size="icon"
          variant="ghost"
          className="size-7 shrink-0"
          aria-label="New connection"
          onClick={onNewConnection}
        >
          <Plus className="size-3.5" />
        </Button>
      </div>

      <TabsContent value="connections" className="flex-1 min-h-0 m-0 p-3">
        <ScrollArea className="h-full pr-1">
          {isLoading && <p className="text-xs text-muted-foreground">Loading connections...</p>}

          {errorMessage && (
            <div className="rounded-md border border-destructive/50 bg-destructive/10 p-2.5 text-xs text-destructive mb-2">
              {errorMessage}
            </div>
          )}

          {!isLoading && connections.length === 0 && (
            <div className="rounded-md border border-dashed border-border p-5 text-center text-xs text-muted-foreground space-y-2">
              <p>No saved connections yet.</p>
              <Button size="sm" onClick={onNewConnection}>
                <Plus className="size-3.5" />
                Add Connection
              </Button>
            </div>
          )}

          <div className="space-y-2">
            {connections.map((conn) => {
              const isActive = activeSession?.connectionId === conn.id;
              return (
                <Card
                  key={conn.id}
                  className={`py-0 transition-colors ${isActive ? "border-primary bg-accent/40" : ""}`}
                >
                  <CardContent className="p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate flex items-center gap-1.5">
                          {conn.environment === "prod" && (
                            <Lock className="size-3 text-destructive shrink-0" />
                          )}
                          <span className="truncate">{conn.name}</span>
                        </div>
                        <div className="text-[11px] text-muted-foreground font-mono truncate mt-0.5">
                          {conn.engine === "sqlite"
                            ? conn.database
                            : `${conn.host}:${conn.port}/${conn.database}`}
                        </div>
                      </div>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-6 shrink-0"
                            aria-label={`Actions for ${conn.name}`}
                          >
                            <MoreVertical className="size-3.5" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => onTest(conn.id)}>
                            <CheckCircle2 className="size-3.5" />
                            Test Connection
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => onEdit(conn)}>
                            <Pencil className="size-3.5" />
                            Edit Profile
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onClick={() => onDelete(conn.id)}>
                            <Trash2 className="size-3.5" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    {testFeedback?.id === conn.id && (
                      <div
                        className={`rounded px-2 py-1 text-[11px] ${
                          testFeedback.result?.ok
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                            : "bg-destructive/15 text-destructive"
                        }`}
                      >
                        {testFeedback.result
                          ? `${testFeedback.result.message} (${testFeedback.result.latencyMs}ms)`
                          : testFeedback.error}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <div className="flex items-center gap-1">
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {conn.engine}
                        </Badge>
                        <Badge
                          variant={conn.environment === "prod" ? "destructive" : "secondary"}
                          className="uppercase text-[10px]"
                        >
                          {conn.environment}
                        </Badge>
                      </div>

                      {isActive ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs"
                          onClick={onDisconnect}
                        >
                          <Unplug className="size-3" />
                          Disconnect
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          className="h-7 px-2.5 text-xs"
                          disabled={isConnecting}
                          onClick={() => onConnect(conn.id)}
                        >
                          <Plug className="size-3" />
                          Connect
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </ScrollArea>
      </TabsContent>

      <TabsContent value="explorer" className="flex-1 min-h-0 m-0 p-3 flex flex-col">
        {activeSession ? (
          <SchemaExplorer
            items={schemaItems}
            isLoading={schemaLoading}
            errorMessage={schemaError}
            selectedName={selectedSchemaItem}
            onRefresh={onRefreshSchema}
            onSelect={onSelectSchemaItem}
          />
        ) : (
          <p className="text-xs text-muted-foreground">Connect to a profile to browse objects.</p>
        )}
      </TabsContent>
    </Tabs>
  );
}
