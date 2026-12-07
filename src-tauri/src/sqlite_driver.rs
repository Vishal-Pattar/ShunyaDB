use std::{fmt::Write, path::Path, time::Instant};

use rusqlite::{Connection, params, types::ValueRef};
use shunyadb_core::{
    AppError,
    query::{
        AlterColumnAction, CellUpdateRequest, CellValue, ColumnMeta, CreateColumnDef, RowPage,
        SchemaItem, SchemaItemKind, TableColumnInfo, TruncateTableDependencies, TruncateTarget,
        validate_sql_identifier, validate_sql_type,
    },
};
use tokio_util::sync::CancellationToken;

/// Lists tables and views in a user-selected `SQLite` database file.
pub fn list_schema_items(db_path: &Path) -> Result<Vec<SchemaItem>, AppError> {
    let conn = Connection::open(db_path)
        .map_err(|e| AppError::ConnectionFailed(format!("SQLite open failed: {e}")))?;

    let mut stmt = conn
        .prepare(
            "SELECT name, type
             FROM sqlite_master
             WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%'
             ORDER BY name COLLATE NOCASE ASC",
        )
        .map_err(|e| AppError::ConnectionFailed(format!("SQLite schema query failed: {e}")))?;

    let rows = stmt
        .query_map([], |row| {
            let name: String = row.get(0)?;
            let obj_type: String = row.get(1)?;
            let kind = if obj_type.eq_ignore_ascii_case("view") {
                SchemaItemKind::View
            } else {
                SchemaItemKind::Table
            };
            Ok(SchemaItem {
                schema: "main".to_owned(),
                name,
                kind,
            })
        })
        .map_err(|e| AppError::ConnectionFailed(format!("SQLite schema read failed: {e}")))?;

    let mut out = Vec::new();
    for item in rows {
        out.push(item.map_err(|e| AppError::ConnectionFailed(format!("SQLite row failed: {e}")))?);
    }
    Ok(out)
}

/// Returns column structure metadata for a `SQLite` table or view.
pub fn describe_table(db_path: &Path, table: &str) -> Result<Vec<TableColumnInfo>, AppError> {
    validate_sql_identifier(table)?;
    let conn = Connection::open(db_path)
        .map_err(|e| AppError::ConnectionFailed(format!("SQLite open failed: {e}")))?;

    let mut fk_cols = std::collections::HashSet::new();
    let fk_pragma = format!("PRAGMA foreign_key_list(\"{table}\")");
    if let Ok(mut fk_stmt) = conn.prepare(&fk_pragma)
        && let Ok(fk_rows) = fk_stmt.query_map([], |row| row.get::<_, String>(3))
    {
        for col in fk_rows.flatten() {
            fk_cols.insert(col);
        }
    }

    let pragma = format!("PRAGMA table_info(\"{table}\")");
    let mut stmt = conn
        .prepare(&pragma)
        .map_err(|e| AppError::ConnectionFailed(format!("SQLite table_info failed: {e}")))?;

    let rows = stmt
        .query_map([], |row| {
            let name: String = row.get(1)?;
            let data_type: String = row.get(2)?;
            let notnull: i64 = row.get(3)?;
            let default_value: Option<String> = row.get(4)?;
            let pk: i64 = row.get(5)?;
            Ok(TableColumnInfo {
                is_foreign_key: fk_cols.contains(&name),
                name,
                data_type: if data_type.is_empty() {
                    "ANY".to_owned()
                } else {
                    data_type
                },
                nullable: notnull == 0,
                default_value,
                is_primary_key: pk > 0,
            })
        })
        .map_err(|e| AppError::ConnectionFailed(format!("SQLite table_info read failed: {e}")))?;

    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| AppError::ConnectionFailed(format!("SQLite row failed: {e}")))?);
    }
    Ok(out)
}

