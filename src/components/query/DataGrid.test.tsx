import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RowPage } from "@/bindings";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DataGrid } from "./DataGrid";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 40,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        start: index * 40,
        end: (index + 1) * 40,
        size: 40,
        key: index,
      })),
  }),
}));

const sampleData: RowPage = {
  columns: [
    { name: "id", dataType: "int4" },
    { name: "name", dataType: "text" },
  ],
  rows: [
    [
      { kind: "int", value: 10 },
      { kind: "text", value: "Charlie" },
    ],
    [
      { kind: "int", value: 2 },
      { kind: "text", value: "Alice" },
    ],
    [{ kind: "null" }, { kind: "text", value: "Bob" }],
  ],
  hasMore: false,
  page: 0,
  pageSize: 50,
  elapsedMs: 4,
};

describe("DataGrid", () => {
  afterEach(cleanup);

  it("sorts SQL columns ascending, descending, and resets on header click", () => {
    render(
      <TooltipProvider>
        <DataGrid data={sampleData} isReadOnly canInlineEdit={false} onInspectJson={vi.fn()} />
      </TooltipProvider>,
    );

    const idHeaderCell = screen.getByRole("columnheader", { name: /id/i });
    const sortIdBtn = screen.getByRole("button", { name: "Sort by id" });
    expect(idHeaderCell).toHaveAttribute("aria-sort", "none");

    // 1st click -> ascending (2, 10, NULL)
    fireEvent.click(sortIdBtn);
    expect(idHeaderCell).toHaveAttribute("aria-sort", "ascending");
    let bodyRows = screen.getAllByRole("row").slice(1);
    expect(bodyRows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("Alice"),
      expect.stringContaining("Charlie"),
      expect.stringContaining("Bob"),
    ]);

    // 2nd click -> descending (NULL, 10, 2)
    fireEvent.click(sortIdBtn);
    expect(idHeaderCell).toHaveAttribute("aria-sort", "descending");
    bodyRows = screen.getAllByRole("row").slice(1);
    expect(bodyRows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("Bob"),
      expect.stringContaining("Charlie"),
      expect.stringContaining("Alice"),
    ]);

    // 3rd click -> reset to original order
    fireEvent.click(sortIdBtn);
    expect(idHeaderCell).toHaveAttribute("aria-sort", "none");
    bodyRows = screen.getAllByRole("row").slice(1);
    expect(bodyRows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("Charlie"),
      expect.stringContaining("Alice"),
      expect.stringContaining("Bob"),
    ]);
  });
});
