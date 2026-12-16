use std::{error::Error, fmt::Write, time::Instant};

use futures_util::TryStreamExt;
use mysql_async::{
    Column, Conn, Opts, OptsBuilder, Row, SslOpts, Value, consts::ColumnType, prelude::Queryable,
};
use shunyadb_core::{
    AppError, DatabaseEngine, DriverCapabilities,
    connections::{ConnectionProfile, SslMode},
    query::{
        AlterColumnAction, CellUpdateRequest, CellValue, ColumnMeta, CreateColumnDef, RowPage,
        SchemaItem, SchemaItemKind, TableColumnInfo, TruncateTableDependencies, TruncateTarget,
        validate_sql_identifier, validate_sql_type,
    },
};
use shunyadb_ssh_tunnel::{SshTunnel, tunnel_endpoint};
use tokio_util::sync::CancellationToken;

/// Returns the static capabilities for the `MySQL` driver.
#[must_use]
pub const fn mysql_capabilities() -> DriverCapabilities {
    DriverCapabilities {
        sql_queries: true,
        document_queries: false,
        schemas: true,
        transactions: true,
    }
}

/// Returns the engine identifier for `MySQL`/`MariaDB`.
#[must_use]
pub const fn engine() -> DatabaseEngine {
    DatabaseEngine::Mysql
}

fn format_mysql_error(err: &mysql_async::Error) -> String {
    if let mysql_async::Error::Server(server_err) = err {
        let mut out = format!("MySQL {}: {}", server_err.code, server_err.message);
        if !server_err.state.is_empty() {
            let _ = write!(out, " [SQLSTATE {}]", server_err.state);
        }
        return out;
    }
    let mut chain = vec![err.to_string()];
    let mut current: Option<&(dyn Error + 'static)> = err.source();
    while let Some(src) = current {
        let msg = src.to_string();
        if chain.last() != Some(&msg) {
            chain.push(msg);
        }
        current = src.source();
    }
    chain.join(": ")
}

fn build_opts(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    host: &str,
    port: u16,
) -> Result<Opts, AppError> {
    if let Some(raw) = secret
        && raw.starts_with("mysql://")
    {
        return Opts::from_url(raw)
            .map_err(|e| AppError::InvalidInput(format!("invalid MySQL URL: {e}")));
    }

    let host = host.trim();
    let mut builder = OptsBuilder::default()
        .ip_or_hostname(if host.is_empty() { "127.0.0.1" } else { host })
        .tcp_port(if port == 0 { 3306 } else { port });
    if !profile.username.trim().is_empty() {
        builder = builder.user(Some(profile.username.trim()));
    }
    if let Some(pw) = secret
        && !pw.is_empty()
    {
        builder = builder.pass(Some(pw));
    }
    if !profile.database.trim().is_empty() {
        builder = builder.db_name(Some(profile.database.trim()));
    }
    if profile.ssl_mode != SslMode::Disable {
        builder = builder.ssl_opts(Some(SslOpts::default()));
    }
    Ok(builder.into())
}

async fn connect(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    cancel: CancellationToken,
) -> Result<(Conn, Option<SshTunnel>), AppError> {
    // A mysql:// URL secret carries its own endpoint and cannot be routed
    // through the loopback tunnel; warn rather than silently bypass.
    let is_url_secret = secret.is_some_and(|raw| raw.starts_with("mysql://"));
    let (tunnel, host, port) = if profile.ssh_enabled && is_url_secret {
        tracing::warn!(
            connection = %profile.id,
            "SSH tunnel ignored for URL-based connection; use host/port fields to tunnel"
        );
        (None, profile.host.trim().to_owned(), profile.port)
    } else {
        match tunnel_endpoint(profile, &profile.host, profile.port).await? {
            Some((tunnel, host, port)) => (Some(tunnel), host, port),
            None => (None, profile.host.trim().to_owned(), profile.port),
        }
    };
    let opts = build_opts(profile, secret, &host, port)?;
    let conn = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = Conn::new(opts) => res.map_err(|e| AppError::ConnectionFailed(format_mysql_error(&e)))?,
    };
    Ok((conn, tunnel))
}

