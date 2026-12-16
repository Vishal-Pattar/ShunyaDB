use serde::{Deserialize, Serialize};
use specta::Type;

use crate::AppError;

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
    pub is_foreign_key: bool,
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
    /// Optional `MongoDB` sort document JSON (`sort` option for `find`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mongo_sort: Option<String>,
    /// Optional `MongoDB` projection document JSON (`projection` option for `find`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mongo_projection: Option<String>,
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

/// Validates a SQL column data type token (prevents injection in DDL).
pub fn validate_sql_type(raw: &str) -> Result<&str, AppError> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.len() > 64
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | ' ' | '(' | ')' | ','))
    {
        return Err(AppError::InvalidInput(format!(
            "invalid SQL data type: {trimmed}"
        )));
    }
    Ok(trimmed)
}

/// Column definition for creating or altering a relational table.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CreateColumnDef {
    pub name: String,
    pub data_type: String,
    pub nullable: bool,
    pub is_primary_key: bool,
}

/// Request to create a new table or MongoDB collection.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CreateObjectRequest {
    pub connection_id: String,
    pub schema: Option<String>,
    pub name: String,
    pub columns: Vec<CreateColumnDef>,
    /// `MongoDB` only: create as a capped collection.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub capped: Option<bool>,
    /// `MongoDB` capped size in bytes (default applied by the driver when capped).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub capped_size_bytes: Option<f64>,
    /// `MongoDB` capped maximum document count.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_documents: Option<f64>,
}

/// Request to rename a table, view, or MongoDB collection.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RenameObjectRequest {
    pub connection_id: String,
    pub schema: String,
    pub old_name: String,
    pub new_name: String,
    pub kind: SchemaItemKind,
}

/// Request to drop a table, view, or MongoDB collection.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DropObjectRequest {
    pub connection_id: String,
    pub schema: String,
    pub name: String,
    pub kind: SchemaItemKind,
    pub destructive_confirmed: bool,
}

/// Action to alter a relational table's columns.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum AlterColumnAction {
    Add {
        column: CreateColumnDef,
    },
    Rename {
        old_name: String,
        new_name: String,
    },
    Drop {
        name: String,
        destructive_confirmed: bool,
    },
}

/// Request to alter a relational table's column structure.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AlterTableColumnRequest {
    pub connection_id: String,
    pub schema: String,
    pub table: String,
    pub operation: AlterColumnAction,
}

/// Target table or collection to truncate.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TruncateTarget {
    pub schema: String,
    pub name: String,
}

/// Foreign-key dependency warning for a table queued for truncation.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TruncateTableDependencies {
    pub schema: String,
    pub name: String,
    pub referenced_by: Vec<String>,
}

/// `MongoDB` collection statistics (`collStats`), Compass collection-header parity.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CollectionStats {
    pub document_count: f64,
    pub total_size: f64,
    pub storage_size: f64,
    pub avg_obj_size: f64,
    pub index_count: f64,
    pub index_size_total: f64,
    pub capped: bool,
}

/// One key of a `MongoDB` index (`field` + `order` such as `1`, `-1`, `text`).
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IndexKeyInfo {
    pub field: String,
    pub order: String,
}

/// `MongoDB` index metadata for the Compass-style Indexes tab.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct IndexInfo {
    pub name: String,
    pub keys: Vec<IndexKeyInfo>,
    pub unique: bool,
    pub size_bytes: f64,
    pub accesses: f64,
    pub last_accessed_at: Option<String>,
}

/// Request to truncate one or more tables/collections.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TruncateObjectsRequest {
    pub connection_id: String,
    pub targets: Vec<TruncateTarget>,
    pub cascade: bool,
    pub destructive_confirmed: bool,
}
