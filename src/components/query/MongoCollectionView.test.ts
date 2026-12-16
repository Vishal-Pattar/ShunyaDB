import { describe, expect, it } from "vitest";
import { applyFieldToQuery, fieldInQueryText } from "./MongoCollectionView";

describe("Compass field-to-query helpers", () => {
  it("adds a field clause and removes it when toggled again", () => {
    const added = applyFieldToQuery("{}", "runtime", 72);
    expect(JSON.parse(added)).toEqual({ runtime: 72 });
    expect(fieldInQueryText(added, "runtime", 72)).toBe(true);

    const removed = applyFieldToQuery(added, "runtime", 72);
    expect(JSON.parse(removed)).toEqual({});
    expect(fieldInQueryText(removed, "runtime", 72)).toBe(false);
  });

  it("preserves other clauses and nested dot paths", () => {
    const next = applyFieldToQuery('{"year":1917}', "tomatoes.viewer.meter", 99);
    expect(JSON.parse(next)).toEqual({ year: 1917, "tomatoes.viewer.meter": 99 });
  });

  it("starts fresh when the current query is invalid", () => {
    expect(JSON.parse(applyFieldToQuery("{oops", "a", 1))).toEqual({ a: 1 });
  });
});