fn value_to_string(value: &Value) -> String {
    match decode_value(value, false) {
        CellValue::Null => String::new(),
        CellValue::Bool(v) => v.to_string(),
        CellValue::Int(v) => v.to_string(),
        CellValue::Float(v) => v.to_string(),
        CellValue::Text(v) | CellValue::Json(v) => v,
    }
}

fn value_as_bool(value: &Value) -> bool {
    matches!(value, Value::Int(1) | Value::UInt(1))
}

fn format_date_value(
    year: u16,
    month: u8,
    day: u8,
    hour: u8,
    minute: u8,
    second: u8,
    micros: u32,
) -> CellValue {
    if hour == 0 && minute == 0 && second == 0 && micros == 0 {
        CellValue::Text(format!("{year:04}-{month:02}-{day:02}"))
    } else if micros == 0 {
        CellValue::Text(format!(
            "{year:04}-{month:02}-{day:02} {hour:02}:{minute:02}:{second:02}"
        ))
    } else {
        CellValue::Text(format!(
            "{year:04}-{month:02}-{day:02} {hour:02}:{minute:02}:{second:02}.{micros:06}"
        ))
    }
}

fn decode_value(value: &Value, is_json: bool) -> CellValue {
    match value {
        Value::NULL => CellValue::Null,
        Value::Int(i) => match i32::try_from(*i) {
            Ok(v) => CellValue::Int(v),
            Err(_) => CellValue::Text(i.to_string()),
        },
        Value::UInt(u) => match i32::try_from(*u) {
            Ok(v) => CellValue::Int(v),
            Err(_) => CellValue::Text(u.to_string()),
        },
        Value::Float(f) => CellValue::Float(f64::from(*f)),
        Value::Double(d) => CellValue::Float(*d),
        Value::Bytes(bytes) => match std::str::from_utf8(bytes) {
            Ok(s) if is_json => CellValue::Json(s.to_owned()),
            Ok(s) => CellValue::Text(s.to_owned()),
            Err(_) => CellValue::Text(format!("<{} bytes>", bytes.len())),
        },
        Value::Date(year, month, day, hour, minute, second, micros) => {
            format_date_value(*year, *month, *day, *hour, *minute, *second, *micros)
        }
        Value::Time(negative, days, hours, minutes, seconds, micros) => {
            let sign = if *negative { "-" } else { "" };
            CellValue::Text(format!(
                "{sign}{days} {hours:02}:{minutes:02}:{seconds:02}.{micros:06}"
            ))
        }
    }
}

fn column_type_name(column_type: ColumnType) -> &'static str {
    match column_type {
        ColumnType::MYSQL_TYPE_DECIMAL
        | ColumnType::MYSQL_TYPE_NEWDECIMAL
        | ColumnType::MYSQL_TYPE_DOUBLE
        | ColumnType::MYSQL_TYPE_FLOAT => "decimal",
        ColumnType::MYSQL_TYPE_TINY => "tinyint",
        ColumnType::MYSQL_TYPE_SHORT | ColumnType::MYSQL_TYPE_YEAR => "smallint",
        ColumnType::MYSQL_TYPE_LONG => "int",
        ColumnType::MYSQL_TYPE_LONGLONG => "bigint",
        ColumnType::MYSQL_TYPE_INT24 => "mediumint",
        ColumnType::MYSQL_TYPE_DATE
        | ColumnType::MYSQL_TYPE_NEWDATE
        | ColumnType::MYSQL_TYPE_DATETIME
        | ColumnType::MYSQL_TYPE_TIMESTAMP => "datetime",
        ColumnType::MYSQL_TYPE_TIME => "time",
        ColumnType::MYSQL_TYPE_VAR_STRING
        | ColumnType::MYSQL_TYPE_VARCHAR
        | ColumnType::MYSQL_TYPE_STRING => "varchar",
        ColumnType::MYSQL_TYPE_TINY_BLOB
        | ColumnType::MYSQL_TYPE_MEDIUM_BLOB
        | ColumnType::MYSQL_TYPE_LONG_BLOB
        | ColumnType::MYSQL_TYPE_BLOB => "blob",
        ColumnType::MYSQL_TYPE_JSON => "json",
        ColumnType::MYSQL_TYPE_ENUM => "enum",
        ColumnType::MYSQL_TYPE_SET => "set",
        ColumnType::MYSQL_TYPE_BIT => "bit",
        ColumnType::MYSQL_TYPE_GEOMETRY => "geometry",
        _ => "text",
    }
}

