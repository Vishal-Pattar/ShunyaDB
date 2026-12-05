import { describe, expect, it } from "vitest";
import { parseConnectionUrl } from "./parseConnectionUrl";

describe("parseConnectionUrl", () => {
  it("parses PostgreSQL URL with sslmode=require", () => {
    const res = parseConnectionUrl(
      "postgresql://alice:s3cr3t@db.example.com:5433/appdb?sslmode=require",
    );
    expect(res.engine).toBe("postgres");
    expect(res.host).toBe("db.example.com");
    expect(res.port).toBe(5433);
    expect(res.database).toBe("appdb");
    expect(res.username).toBe("alice");
    expect(res.sslMode).toBe("require");
    expect(res.secret).toContain("postgresql://");
  });

  it("parses MongoDB SRV URL", () => {
    const res = parseConnectionUrl("mongodb+srv://admin:pw@cluster0.xyz.mongodb.net/prod_db");
    expect(res.engine).toBe("mongoDb");
    expect(res.host).toBe("cluster0.xyz.mongodb.net");
    expect(res.database).toBe("prod_db");
    expect(res.sslMode).toBe("require");
  });

  it("parses SQLite URL", () => {
    const res = parseConnectionUrl("sqlite:///K:/data/local.db");
    expect(res.engine).toBe("sqlite");
    expect(res.database).toBe("K:/data/local.db");
  });
});
