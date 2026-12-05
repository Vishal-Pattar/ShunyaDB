import { describe, expect, it } from "vitest";
import { formatConnectionUrl, parseConnectionUrl } from "./parseConnectionUrl";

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

  it("leaves database empty for server-level URLs without a database name", () => {
    const pg = parseConnectionUrl("postgresql://alice:pw@localhost:5432");
    expect(pg.database).toBe("");
    expect(pg.name).toBe("localhost:5432");

    const mongo = parseConnectionUrl("mongodb://localhost:27017");
    expect(mongo.database).toBe("");
    expect(mongo.name).toBe("localhost:27017");
  });

  it("formats connection URLs without exposing secrets", () => {
    expect(
      formatConnectionUrl({
        id: "1",
        name: "PG",
        engine: "postgres",
        host: "db.example.com",
        port: 5432,
        database: "app",
        username: "alice",
        environment: "dev",
        sslMode: "require",
        readOnlyDefault: false,
        hasSecret: true,
        createdAt: "",
        updatedAt: "",
      }),
    ).toBe("postgresql://alice@db.example.com:5432/app?sslmode=require");
    expect(
      formatConnectionUrl({
        id: "2",
        name: "Mongo",
        engine: "mongoDb",
        host: "localhost",
        port: 27017,
        database: "shop",
        username: "",
        environment: "dev",
        sslMode: "disable",
        readOnlyDefault: false,
        hasSecret: false,
        createdAt: "",
        updatedAt: "",
      }),
    ).toBe("mongodb://localhost:27017/shop");
  });
});