async fn collect_rows(
    conn: &mut Conn,
    sql: &str,
    cancel: CancellationToken,
) -> Result<Vec<Row>, AppError> {
    let mut result = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = conn.query_iter(sql) => res.map_err(|e| AppError::ConnectionFailed(format_mysql_error(&e)))?,
    };
    let rows = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = result.collect::<Row>() => res.map_err(|e| AppError::ConnectionFailed(format_mysql_error(&e)))?,
    };
    Ok(rows)
}

fn row_value(row: &Row, idx: usize) -> Option<&Value> {
    row.as_ref(idx)
}

fn row_string(row: &Row, idx: usize) -> String {
    row_value(row, idx).map_or_else(String::new, value_to_string)
}

/// Verifies connectivity with a `SELECT 1` round-trip.
pub async fn ping(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    cancel: CancellationToken,
) -> Result<(), AppError> {
    let (mut conn, _ssh_tunnel) = connect(profile, secret, cancel.clone()).await?;
    collect_rows(&mut conn, "SELECT 1", cancel).await?;
    Ok(())
}

/// Lists databases on the configured `MySQL`/`MariaDB` server.
pub async fn list_databases(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    cancel: CancellationToken,
) -> Result<Vec<String>, AppError> {
    let (mut conn, _ssh_tunnel) = connect(profile, secret, cancel.clone()).await?;
    let rows = collect_rows(&mut conn, "SHOW DATABASES", cancel).await?;
    Ok(rows.iter().map(|row| row_string(row, 0)).collect())
}

/// Lists tables and views in the profile database (or all user schemas when unset).
pub async fn list_schema_items(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    cancel: CancellationToken,
) -> Result<Vec<SchemaItem>, AppError> {
    let (mut conn, _ssh_tunnel) = connect(profile, secret, cancel.clone()).await?;
    let db = profile.database.trim();
    let sql = if db.is_empty() {
        "SELECT table_schema, table_name, table_type
         FROM information_schema.tables
         WHERE table_schema NOT IN ('information_schema', 'performance_schema', 'mysql', 'sys')
         ORDER BY table_schema, table_name
         LIMIT 2000"
            .to_owned()
    } else {
        format!(
            "SELECT table_schema, table_name, table_type
             FROM information_schema.tables
             WHERE table_schema = '{}'
             ORDER BY table_name
             LIMIT 2000",
            db.replace('\'', "''")
        )
    };
    let rows = collect_rows(&mut conn, &sql, cancel).await?;
    Ok(rows
        .iter()
        .map(|row| {
            let kind = if row_string(row, 2).eq_ignore_ascii_case("VIEW") {
                SchemaItemKind::View
            } else {
                SchemaItemKind::Table
            };
            SchemaItem {
                schema: row_string(row, 0),
                name: row_string(row, 1),
                kind,
            }
        })
        .collect())
}

/// Returns column structure metadata for a `MySQL` table or view.
pub async fn describe_table(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    schema: &str,
    table: &str,
    cancel: CancellationToken,
) -> Result<Vec<TableColumnInfo>, AppError> {
    let (mut conn, _ssh_tunnel) = connect(profile, secret, cancel.clone()).await?;
    let sql = "SELECT
                   c.column_name,
                   c.column_type,
                   c.is_nullable = 'YES' AS nullable,
                   c.column_default,
                   c.column_key = 'PRI' AS is_primary_key,
                   EXISTS (
                       SELECT 1 FROM information_schema.key_column_usage kcu
                       WHERE kcu.table_schema = c.table_schema
                         AND kcu.table_name = c.table_name
                         AND kcu.column_name = c.column_name
                         AND kcu.referenced_table_name IS NOT NULL
                   ) AS is_foreign_key
               FROM information_schema.columns c
               WHERE c.table_schema = ? AND c.table_name = ?
               ORDER BY c.ordinal_position";
    let mut result = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = conn.exec_iter(sql, (schema, table)) => {
            res.map_err(|e| AppError::ConnectionFailed(format_mysql_error(&e)))?
        },
    };
    let rows = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = result.collect::<Row>() => res.map_err(|e| AppError::ConnectionFailed(format_mysql_error(&e)))?,
    };
    Ok(rows
        .iter()
        .map(|row| {
            let default_value = row_value(row, 3).and_then(|v| match v {
                Value::NULL => None,
                other => Some(value_to_string(other)),
            });
            TableColumnInfo {
                name: row_string(row, 0),
                data_type: row_string(row, 1),
                nullable: row_value(row, 2).is_some_and(value_as_bool),
                default_value,
                is_primary_key: row_value(row, 4).is_some_and(value_as_bool),
                is_foreign_key: row_value(row, 5).is_some_and(value_as_bool),
            }
        })
        .collect())
}

