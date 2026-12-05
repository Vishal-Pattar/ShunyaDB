import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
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
  },
}));

describe("App", () => {
  it("renders saved connections and persistent prod read-only banner", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getAllByText("Prod Analytics").length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.getByText("Read-Only Enforced")).toBeInTheDocument();
  });
});
