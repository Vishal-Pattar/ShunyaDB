import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JsonInspector } from "./JsonInspector";

describe("JsonInspector", () => {
  afterEach(cleanup);

  it("starts with one expanded level and reveals long documents in chunks", () => {
    const document = Object.fromEntries([
      ["nested", { hidden: "nested value" }],
      ...Array.from({ length: 20 }, (_, index) => [`field${index}`, index]),
    ]);
    render(<JsonInspector rawJson={JSON.stringify(document)} />);

    expect(screen.queryByText("nested value")).not.toBeInTheDocument();
    expect(screen.queryByText("field19:")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Load more/ }));
    expect(screen.getByText("field19:")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /nested/ }));
    expect(screen.getByText('"nested value"')).toBeInTheDocument();
  });

  it("exposes document actions and validates edited JSON", () => {
    const onEdit = vi.fn();
    const onDuplicate = vi.fn();
    const onDelete = vi.fn();
    render(
      <JsonInspector
        rawJson='{"_id":7,"name":"before"}'
        readOnly={false}
        onEdit={onEdit}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Duplicate document" }));
    expect(onDuplicate).toHaveBeenCalledWith({ _id: 7, name: "before" });
    fireEvent.click(screen.getByRole("button", { name: "Delete document" }));
    expect(onDelete).toHaveBeenCalledWith(7);

    fireEvent.click(screen.getByRole("button", { name: "Edit document" }));
    const editor = screen.getByRole("textbox", { name: "Document JSON" });
    fireEvent.change(editor, { target: { value: '{"_id":7,"name":"after"}' } });
    fireEvent.click(screen.getByRole("button", { name: "Save document" }));
    expect(onEdit).toHaveBeenCalledWith({ _id: 7, name: "after" });
  });
});