async fn exec_drop(conn: &mut Conn, sql: &str, cancel: CancellationToken) -> Result<(), AppError> {
    tokio::select! {
        () = cancel.cancelled() => Err(AppError::QueryCancelled),
        res = conn.query_drop(sql) => {
            res.map_err(|e| AppError::InvalidInput(format_mysql_error(&e)))
        },
    }
}

fn quote_ident(ident: &str) -> Result<String, AppError> {
    Ok(format!("`{}`", validate_sql_identifier(ident)?))
}

/// Creates a new `MySQL` table with validated identifiers and column definitions.
pub async fn create_table(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    schema: &str,
    name: &str,
    columns: &[CreateColumnDef],
    cancel: CancellationToken,
) -> Result<(), AppError> {
    let schema_q = quote_ident(schema)?;
    let name_q = quote_ident(name)?;
    if columns.is_empty() {
        return Err(AppError::InvalidInput(
            "at least one column is required".to_owned(),
        ));
    }
    let mut col_defs = Vec::with_capacity(columns.len());
    let mut pk_cols = Vec::new();
    for col in columns {
        let col_name = quote_ident(&col.name)?;
        let col_type = validate_sql_type(&col.data_type)?;
        let null_clause = if col.nullable { "" } else { " NOT NULL" };
        if col.is_primary_key {
            pk_cols.push(col_name.clone());
        }
        col_defs.push(format!("{col_name} {col_type}{null_clause}"));
    }
    if !pk_cols.is_empty() {
        col_defs.push(format!("PRIMARY KEY ({})", pk_cols.join(", ")));
    }
    let sql = format!("CREATE TABLE {schema_q}.{name_q} ({})", col_defs.join(", "));
    let (mut conn, _ssh_tunnel) = connect(profile, secret, cancel.clone()).await?;
    exec_drop(&mut conn, &sql, cancel).await
}

/// Renames a `MySQL` table or view.
pub async fn rename_object(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    schema: &str,
    old_name: &str,
    new_name: &str,
    _kind: SchemaItemKind,
    cancel: CancellationToken,
) -> Result<(), AppError> {
    let sql = format!(
        "RENAME TABLE {}.{} TO {}.{}",
        quote_ident(schema)?,
        quote_ident(old_name)?,
        quote_ident(schema)?,
        quote_ident(new_name)?
    );
    let (mut conn, _ssh_tunnel) = connect(profile, secret, cancel.clone()).await?;
    exec_drop(&mut conn, &sql, cancel).await
}

/// Drops a `MySQL` table or view.
pub async fn drop_object(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    schema: &str,
    name: &str,
    kind: SchemaItemKind,
    cancel: CancellationToken,
) -> Result<(), AppError> {
    let keyword = match kind {
        SchemaItemKind::View => "VIEW",
        SchemaItemKind::Table | SchemaItemKind::Collection => "TABLE",
    };
    let sql = format!(
        "DROP {keyword} {}.{}",
        quote_ident(schema)?,
        quote_ident(name)?
    );
    let (mut conn, _ssh_tunnel) = connect(profile, secret, cancel.clone()).await?;
    exec_drop(&mut conn, &sql, cancel).await
}