/// Creates a new `SQLite` table with validated identifiers and column definitions.
pub fn create_table(
    db_path: &Path,
    name: &str,
    columns: &[CreateColumnDef],
) -> Result<(), AppError> {
    let name = validate_sql_identifier(name)?;
    if columns.is_empty() {
        return Err(AppError::InvalidInput(
            "at least one column is required".to_owned(),
        ));
    }
    let mut col_defs = Vec::with_capacity(columns.len());
    let mut pk_cols = Vec::new();
    for col in columns {
        let col_name = validate_sql_identifier(&col.name)?;
        let col_type = validate_sql_type(&col.data_type)?;
        let null_clause = if col.nullable { "" } else { " NOT NULL" };
        col_defs.push(format!("\"{col_name}\" {col_type}{null_clause}"));
        if col.is_primary_key {
            pk_cols.push(format!("\"{col_name}\""));
        }
    }
    if !pk_cols.is_empty() {
        col_defs.push(format!("PRIMARY KEY ({})", pk_cols.join(", ")));
    }
    let sql = format!("CREATE TABLE \"{name}\" ({})", col_defs.join(", "));
    let conn = Connection::open(db_path)
        .map_err(|e| AppError::ConnectionFailed(format!("SQLite open failed: {e}")))?;
    conn.execute_batch(&sql)
        .map_err(|e| AppError::InvalidInput(format!("SQLite create table failed: {e}")))?;
    Ok(())
}

/// Renames a `SQLite` table.
pub fn rename_object(
    db_path: &Path,
    old_name: &str,
    new_name: &str,
    kind: SchemaItemKind,
) -> Result<(), AppError> {
    if kind == SchemaItemKind::View {
        return Err(AppError::InvalidInput(
            "SQLite does not support renaming views directly".to_owned(),
        ));
    }
    let old_name = validate_sql_identifier(old_name)?;
    let new_name = validate_sql_identifier(new_name)?;
    let sql = format!("ALTER TABLE \"{old_name}\" RENAME TO \"{new_name}\"");
    let conn = Connection::open(db_path)
        .map_err(|e| AppError::ConnectionFailed(format!("SQLite open failed: {e}")))?;
    conn.execute_batch(&sql)
        .map_err(|e| AppError::InvalidInput(format!("SQLite rename failed: {e}")))?;
    Ok(())
}

/// Drops a `SQLite` table or view.
pub fn drop_object(db_path: &Path, name: &str, kind: SchemaItemKind) -> Result<(), AppError> {
    let name = validate_sql_identifier(name)?;
    let keyword = match kind {
        SchemaItemKind::View => "VIEW",
        SchemaItemKind::Table | SchemaItemKind::Collection => "TABLE",
    };
    let sql = format!("DROP {keyword} \"{name}\"");
    let conn = Connection::open(db_path)
        .map_err(|e| AppError::ConnectionFailed(format!("SQLite open failed: {e}")))?;
    conn.execute_batch(&sql)
        .map_err(|e| AppError::InvalidInput(format!("SQLite drop failed: {e}")))?;
    Ok(())
}

/// Alters columns on a `SQLite` table (add, rename, or drop column).
pub fn alter_table_column(
    db_path: &Path,
    table: &str,
    operation: &AlterColumnAction,
) -> Result<(), AppError> {
    let table = validate_sql_identifier(table)?;
    let sql = match operation {
        AlterColumnAction::Add { column } => {
            let col_name = validate_sql_identifier(&column.name)?;
            let col_type = validate_sql_type(&column.data_type)?;
            let null_clause = if column.nullable { "" } else { " NOT NULL" };
            format!("ALTER TABLE \"{table}\" ADD COLUMN \"{col_name}\" {col_type}{null_clause}")
        }
        AlterColumnAction::Rename { old_name, new_name } => {
            let old_name = validate_sql_identifier(old_name)?;
            let new_name = validate_sql_identifier(new_name)?;
            format!("ALTER TABLE \"{table}\" RENAME COLUMN \"{old_name}\" TO \"{new_name}\"")
        }
        AlterColumnAction::Drop { name, .. } => {
            let col_name = validate_sql_identifier(name)?;
            format!("ALTER TABLE \"{table}\" DROP COLUMN \"{col_name}\"")
        }
    };
    let conn = Connection::open(db_path)
        .map_err(|e| AppError::ConnectionFailed(format!("SQLite open failed: {e}")))?;
    conn.execute_batch(&sql)
        .map_err(|e| AppError::InvalidInput(format!("SQLite alter table failed: {e}")))?;
    Ok(())
}

