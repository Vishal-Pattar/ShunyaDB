use serde::{Deserialize, Serialize};
use specta::Type;

/// Kind of object returned by the schema explorer.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SchemaItemKind {
    Table,
    View,
    Collection,
}

/// Entry displayed in the virtualized schema/collection explorer.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SchemaItem {
    pub schema: String,
    pub name: String,
    pub kind: SchemaItemKind,
}

/// Column descriptor for relational query results.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ColumnMeta {
    pub name: String,
    pub data_type: String,
}

/// Column or inferred field metadata for table/collection structure inspection.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TableColumnInfo {
    pub name: String,
    pub data_type: String,
    pub nullable: bool,
    pub default_value: Option<String>,
    pub is_primary_key: bool,
}

/// Lossless relational cell value (large integers/timestamps/UUIDs use `Text`).
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq)]
#[serde(tag = "kind", content = "value", rename_all = "camelCase")]
pub enum CellValue {
    Null,
    Bool(bool),
    Int(i32),
    Float(f64),
    Text(String),
    Json(String),
}

/// Paginated relational result page (`PostgreSQL` / `SQLite`).
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RowPage {
    pub columns: Vec<ColumnMeta>,
    pub rows: Vec<Vec<CellValue>>,
    pub page: u32,
    pub page_size: u32,
    pub has_more: bool,
    pub elapsed_ms: u32,
}

/// Paginated native document result page (`MongoDB`).
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DocumentPage {
    pub documents: Vec<String>,
    pub page: u32,
    pub page_size: u32,
    pub has_more: bool,
    pub elapsed_ms: u32,
}

/// Engine-native query result (never flattens `MongoDB` documents into fake rows).
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq)]
#[serde(tag = "type", content = "data", rename_all = "camelCase")]
pub enum QueryResult {
    Relational(RowPage),
    Documents(DocumentPage),
}

/// Request payload for executing a paginated, cancellable query.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct QueryRequest {
    pub query_id: String,
    pub connection_id: String,
    pub query: String,
    /// Target collection name for `MongoDB` queries (optional for SQL).
    pub collection: Option<String>,
    /// `MongoDB` operation (`find`, `insertOne`, `deleteMany`, `drop`, etc.).
    pub mongo_operation: Option<String>,
    pub page: u32,
    pub page_size: u32,
    pub timeout_ms: u32,
    pub destructive_confirmed: bool,
}

/// Safe parameterized single-cell update request for relational tables.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CellUpdateRequest {
    pub connection_id: String,
    pub schema: String,
    pub table: String,
    pub column: String,
    pub new_value: Option<String>,
    pub pk_column: String,
    pub pk_value: String,
}

/// Validates a SQL identifier (table, schema, column) to prevent SQL injection.
pub fn validate_sql_identifier(ident: &str) -> Result<&str, crate::AppError> {
    let trimmed = ident.trim();
    if trimmed.is_empty()
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return Err(crate::AppError::InvalidInput(format!(
            "invalid SQL identifier: {ident}"
        )));
    }
    Ok(trimmed)
}

/// Export format for query results.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ExportFormat {
    Csv,
    Json,
}

/// Executed query history entry stored in local SQLite.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QueryHistoryItem {
    pub id: String,
    pub connection_id: String,
    pub connection_name: String,
    pub engine: crate::DatabaseEngine,
    pub query_text: String,
    pub collection: Option<String>,
    pub executed_at_utc: String,
    pub status: String,
    pub elapsed_ms: u32,
}

/// User-saved query stored in local SQLite.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SavedQuery {
    pub id: String,
    pub name: String,
    pub engine: crate::DatabaseEngine,
    pub query_text: String,
    pub collection: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// Input payload for creating or updating a saved query.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SaveQueryInput {
    pub id: Option<String>,
    pub name: String,
    pub engine: crate::DatabaseEngine,
    pub query_text: String,
    pub collection: Option<String>,
}
