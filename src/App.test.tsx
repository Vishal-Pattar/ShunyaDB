import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands } from "@/bindings";
import { TooltipProvider } from "@/components/ui/tooltip";
import App from "./App";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 28,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        start: index * 28,
        end: (index + 1) * 28,
        size: 28,
        key: index,
      })),
  }),
}));

vi.mock("@/bindings", () => ({
  commands: {
    listConnections: vi.fn().mockResolvedValue([
      {
        id: "conn-prod-1",
        name: "Prod Analytics",
        engine: "postgres",
        host: "db.prod.internal",
        port: 5432,
        database: "analytics",
        username: "readonly",
        environment: "prod",
        sslMode: "require",
        readOnlyDefault: true,
        hasSecret: true,
        createdAt: "2026-12-05T00:00:00Z",
        updatedAt: "2026-12-05T00:00:00Z",
      },
    ]),
    getActiveSession: vi.fn().mockResolvedValue({
      connectionId: "conn-prod-1",
      connectionName: "Prod Analytics",
      database: "analytics",
      environment: "prod",
      isReadOnly: true,
      prodWritesUnlocked: false,
    }),
    listServerDatabases: vi.fn().mockResolvedValue([]),
    listAuditLog: vi.fn().mockResolvedValue({ entries: [], total: 0 }),
    listSchemaItems: vi
      .fn()
      .mockResolvedValue([{ schema: "public", name: "events", kind: "table" }]),
    getTableStructure: vi.fn().mockResolvedValue([]),
    createSchemaObject: vi.fn().mockResolvedValue(null),
    renameSchemaObject: vi.fn().mockResolvedValue(null),
    dropSchemaObject: vi.fn().mockResolvedValue(null),
    alterTableColumn: vi.fn().mockResolvedValue(null),
    executeQuery: vi.fn().mockResolvedValue({
      type: "relational",
      data: {
        columns: [{ name: "id", dataType: "int4" }],
        rows: [[{ kind: "int", value: 1 }]],
        page: 0,
        pageSize: 100,
        hasMore: false,
        elapsedMs: 4,
      },
    }),
    cancelQuery: vi.fn(),
    listQueryHistory: vi.fn().mockResolvedValue([]),
    listSavedQueries: vi.fn().mockResolvedValue([]),
  },
}));

describe("App", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders without topbar, opens table tab with 100-row preview, and opens Command Palette on Ctrl+K", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <App />
        </TooltipProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /unlock writes/i })).toBeInTheDocument();
    });

    expect(screen.queryByRole("banner")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Query 1" })).toBeInTheDocument();

    const tableBtn = await screen.findByText("events");
    fireEvent.click(tableBtn);
    expect(commands.executeQuery).not.toHaveBeenCalled();

    fireEvent.doubleClick(tableBtn);

    await waitFor(() => {
      expect(commands.executeQuery).toHaveBeenCalledWith(
        expect.objectContaining({
          query: "SELECT * FROM public.events",
          pageSize: 100,
        }),
      );
    });

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText("Type a command or connection name..."),
      ).toBeInTheDocument();
    });
  });
});