/// Inspects foreign-key dependents for the given `SQLite` tables.
pub fn inspect_truncate_dependencies(
    db_path: &Path,
    targets: &[TruncateTarget],
) -> Result<Vec<TruncateTableDependencies>, AppError> {
    if targets.is_empty() {
        return Ok(Vec::new());
    }
    let mut target_names = std::collections::HashSet::with_capacity(targets.len());
    for t in targets {
        target_names.insert(validate_sql_identifier(&t.name)?.to_owned());
    }

    let conn = Connection::open(db_path)
        .map_err(|e| AppError::ConnectionFailed(format!("SQLite open failed: {e}")))?;
    let mut stmt = conn
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        .map_err(|e| AppError::ConnectionFailed(format!("SQLite schema query failed: {e}")))?;
    let all_tables: Vec<String> = stmt
        .query_map([], |row| row.get(0))
        .map_err(|e| AppError::ConnectionFailed(format!("SQLite schema read failed: {e}")))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| AppError::ConnectionFailed(format!("SQLite row failed: {e}")))?;

    let mut deps_map: std::collections::HashMap<String, Vec<String>> =
        std::collections::HashMap::new();
    for child in all_tables {
        if target_names.contains(&child) {
            continue;
        }
        let Ok(valid_child) = validate_sql_identifier(&child) else {
            continue;
        };
        let pragma = format!("PRAGMA foreign_key_list(\"{valid_child}\")");
        let mut fk_stmt = conn
            .prepare(&pragma)
            .map_err(|e| AppError::ConnectionFailed(format!("SQLite FK pragma failed: {e}")))?;
        let parents: Vec<String> = fk_stmt
            .query_map([], |row| row.get::<_, String>(2))
            .map_err(|e| AppError::ConnectionFailed(format!("SQLite FK read failed: {e}")))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| AppError::ConnectionFailed(format!("SQLite FK row failed: {e}")))?;
        for parent in parents {
            if target_names.contains(&parent) {
                let entry = deps_map.entry(parent).or_default();
                if !entry.contains(&child) {
                    entry.push(child.clone());
                }
            }
        }
    }

    let mut out = Vec::new();
    for t in targets {
        if let Some(mut referenced_by) = deps_map.remove(t.name.trim()) {
            referenced_by.sort();
            out.push(TruncateTableDependencies {
                schema: t.schema.clone(),
                name: t.name.clone(),
                referenced_by,
            });
        }
    }
    Ok(out)
}

/// Truncates `SQLite` tables (`DELETE FROM ...` inside a transaction).
pub fn truncate_tables(db_path: &Path, targets: &[TruncateTarget]) -> Result<(), AppError> {
    if targets.is_empty() {
        return Err(AppError::InvalidInput(
            "select at least one table to truncate".to_owned(),
        ));
    }
    let mut sql = String::from("BEGIN;\n");
    for t in targets {
        let table = validate_sql_identifier(&t.name)?;
        let _ = writeln!(sql, "DELETE FROM \"{table}\";");
    }
    sql.push_str("COMMIT;");
    let conn = Connection::open(db_path)
        .map_err(|e| AppError::ConnectionFailed(format!("SQLite open failed: {e}")))?;
    conn.execute_batch(&sql)
        .map_err(|e| AppError::InvalidInput(format!("SQLite truncate failed: {e}")))?;
    Ok(())
}

