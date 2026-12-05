import type { DatabaseEngine, SslMode } from "@/bindings";

export interface ParsedConnectionUrl {
  name: string;
  engine: DatabaseEngine;
  host: string;
  port: number;
  database: string;
  username: string;
  sslMode: SslMode;
  secret: string;
}

export function parseConnectionUrl(rawUrl: string): ParsedConnectionUrl {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error("Connection URL cannot be empty");
  }

  if (trimmed.startsWith("sqlite://")) {
    const filePath = trimmed.replace(/^sqlite:\/\/\/?/, "");
    if (!filePath) {
      throw new Error("SQLite URL must include a file path");
    }
    const baseName = filePath.split(/[\\/]/).pop() || "SQLite DB";
    return {
      name: baseName,
      engine: "sqlite",
      host: "local",
      port: 0,
      database: filePath,
      username: "",
      sslMode: "disable",
      secret: "",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      "Invalid URL format. Expected postgres://, mongodb://, mongodb+srv://, or sqlite://",
    );
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol === "postgres:" || protocol === "postgresql:") {
    const host = parsed.hostname || "localhost";
    const port = parsed.port ? Number(parsed.port) : 5432;
    const database = parsed.pathname.replace(/^\//, "") || "postgres";
    const username = decodeURIComponent(parsed.username || "");
    const sslParam = parsed.searchParams.get("sslmode")?.toLowerCase();
    const sslMode: SslMode =
      sslParam === "disable"
        ? "disable"
        : sslParam === "verify-full" || sslParam === "verify-ca"
          ? "verifyFull"
          : sslParam === "require"
            ? "require"
            : "prefer";

    return {
      name: `${database} (${host})`,
      engine: "postgres",
      host,
      port: Number.isFinite(port) && port > 0 ? port : 5432,
      database,
      username,
      sslMode,
      secret: trimmed,
    };
  }

  if (protocol === "mongodb:" || protocol === "mongodb+srv:") {
    const host = parsed.hostname || "localhost";
    const port = parsed.port ? Number(parsed.port) : 27017;
    const database = parsed.pathname.replace(/^\//, "") || "admin";
    const username = decodeURIComponent(parsed.username || "");
    const tlsParam = parsed.searchParams.get("tls") ?? parsed.searchParams.get("ssl");
    const sslMode: SslMode =
      protocol === "mongodb+srv:" || tlsParam === "true" ? "require" : "prefer";

    return {
      name: `${database} (${host})`,
      engine: "mongoDb",
      host,
      port: Number.isFinite(port) && port > 0 ? port : 27017,
      database,
      username,
      sslMode,
      secret: trimmed,
    };
  }

  throw new Error(
    `Unsupported protocol "${parsed.protocol}". Use postgres://, mongodb://, mongodb+srv://, or sqlite://`,
  );
}
