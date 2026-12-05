import { describe, expect, it } from "vitest";
import { formatRelativeTime, formatTimestamp } from "./formatTimestamp";

describe("formatTimestamp", () => {
  it("converts UTC ISO timestamps to the selected IANA timezone", () => {
    expect(formatTimestamp("2026-12-05T10:00:00Z", "UTC")).toBe("2026-12-05 10:00:00");
    expect(formatTimestamp("2026-12-05T10:00:00Z", "Asia/Kolkata")).toBe("2026-12-05 15:30:00");
  });

  it("falls back cleanly for invalid timestamps", () => {
    expect(formatTimestamp("not-a-date", "UTC")).toBe("not-a-date");
  });
});

describe("formatRelativeTime", () => {
  it("formats elapsed time into human-readable relative labels", () => {
    const now = 1_700_000_000_000;
    expect(formatRelativeTime(now - 2_000, now)).toBe("just now");
    expect(formatRelativeTime(now - 12_000, now)).toBe("12 sec ago");
    expect(formatRelativeTime(now - 180_000, now)).toBe("3 min ago");
    expect(formatRelativeTime(now - 3_600_000, now)).toBe("1 hour ago");
  });
});