/// Inspects foreign-key dependents for the given `MySQL` tables.
pub async fn inspect_truncate_dependencies(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    targets: &[TruncateTarget],
    cancel: CancellationToken,
) -> Result<Vec<TruncateTableDependencies>, AppError> {
    if targets.is_empty() {
        return Ok(Vec::new());
    }
    let mut validated = Vec::with_capacity(targets.len());
    let mut target_set = std::collections::HashSet::with_capacity(targets.len());
    for t in targets {
        let s = validate_sql_identifier(&t.schema)?.to_owned();
        let n = validate_sql_identifier(&t.name)?.to_owned();
        target_set.insert(format!("{s}.{n}"));
        validated.push((s, n));
    }

    let (mut conn, _ssh_tunnel) = connect(profile, secret, cancel.clone()).await?;
    let rows = collect_rows(
        &mut conn,
        "SELECT referenced_table_schema, referenced_table_name, table_schema, table_name
         FROM information_schema.key_column_usage
         WHERE referenced_table_name IS NOT NULL",
        cancel,
    )
    .await?;

    let mut deps_map: std::collections::HashMap<String, Vec<String>> =
        std::collections::HashMap::new();
    for row in &rows {
        let target_key = format!("{}.{}", row_string(row, 0), row_string(row, 1));
        let child_key = format!("{}.{}", row_string(row, 2), row_string(row, 3));
        if target_set.contains(&target_key) && !target_set.contains(&child_key) {
            let entry = deps_map.entry(target_key).or_default();
            if !entry.contains(&child_key) {
                entry.push(child_key);
            }
        }
    }

    let out = validated
        .into_iter()
        .filter_map(|(schema, name)| {
            let key = format!("{schema}.{name}");
            let mut referenced_by = deps_map.remove(&key)?;
            referenced_by.sort();
            Some(TruncateTableDependencies {
                schema,
                name,
                referenced_by,
            })
        })
        .collect();
    Ok(out)
}

/// Truncates one or more `MySQL` tables (`TRUNCATE TABLE` is single-table in `MySQL`).
pub async fn truncate_tables(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    targets: &[TruncateTarget],
    cascade: bool,
    cancel: CancellationToken,
) -> Result<(), AppError> {
    if targets.is_empty() {
        return Err(AppError::InvalidInput(
            "select at least one table to truncate".to_owned(),
        ));
    }
    let mut statements = Vec::with_capacity(targets.len() + 2);
    if cascade {
        statements.push("SET FOREIGN_KEY_CHECKS = 0".to_owned());
    }
    for t in targets {
        statements.push(format!(
            "TRUNCATE TABLE {}.{}",
            quote_ident(&t.schema)?,
            quote_ident(&t.name)?
        ));
    }
    if cascade {
        statements.push("SET FOREIGN_KEY_CHECKS = 1".to_owned());
    }
    let (mut conn, _ssh_tunnel) = connect(profile, secret, cancel.clone()).await?;
    exec_drop(&mut conn, &statements.join("; "), cancel).await
}

pub async fn alter_table_column(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    schema: &str,
    table: &str,
    operation: &AlterColumnAction,
    cancel: CancellationToken,
) -> Result<(), AppError> {
    let table_sql = format!("{}.{}", quote_ident(schema)?, quote_ident(table)?);
    let sql = match operation {
        AlterColumnAction::Add { column } => {
            let col_name = quote_ident(&column.name)?;
            let col_type = validate_sql_type(&column.data_type)?;
            let null_clause = if column.nullable { "" } else { " NOT NULL" };
            format!("ALTER TABLE {table_sql} ADD COLUMN {col_name} {col_type}{null_clause}")
        }
        AlterColumnAction::Rename { old_name, new_name } => {
            let old_sql = quote_ident(old_name)?;
            let new_sql = quote_ident(new_name)?;
            format!("ALTER TABLE {table_sql} RENAME COLUMN {old_sql} TO {new_sql}")
        }
        AlterColumnAction::Drop { name, .. } => {
            let col_sql = quote_ident(name)?;
            format!("ALTER TABLE {table_sql} DROP COLUMN {col_sql}")
        }
    };
    let (mut conn, _ssh_tunnel) = connect(profile, secret, cancel.clone()).await?;
    exec_drop(&mut conn, &sql, cancel).await
}