/// Executes a paginated, cancellable `SQLite` query on a blocking thread.
pub fn execute_query(
    db_path: &Path,
    sql: &str,
    page: u32,
    page_size: u32,
    cancel: &CancellationToken,
) -> Result<RowPage, AppError> {
    if cancel.is_cancelled() {
        return Err(AppError::QueryCancelled);
    }

    let started = Instant::now();
    let conn = Connection::open(db_path)
        .map_err(|e| AppError::ConnectionFailed(format!("SQLite open failed: {e}")))?;

    let mut stmt = conn
        .prepare(sql)
        .map_err(|e| AppError::InvalidInput(format!("SQLite prepare error: {e}")))?;

    let col_count = stmt.column_count();
    let columns: Vec<ColumnMeta> = (0..col_count)
        .map(|i| ColumnMeta {
            name: stmt.column_name(i).unwrap_or("col").to_owned(),
            data_type: "sqlite".to_owned(),
        })
        .collect();

    let skip_count = usize::try_from(page).unwrap_or(0) * usize::try_from(page_size).unwrap_or(100);
    let take_limit = usize::try_from(page_size).unwrap_or(100);

    let mut rows_iter = stmt
        .query([])
        .map_err(|e| AppError::InvalidInput(format!("SQLite query error: {e}")))?;

    let mut rows = Vec::with_capacity(take_limit);
    let mut has_more = false;
    let mut index: usize = 0;

    while let Some(row) = rows_iter
        .next()
        .map_err(|e| AppError::InvalidInput(format!("SQLite row error: {e}")))?
    {
        if cancel.is_cancelled() {
            return Err(AppError::QueryCancelled);
        }
        if index < skip_count {
            index += 1;
            continue;
        }
        if rows.len() >= take_limit {
            has_more = true;
            break;
        }

        let mut cells = Vec::with_capacity(col_count);
        for i in 0..col_count {
            let cell = match row.get_ref(i) {
                Ok(ValueRef::Null) => CellValue::Null,
                Ok(ValueRef::Integer(v)) => {
                    if let Ok(small) = i32::try_from(v) {
                        CellValue::Int(small)
                    } else {
                        CellValue::Text(v.to_string())
                    }
                }
                Ok(ValueRef::Real(v)) => CellValue::Float(v),
                Ok(ValueRef::Text(bytes)) => {
                    CellValue::Text(String::from_utf8_lossy(bytes).into_owned())
                }
                Ok(ValueRef::Blob(bytes)) => {
                    CellValue::Text(format!("<blob {} bytes>", bytes.len()))
                }
                Err(_) => CellValue::Text("<err>".to_owned()),
            };
            cells.push(cell);
        }
        rows.push(cells);
        index += 1;
    }

    let elapsed_ms = u32::try_from(started.elapsed().as_millis()).unwrap_or(u32::MAX);
    Ok(RowPage {
        columns,
        rows,
        page,
        page_size,
        has_more,
        elapsed_ms,
    })
}

/// Executes a safe parameterized single-cell update on a `SQLite` table.
pub fn update_cell(db_path: &Path, req: &CellUpdateRequest) -> Result<(), AppError> {
    let table = validate_sql_identifier(&req.table)?;
    let column = validate_sql_identifier(&req.column)?;
    let pk_col = validate_sql_identifier(&req.pk_column)?;

    let conn = Connection::open(db_path)
        .map_err(|e| AppError::ConnectionFailed(format!("SQLite open failed: {e}")))?;

    let sql =
        format!("UPDATE \"{table}\" SET \"{column}\" = ?1 WHERE CAST(\"{pk_col}\" AS TEXT) = ?2");
    let affected = conn
        .execute(&sql, params![req.new_value, req.pk_value])
        .map_err(|e| AppError::InvalidInput(format!("SQLite update failed: {e}")))?;

    if affected == 0 {
        return Err(AppError::NotFound(
            "no matching row found for primary key".to_owned(),
        ));
    }
    Ok(())
}
