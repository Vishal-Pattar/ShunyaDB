import type { ConnectionProfile, DatabaseEngine, SslMode } from "@/bindings";

export function formatConnectionUrl(conn: ConnectionProfile): string {
  if (conn.engine === "sqlite") {
    return `sqlite://${conn.database}`;
  }
  const userPart = conn.username ? `${encodeURIComponent(conn.username)}@` : "";
  const dbPath = conn.database ? `/${conn.database}` : "";
  if (conn.engine === "mongoDb") {
    return `mongodb://${userPart}${conn.host}:${conn.port}${dbPath}`;
  }
  if (conn.engine === "mysql") {
    const sslParam =
      conn.sslMode === "disable"
        ? "?ssl-mode=DISABLED"
        : conn.sslMode === "require"
          ? "?ssl-mode=REQUIRED"
          : conn.sslMode === "verifyFull"
            ? "?ssl-mode=VERIFY_IDENTITY"
            : "";
    return `mysql://${userPart}${conn.host}:${conn.port}${dbPath}${sslParam}`;
  }
  const sslParam =
    conn.sslMode === "verifyFull" ? "verify-full" : conn.sslMode !== "prefer" ? conn.sslMode : null;
  const query = sslParam ? `?sslmode=${sslParam}` : "";
  return `postgresql://${userPart}${conn.host}:${conn.port}${dbPath}${query}`;
}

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
      "Invalid URL format. Expected postgres://, mysql://, mongodb://, mongodb+srv://, or sqlite://",
    );
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol === "postgres:" || protocol === "postgresql:") {
    const host = parsed.hostname || "localhost";
    const port = parsed.port ? Number(parsed.port) : 5432;
    const resolvedPort = Number.isFinite(port) && port > 0 ? port : 5432;
    const database = parsed.pathname.replace(/^\//, "");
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
      name: database ? `${database} (${host})` : `${host}:${resolvedPort}`,
      engine: "postgres",
      host,
      port: resolvedPort,
      database,
      username,
      sslMode,
      secret: trimmed,
    };
  }

  if (protocol === "mongodb:" || protocol === "mongodb+srv:") {
    const host = parsed.hostname || "localhost";
    const port = parsed.port ? Number(parsed.port) : 27017;
    const resolvedPort = Number.isFinite(port) && port > 0 ? port : 27017;
    const database = parsed.pathname.replace(/^\//, "");
    const username = decodeURIComponent(parsed.username || "");
    const tlsParam = parsed.searchParams.get("tls") ?? parsed.searchParams.get("ssl");
    const sslMode: SslMode =
      protocol === "mongodb+srv:" || tlsParam === "true" ? "require" : "prefer";

    return {
      name: database ? `${database} (${host})` : `${host}:${resolvedPort}`,
      engine: "mongoDb",
      host,
      port: resolvedPort,
      database,
      username,
      sslMode,
      secret: trimmed,
    };
  }

  if (protocol === "mysql:") {
    const host = parsed.hostname || "localhost";
    const port = parsed.port ? Number(parsed.port) : 3306;
    const resolvedPort = Number.isFinite(port) && port > 0 ? port : 3306;
    const database = parsed.pathname.replace(/^\//, "");
    const username = decodeURIComponent(parsed.username || "");
    const sslParam = (parsed.searchParams.get("ssl-mode") ?? "").toLowerCase();
    const sslMode: SslMode =
      sslParam === "disabled"
        ? "disable"
        : sslParam === "required"
          ? "require"
          : sslParam === "verify_identity" || sslParam === "verify_ca"
            ? "verifyFull"
            : "prefer";

    return {
      name: database ? `${database} (${host})` : `${host}:${resolvedPort}`,
      engine: "mysql",
      host,
      port: resolvedPort,
      database,
      username,
      sslMode,
      secret: trimmed,
    };
  }

  throw new Error(
    `Unsupported protocol "${parsed.protocol}". Use postgres://, mysql://, mongodb://, mongodb+srv://, or sqlite://`,
  );
}