/// Executes a paginated, cancellable `MySQL` query (first result set only).
pub async fn execute_query(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    sql: &str,
    page: u32,
    page_size: u32,
    cancel: CancellationToken,
) -> Result<RowPage, AppError> {
    let started = Instant::now();
    let (mut conn, _ssh_tunnel) = connect(profile, secret, cancel.clone()).await?;
    let mut result = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = conn.query_iter(sql) => res.map_err(|e| AppError::InvalidInput(format_mysql_error(&e)))?,
    };

    let columns: Vec<ColumnMeta> = result
        .columns_ref()
        .iter()
        .map(|col: &Column| ColumnMeta {
            name: col.name_str().to_string(),
            data_type: column_type_name(col.column_type()).to_owned(),
        })
        .collect();
    let json_flags: Vec<bool> = result
        .columns_ref()
        .iter()
        .map(|col: &Column| col.column_type() == ColumnType::MYSQL_TYPE_JSON)
        .collect();

    let skip_count = usize::try_from(page).unwrap_or(0) * usize::try_from(page_size).unwrap_or(100);
    let take_limit = usize::try_from(page_size).unwrap_or(100);
    let mut rows: Vec<Vec<CellValue>> = Vec::with_capacity(take_limit);
    let mut has_more = false;

    let mut stream = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = result.stream::<Row>() => res.map_err(|e| AppError::InvalidInput(format_mysql_error(&e)))?,
    };
    if let Some(stream) = stream.take() {
        let mut stream = Box::pin(stream);
        let mut index = 0_usize;
        loop {
            let next = tokio::select! {
                () = cancel.cancelled() => return Err(AppError::QueryCancelled),
                item = stream.try_next() => item.map_err(|e| AppError::InvalidInput(format_mysql_error(&e)))?,
            };
            let Some(row) = next else { break };
            if index < skip_count {
                index += 1;
                continue;
            }
            if rows.len() >= take_limit {
                has_more = true;
                break;
            }
            index += 1;
            rows.push(
                (0..row.len())
                    .map(|i| {
                        let is_json = json_flags.get(i).copied().unwrap_or(false);
                        match row.as_ref(i) {
                            Some(value) => decode_value(value, is_json),
                            None => CellValue::Null,
                        }
                    })
                    .collect(),
            );
        }
    }

    Ok(RowPage {
        columns,
        rows,
        page,
        page_size,
        has_more,
        elapsed_ms: u32::try_from(started.elapsed().as_millis()).unwrap_or(u32::MAX),
    })
}

/// Executes a safe parameterized single-cell update on a `MySQL` table.
pub async fn update_cell(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    req: &CellUpdateRequest,
) -> Result<(), AppError> {
    let table_sql = format!("{}.{}", quote_ident(&req.schema)?, quote_ident(&req.table)?);
    let column_sql = quote_ident(&req.column)?;
    let pk_sql = quote_ident(&req.pk_column)?;
    let sql = format!("UPDATE {table_sql} SET {column_sql} = ? WHERE {pk_sql} = ?");

    let (mut conn, _ssh_tunnel) = connect(profile, secret, CancellationToken::new()).await?;
    tokio::select! {
        res = conn.exec_drop(&sql, (req.new_value.clone(), req.pk_value.clone())) => {
            res.map_err(|e| AppError::InvalidInput(format_mysql_error(&e)))?;
        },
    }
    if conn.affected_rows() == 0 {
        return Err(AppError::NotFound(
            "no matching row found for primary key".to_owned(),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mysql_capabilities_are_relational() {
        let caps = mysql_capabilities();
        assert!(caps.sql_queries);
        assert!(!caps.document_queries);
        assert_eq!(engine(), DatabaseEngine::Mysql);
    }

    #[test]
    fn decodes_mysql_values() {
        assert_eq!(decode_value(&Value::NULL, false), CellValue::Null);
        assert_eq!(decode_value(&Value::Int(-42), false), CellValue::Int(-42));
        assert_eq!(
            decode_value(&Value::UInt(u64::from(u32::MAX)), false),
            CellValue::Text("4294967295".to_owned())
        );
        assert_eq!(
            decode_value(&Value::Bytes(b"{\"a\":1}".to_vec()), true),
            CellValue::Json("{\"a\":1}".to_owned())
        );
        assert_eq!(
            decode_value(&Value::Date(2026, 7, 21, 12, 17, 59, 406_000), false),
            CellValue::Text("2026-07-21 12:17:59.406000".to_owned())
        );
        assert_eq!(
            decode_value(&Value::Date(2026, 7, 21, 0, 0, 0, 0), false),
            CellValue::Text("2026-07-21".to_owned())
        );
    }
}
