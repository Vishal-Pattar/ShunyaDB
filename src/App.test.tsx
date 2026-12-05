import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands } from "@/bindings";
import { TooltipProvider } from "@/components/ui/tooltip";
import App from "./App";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count, estimateSize }: { count: number; estimateSize: () => number }) => ({
    getTotalSize: () => count * estimateSize(),
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        start: index * estimateSize(),
        size: estimateSize(),
        end: (index + 1) * estimateSize(),
      })),
  }),
}));

vi.mock("@/components/query/CodeMirrorEditor", () => ({
  default: () => <textarea aria-label="Query editor" />,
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
      environment: "prod",
      isReadOnly: true,
      prodWritesUnlocked: false,
    }),
    listAuditLog: vi.fn().mockResolvedValue([]),
    listSchemaItems: vi
      .fn()
      .mockResolvedValue([{ schema: "public", name: "events", kind: "table" }]),
    executeQuery: vi.fn().mockResolvedValue({
      type: "relational",
      data: { columns: [], rows: [], page: 0, pageSize: 50, hasMore: false, elapsedMs: 2 },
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

  it("previews selected tables and opens Command Palette on Ctrl+K", async () => {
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
      expect(screen.getAllByText("Prod Analytics").length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.getByText("Read-Only Enforced")).toBeInTheDocument();

    const table = await screen.findByTitle("Click to preview rows");
    fireEvent.click(table);
    await waitFor(() => {
      expect(commands.executeQuery).toHaveBeenCalledWith(
        expect.objectContaining({
          query: "SELECT * FROM public.events LIMIT 100;",
          collection: null,
          mongoOperation: null,
          page: 0,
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
