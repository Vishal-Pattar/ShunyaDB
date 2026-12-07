import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SchemaExplorer } from "./SchemaExplorer";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 36,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        start: index * 36,
        end: (index + 1) * 36,
        size: 36,
        key: index,
      })),
  }),
}));

describe("SchemaExplorer", () => {
  afterEach(cleanup);

  it("groups multi-schema tables into collapsible folders with public expanded by default", () => {
    render(
      <TooltipProvider>
        <SchemaExplorer
          items={[
            { schema: "pgmq", name: "q_tasks", kind: "table" },
            { schema: "public", name: "users", kind: "table" },
          ]}
          objectType="tables"
          isLoading={false}
          errorMessage={null}
          selectedName={null}
          onRefresh={vi.fn()}
          onSelect={vi.fn()}
          onOpen={vi.fn()}
          onViewSchema={vi.fn()}
          onCreateObject={vi.fn()}
          onRenameObject={vi.fn()}
          onDropObject={vi.fn()}
          onTruncateObject={vi.fn()}
          onTruncateDatabase={vi.fn()}
        />
      </TooltipProvider>,
    );

    expect(screen.getByRole("button", { name: /^public\b/i })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByRole("button", { name: /^pgmq\b/i })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(screen.getByText("users")).toBeInTheDocument();
    expect(screen.queryByText("q_tasks")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^pgmq\b/i }));
    expect(screen.getByText("q_tasks")).toBeInTheDocument();
  });
});
