import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import App from "./App";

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
    executeQuery: vi.fn(),
    cancelQuery: vi.fn(),
    listQueryHistory: vi.fn().mockResolvedValue([]),
    listSavedQueries: vi.fn().mockResolvedValue([]),
  },
}));

describe("App", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders saved connections, prod banner, and opens Command Palette on Ctrl+K", async () => {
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

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText("Type a command or connection name..."),
      ).toBeInTheDocument();
    });
  });
});
