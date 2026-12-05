// ShunyaDB MongoDB development seed: nested documents, arrays, mixed types, nulls, ObjectIds, Dates.
const targetDb = db.getSiblingDB("shunyadb_dev");

targetDb.users.insertMany([
  {
    username: "alice",
    profile: {
      displayName: "Alice Vance",
      verified: true,
      address: { city: "Bengaluru", country: "IN", coords: [12.9716, 77.5946] },
    },
    roles: ["admin", "reviewer"],
    loginCount: NumberInt(42),
    lastLogin: new Date("2026-12-01T10:30:00Z"),
    notes: null,
  },
  {
    username: "bob",
    profile: {
      displayName: "Bob",
      verified: false,
    },
    roles: [],
    loginCount: "17", // intentional mixed type across documents
    extraTags: [{ k: "tier", v: "free" }, { k: "beta", v: true }],
  },
]);

// Bulk insert 10,000 nested telemetry documents for pagination & tree viewer testing
const batch = [];
for (let i = 1; i <= 10000; i++) {
  batch.push({
    seq: i,
    service: i % 2 === 0 ? "query-engine" : "pool-manager",
    metrics: {
      durationMs: i % 300,
      rowsScanned: i * 10,
      tags: ["dev", i % 5 === 0 ? "slow" : "normal"],
    },
    metadata: i % 10 === 0 ? null : { traceId: `trace-${i}`, ok: true },
    createdAt: new Date(Date.now() - (10000 - i) * 1000),
  });
}
targetDb.telemetry.insertMany(batch);
