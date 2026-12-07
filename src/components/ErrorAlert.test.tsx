import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorAlert } from "./ErrorAlert";

describe("ErrorAlert", () => {
  afterEach(cleanup);

  it("displays the exact technical error upfront with title and action button", () => {
    const onDiagnose = vi.fn();
    render(
      <ErrorAlert
        error={{
          code: "CONNECTION_FAILED",
          message: 'FATAL [3D000]: database "postgres" does not exist',
          retryable: true,
          diagnosis: {
            category: "notFound",
            title: "Database does not exist (3D000)",
            cause: "The target database does not exist on the server.",
            suggestions: [],
            quickAction: "runDiagnostics",
          },
        }}
        onDiagnose={onDiagnose}
      />,
    );

    expect(screen.getByText("Database does not exist (3D000)")).toBeInTheDocument();
    expect(
      screen.getByText(/FATAL \[3D000\]: database "postgres" does not exist/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Diagnose$/i }));
    expect(onDiagnose).toHaveBeenCalledTimes(1);
  });
});
