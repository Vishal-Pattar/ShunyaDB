import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { JsonInspector, shellSyntaxValue } from "./JsonInspector";

vi.mock("./LazyDocumentEditor", () => ({
  default: ({
    value,
    onChange,
    ariaLabel,
  }: {
    value: string;
    onChange: (value: string) => void;
    ariaLabel?: string;
  }) => (
    <textarea aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

describe("JsonInspector", () => {
  afterEach(cleanup);

  it("shows all first-level fields by default and reveals nested levels only on expand", () => {
    const many = Object.fromEntries(Array.from({ length: 25 }, (_, index) => [`n${index}`, index]));
    const document = {
      nested: { hidden: "nested value" },
      many,
      ...Object.fromEntries(Array.from({ length: 20 }, (_, index) => [`field${index}`, index])),
    };
    render(
      <TooltipProvider>
        <JsonInspector rawJson={JSON.stringify(document)} />
      </TooltipProvider>,
    );

    // First level: everything visible by default, nested levels collapsed.
    expect(screen.getByText("field19:")).toBeInTheDocument();
    expect(screen.queryByText('"nested value"')).not.toBeInTheDocument();
    expect(screen.queryByText("n0:")).not.toBeInTheDocument();

    // Expanding a nested level reveals it, chunked with Load more.
    fireEvent.click(screen.getByRole("button", { name: /many:/ }));
    expect(screen.getByText("n0:")).toBeInTheDocument();
    expect(screen.queryByText("n24:")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Load more/ }));
    expect(screen.getByText("n24:")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /nested:/ }));
    expect(screen.getByText('"nested value"')).toBeInTheDocument();
  });

  it("exposes document actions and validates edited JSON", async () => {
    const onEdit = vi.fn();
    const onDuplicate = vi.fn();
    const onDelete = vi.fn();
    render(
      <TooltipProvider>
        <JsonInspector
          rawJson='{"_id":7,"name":"before"}'
          readOnly={false}
          onEdit={onEdit}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
        />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Clone document" }));
    expect(onDuplicate).toHaveBeenCalledWith({ _id: 7, name: "before" });
    fireEvent.click(screen.getByRole("button", { name: "Remove document" }));
    expect(onDelete).toHaveBeenCalledWith(7);

    fireEvent.click(screen.getByRole("button", { name: "Edit document JSON" }));
    const editor = await screen.findByRole("textbox", { name: "Document JSON" });
    fireEvent.change(editor, { target: { value: '{"_id":7,"name":"after"}' } });
    fireEvent.click(screen.getByRole("button", { name: "Save document" }));
    expect(onEdit).toHaveBeenCalledWith({ _id: 7, name: "after" });
  });

  it("renders Compass-style BSON wrappers and truncates long values to one line", () => {
    const longKey = "x".repeat(300);
    const document = {
      _id: { $oid: "507f1f77bcf86cd799439011" },
      license_key: longKey,
      big: { $numberLong: "9007199254740993" },
      price: { $numberDecimal: "10.50" },
      ratio: { $numberDouble: "1.5" },
      count: { $numberInt: "7" },
      uuid: { $uuid: "550e8400-e29b-41d4-a716-446655440000" },
      blob: { $binary: { base64: "aGVsbG8=", subType: "00" } },
      stamp: { $timestamp: { t: 1700000000, i: 2 } },
      pattern: { $regularExpression: { pattern: "^ab", options: "i" } },
      floor: { $minKey: 1 },
      ceiling: { $maxKey: 1 },
      emptyObject: {},
      emptyArray: [],
      activated_at: { $date: "2026-07-21T12:17:59.406Z" },
    };
    render(
      <TooltipProvider>
        <JsonInspector rawJson={JSON.stringify(document)} />
      </TooltipProvider>,
    );

    expect(screen.getByText("Long('9007199254740993')")).toBeInTheDocument();
    expect(screen.getByText("Decimal128('10.50')")).toBeInTheDocument();
    expect(screen.getByText("1.5")).toBeInTheDocument();
    expect(screen.getByText("7")).toBeInTheDocument();
    expect(screen.getByText("UUID('550e8400-e29b-41d4-a716-446655440000')")).toBeInTheDocument();
    expect(screen.getByText("Binary.createFromBase64('aGVsbG8=', 0)")).toBeInTheDocument();
    expect(screen.getByText("Timestamp({ t: 1700000000, i: 2 })")).toBeInTheDocument();
    expect(screen.getByText("/^ab/i")).toBeInTheDocument();
    expect(screen.getByText("MinKey()")).toBeInTheDocument();
    expect(screen.getByText("MaxKey()")).toBeInTheDocument();
    expect(screen.getByText("Object (empty)")).toBeInTheDocument();
    expect(screen.getByText("Array (empty)")).toBeInTheDocument();
    // Compass normalizes dates to +00:00 offsets in ISODate labels.
    expect(screen.getByText("ISODate('2026-07-21T12:17:59.406+00:00')")).toBeInTheDocument();

    // Long string: clamped to one line, full text in title, expandable.
    const rendered = screen.getByText(`"${longKey}"`);
    expect(rendered.className).toContain("line-clamp-1");
    expect(rendered).toHaveAttribute("title", `"${longKey}"`);
    fireEvent.click(screen.getByRole("button", { name: "Expand license_key value" }));
    expect(screen.getByRole("button", { name: "Collapse license_key value" })).toBeInTheDocument();
    expect(screen.getByText(`"${longKey}"`).className).not.toContain("line-clamp-1");
  });

  it("formats values in mongosh shell syntax for Compass-style copying", () => {
    expect(
      shellSyntaxValue({
        _id: { $oid: "507f1f77bcf86cd799439011" },
        n: { $numberLong: "42" },
        at: { $date: "2026-07-21T12:17:59.406Z" },
        name: "x",
        tags: [1, true],
      }),
    ).toBe(
      "{\n" +
        "  _id: ObjectId('507f1f77bcf86cd799439011'),\n" +
        "  n: NumberLong('42'),\n" +
        "  at: ISODate('2026-07-21T12:17:59.406+00:00'),\n" +
        '  name: "x",\n' +
        "  tags: [\n" +
        "    1,\n" +
        "    true\n" +
        "  ]\n" +
        "}",
    );
  });

  it("offers Compass field context menu: copy value, field & value, add to query, open URL", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const onFieldQuery = vi.fn();
    render(
      <TooltipProvider>
        <JsonInspector
          rawJson='{"site":"https://example.com","nested":{"score":72}}'
          onFieldQuery={onFieldQuery}
        />
      </TooltipProvider>,
    );

    fireEvent.contextMenu(screen.getByText('"https://example.com"'));
    expect(screen.getByRole("menuitem", { name: "Add to query" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy field & value" }));
    expect(writeText).toHaveBeenCalledWith('site: "https://example.com"');

    fireEvent.click(screen.getByRole("button", { name: /nested:/ }));
    fireEvent.contextMenu(screen.getByText("72"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Add to query" }));
    expect(onFieldQuery).toHaveBeenCalledWith("nested.score", 72);

    fireEvent.contextMenu(screen.getByText('"https://example.com"'));
    expect(screen.getByRole("menuitem", { name: "Open URL in browser" })).toBeInTheDocument();
  });

  it("supports Compass-style inline editing: rename, change datatype, add, and remove fields", () => {
    const onEdit = vi.fn();
    render(
      <TooltipProvider>
        <JsonInspector
          rawJson='{"_id":{"$oid":"507f1f77bcf86cd799439011"},"count":1,"oldField":"x"}'
          readOnly={false}
          onEdit={onEdit}
        />
      </TooltipProvider>,
    );

    expect(screen.getByText("ObjectId('507f1f77bcf86cd799439011')")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit document" }));

    // Compass click-to-edit: no textboxes until a value is clicked.
    expect(screen.queryByRole("textbox", { name: "Value for count" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("1"));
    const valueInput = screen.getByRole("textbox", { name: "Value for count" });
    fireEvent.change(valueInput, { target: { value: "42" } });
    fireEvent.blur(valueInput);
    // Remove oldField
    fireEvent.click(screen.getByRole("button", { name: "Remove oldField" }));
    // Add a new field
    fireEvent.click(screen.getByRole("button", { name: "Add field" }));
    fireEvent.click(screen.getByRole("button", { name: "Update" }));

    expect(onEdit).toHaveBeenCalledWith({
      _id: { $oid: "507f1f77bcf86cd799439011" },
      count: 42,
      newField: "",
    });
  });
});
