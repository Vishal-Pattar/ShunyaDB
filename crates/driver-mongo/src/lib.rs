use std::time::Instant;

use futures_util::TryStreamExt;
use mongodb::{
    Client,
    bson::{Bson, Document, doc},
};
use shunyadb_core::{
    AppError, DatabaseEngine, DriverCapabilities,
    connections::ConnectionProfile,
    query::{
        DocumentPage, QueryRequest, SchemaItem, SchemaItemKind, TableColumnInfo, TruncateTarget,
    },
};
use tokio_util::sync::CancellationToken;

fn parse_extended_document(raw: &str, label: &str) -> Result<Document, AppError> {
    if raw.trim().is_empty() {
        return Ok(Document::new());
    }
    let value: serde_json::Value = serde_json::from_str(raw)
        .map_err(|e| AppError::InvalidInput(format!("invalid {label} JSON: {e}")))?;
    match Bson::try_from(value)
        .map_err(|e| AppError::InvalidInput(format!("invalid {label} Extended JSON: {e}")))?
    {
        Bson::Document(doc) => Ok(doc),
        _ => Err(AppError::InvalidInput(format!(
            "{label} must be a JSON object"
        ))),
    }
}

fn parse_replace_payload(raw: &str) -> Result<(Document, Document), AppError> {
    let payload: serde_json::Value = serde_json::from_str(raw)
        .map_err(|e| AppError::InvalidInput(format!("invalid replaceOne JSON payload: {e}")))?;
    let filter = payload
        .get("filter")
        .cloned()
        .ok_or_else(|| AppError::InvalidInput("replaceOne filter is required".to_owned()))?;
    let replacement = payload
        .get("replacement")
        .cloned()
        .ok_or_else(|| AppError::InvalidInput("replaceOne replacement is required".to_owned()))?;
    let Bson::Document(filter) = Bson::try_from(filter)
        .map_err(|_| AppError::InvalidInput("invalid replaceOne filter".to_owned()))?
    else {
        return Err(AppError::InvalidInput(
            "replaceOne filter must be an object".to_owned(),
        ));
    };
    let Bson::Document(replacement) = Bson::try_from(replacement)
        .map_err(|_| AppError::InvalidInput("invalid replacement document".to_owned()))?
    else {
        return Err(AppError::InvalidInput(
            "replaceOne replacement must be an object".to_owned(),
        ));
    };
    let filter_id = filter.get("_id").ok_or_else(|| {
        AppError::InvalidInput("replaceOne must target a document by _id".to_owned())
    })?;
    if filter.len() != 1 || replacement.get("_id") != Some(filter_id) {
        return Err(AppError::InvalidInput(
            "replaceOne must preserve the targeted document _id".to_owned(),
        ));
    }
    Ok((filter, replacement))
}

/// Returns the static capabilities for the `MongoDB` driver.
#[must_use]
pub const fn mongo_capabilities() -> DriverCapabilities {
    DriverCapabilities {
        sql_queries: false,
        document_queries: true,
        schemas: false,
        transactions: true,
    }
}

/// Returns the engine identifier for `MongoDB`.
#[must_use]
pub const fn engine() -> DatabaseEngine {
    DatabaseEngine::MongoDb
}

fn build_mongo_uri(profile: &ConnectionProfile, secret: Option<&str>) -> String {
    if let Some(raw) = secret
        && (raw.starts_with("mongodb://") || raw.starts_with("mongodb+srv://"))
    {
        return raw.to_owned();
    }

    let auth = match (profile.username.trim(), secret) {
        (user, Some(pw)) if !user.is_empty() && !pw.is_empty() => format!("{user}:{pw}@"),
        (user, _) if !user.is_empty() => format!("{user}@"),
        _ => String::new(),
    };

    format!(
        "mongodb://{auth}{}:{}/{}",
        profile.host.trim(),
        profile.port,
        profile.database.trim()
    )
}

async fn connect_client(
    profile: &ConnectionProfile,
    secret: Option<&str>,
) -> Result<Client, AppError> {
    let uri = build_mongo_uri(profile, secret);
    Client::with_uri_str(&uri)
        .await
        .map_err(|e| AppError::ConnectionFailed(format!("MongoDB connect failed: {e}")))
}

/// Lists all databases on the configured `MongoDB` server.
pub async fn list_databases(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    cancel: CancellationToken,
) -> Result<Vec<String>, AppError> {
    let client = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };
    let names = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = client.list_database_names().authorized_databases(true) => {
            res.map_err(|e| AppError::ConnectionFailed(format!("MongoDB database list failed: {e}")))?
        }
    };
    let mut readable = Vec::new();
    for name in names {
        if client.database(&name).list_collection_names().await.is_ok() {
            readable.push(name);
        }
    }
    readable.sort();
    Ok(readable)
}

fn validate_mongo_collection_name(raw: &str) -> Result<&str, AppError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\0') || trimmed.starts_with("system.") {
        return Err(AppError::InvalidInput(format!(
            "invalid MongoDB collection name: {trimmed}"
        )));
    }
    Ok(trimmed)
}

/// Creates an empty `MongoDB` collection.
pub async fn create_collection(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    name: &str,
    cancel: CancellationToken,
) -> Result<(), AppError> {
    let name = validate_mongo_collection_name(name)?;
    let client = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };
    let db = client.database(profile.database.trim());
    tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = db.create_collection(name) => {
            res.map_err(|e| AppError::InvalidInput(format!("create collection failed: {e}")))?;
        }
    };
    Ok(())
}

/// Renames a `MongoDB` collection using the `admin` `renameCollection` command.
pub async fn rename_collection(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    old_name: &str,
    new_name: &str,
    cancel: CancellationToken,
) -> Result<(), AppError> {
    let old_name = validate_mongo_collection_name(old_name)?;
    let new_name = validate_mongo_collection_name(new_name)?;
    let db_name = profile.database.trim();
    let client = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };
    let mut cmd = Document::new();
    cmd.insert("renameCollection", format!("{db_name}.{old_name}"));
    cmd.insert("to", format!("{db_name}.{new_name}"));
    let admin_db = client.database("admin");
    tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = admin_db.run_command(cmd) => {
            res.map_err(|e| AppError::InvalidInput(format!("rename collection failed: {e}")))?;
        }
    };
    Ok(())
}

/// Drops a `MongoDB` collection.
pub async fn drop_collection(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    name: &str,
    cancel: CancellationToken,
) -> Result<(), AppError> {
    let name = validate_mongo_collection_name(name)?;
    let client = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };
    let coll = client
        .database(profile.database.trim())
        .collection::<Document>(name);
    tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = coll.drop() => {
            res.map_err(|e| AppError::InvalidInput(format!("drop collection failed: {e}")))?;
        }
    };
    Ok(())
}

/// Empties all documents from one or more `MongoDB` collections (`deleteMany({})`).
pub async fn truncate_collections(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    targets: &[TruncateTarget],
    cancel: CancellationToken,
) -> Result<(), AppError> {
    if targets.is_empty() {
        return Err(AppError::InvalidInput(
            "select at least one collection to truncate".to_owned(),
        ));
    }
    let mut names = Vec::with_capacity(targets.len());
    for t in targets {
        names.push(validate_mongo_collection_name(&t.name)?);
    }
    let client = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };
    let db = client.database(profile.database.trim());
    for name in names {
        let coll = db.collection::<Document>(name);
        tokio::select! {
            () = cancel.cancelled() => return Err(AppError::QueryCancelled),
            res = coll.delete_many(doc! {}) => {
                res.map_err(|e| AppError::InvalidInput(format!("truncate collection '{name}' failed: {e}")))?;
            }
        }
    }
    Ok(())
}

/// Infers field structure by sampling up to 20 documents from a `MongoDB` collection.
pub async fn describe_collection(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    collection_name: &str,
    cancel: CancellationToken,
) -> Result<Vec<TableColumnInfo>, AppError> {
    let client = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };
    let db = client.database(profile.database.trim());
    let coll = db.collection::<Document>(collection_name.trim());
    let cursor = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = coll.find(Document::new()).limit(20) => {
            res.map_err(|e| AppError::ConnectionFailed(format!("MongoDB sample failed: {e}")))?
        }
    };
    let docs: Vec<Document> = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = cursor.try_collect() => {
            res.map_err(|e| AppError::ConnectionFailed(format!("MongoDB sample read failed: {e}")))?
        }
    };

    let mut fields: Vec<TableColumnInfo> = Vec::new();
    for doc in docs {
        for (key, value) in doc {
            if !fields.iter().any(|f| f.name == key) {
                fields.push(TableColumnInfo {
                    is_primary_key: key == "_id",
                    is_foreign_key: false,
                    name: key,
                    data_type: bson_type_name(&value).to_owned(),
                    nullable: true,
                    default_value: None,
                });
            }
        }
    }
    Ok(fields)
}

fn bson_type_name(val: &Bson) -> &'static str {
    match val {
        Bson::Double(_) => "Double",
        Bson::String(_) => "String",
        Bson::Array(_) => "Array",
        Bson::Document(_) => "Document",
        Bson::Boolean(_) => "Boolean",
        Bson::Null => "Null",
        Bson::Int32(_) => "Int32",
        Bson::Int64(_) => "Int64",
        Bson::DateTime(_) => "DateTime",
        Bson::ObjectId(_) => "ObjectId",
        _ => "Bson",
    }
}

/// Lists collections in the configured `MongoDB` database.
pub async fn list_collections(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    cancel: CancellationToken,
) -> Result<Vec<SchemaItem>, AppError> {
    let client = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };

    let db_name = profile.database.trim();
    let db = client.database(db_name);
    let mut names = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = db.list_collection_names() => {
            res.map_err(|e| AppError::ConnectionFailed(format!("list_collection_names failed: {e}")))?
        }
    };
    names.sort();

    Ok(names
        .into_iter()
        .map(|name| SchemaItem {
            schema: db_name.to_owned(),
            name,
            kind: SchemaItemKind::Collection,
        })
        .collect())
}

/// Executes a paginated, cancellable `MongoDB` operation (`find`, `insertOne`, `replaceOne`, `deleteOne`, `deleteMany`, `drop`).
pub async fn execute_operation(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    collection_name: &str,
    request: &QueryRequest,
    page_size: u32,
    cancel: CancellationToken,
) -> Result<DocumentPage, AppError> {
    let operation = request.mongo_operation.as_deref().unwrap_or("find");
    let op = operation.trim().to_ascii_lowercase();
    if op.is_empty() || op == "find" {
        return execute_find_query(
            profile,
            secret,
            collection_name,
            &request.query,
            request.page,
            page_size,
            cancel,
        )
        .await;
    }

    let started = Instant::now();
    let (doc, replacement) = if op == "replaceone" {
        let (filter, replacement) = parse_replace_payload(&request.query)?;
        (filter, Some(replacement))
    } else {
        (parse_extended_document(&request.query, "operation")?, None)
    };

    let client = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };
    let db = client.database(profile.database.trim());
    let coll = db.collection::<Document>(collection_name.trim());

    let summary = match op.as_str() {
        "insertone" => {
            let res = tokio::select! {
                () = cancel.cancelled() => return Err(AppError::QueryCancelled),
                result = coll.insert_one(doc) => {
                    result.map_err(|e| AppError::InvalidInput(format!("MongoDB insertOne failed: {e}")))?
                }
            };
            format!(
                "{{\"acknowledged\": true, \"insertedId\": \"{}\"}}",
                res.inserted_id
            )
        }
        "deleteone" => {
            let res = tokio::select! {
                () = cancel.cancelled() => return Err(AppError::QueryCancelled),
                result = coll.delete_one(doc) => {
                    result.map_err(|e| AppError::InvalidInput(format!("MongoDB deleteOne failed: {e}")))?
                }
            };
            format!("{{\"deletedCount\": {}}}", res.deleted_count)
        }
        "deletemany" => {
            let res = coll
                .delete_many(doc)
                .await
                .map_err(|e| AppError::InvalidInput(format!("MongoDB deleteMany failed: {e}")))?;
            format!("{{\"deletedCount\": {}}}", res.deleted_count)
        }
        "replaceone" => {
            let replacement = replacement.ok_or_else(|| {
                AppError::InvalidInput("replaceOne replacement is required".to_owned())
            })?;
            let res = tokio::select! {
                () = cancel.cancelled() => return Err(AppError::QueryCancelled),
                result = coll.replace_one(doc, replacement) => {
                    result.map_err(|e| AppError::InvalidInput(format!("MongoDB replaceOne failed: {e}")))?
                }
            };
            format!(
                "{{\"matchedCount\": {}, \"modifiedCount\": {}}}",
                res.matched_count, res.modified_count
            )
        }
        "drop" => {
            coll.drop()
                .await
                .map_err(|e| AppError::InvalidInput(format!("drop failed: {e}")))?;
            "{\"dropped\": true}".to_owned()
        }
        _ => {
            return Err(AppError::InvalidInput(format!(
                "unsupported MongoDB operation: {operation}"
            )));
        }
    };

    let elapsed_ms = u32::try_from(started.elapsed().as_millis()).unwrap_or(u32::MAX);
    Ok(DocumentPage {
        documents: vec![summary],
        page: 0,
        page_size: 1,
        has_more: false,
        elapsed_ms,
    })
}

/// Executes a paginated, cancellable `MongoDB` `find` query returning native JSON documents.
pub async fn execute_find_query(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    collection_name: &str,
    filter_json: &str,
    page: u32,
    page_size: u32,
    cancel: CancellationToken,
) -> Result<DocumentPage, AppError> {
    let started = Instant::now();
    let trimmed_filter = filter_json.trim();
    let filter: Document = if trimmed_filter.is_empty() {
        Document::new()
    } else {
        serde_json::from_str(trimmed_filter)
            .map_err(|e| AppError::InvalidInput(format!("invalid JSON filter: {e}")))?
    };

    let client = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };

    let db = client.database(profile.database.trim());
    let coll = db.collection::<Document>(collection_name.trim());
    let skip = u64::from(page) * u64::from(page_size);
    let limit = i64::from(page_size) + 1;

    let mut cursor = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = coll.find(filter).skip(skip).limit(limit) => {
            res.map_err(|e| AppError::InvalidInput(format!("MongoDB find failed: {e}")))?
        }
    };

    let mut documents = Vec::with_capacity(usize::try_from(page_size).unwrap_or(50));
    let mut has_more = false;
    let take_limit = usize::try_from(page_size).unwrap_or(50);

    loop {
        let next = tokio::select! {
            () = cancel.cancelled() => return Err(AppError::QueryCancelled),
            item = cursor.try_next() => {
                item.map_err(|e| AppError::InvalidInput(format!("MongoDB cursor error: {e}")))?
            }
        };
        let Some(doc) = next else {
            break;
        };

        if documents.len() >= take_limit {
            has_more = true;
            break;
        }

        let ext = Bson::Document(doc).into_relaxed_extjson();
        let pretty = serde_json::to_string_pretty(&ext).unwrap_or_else(|_| ext.to_string());
        documents.push(pretty);
    }

    let elapsed_ms = u32::try_from(started.elapsed().as_millis()).unwrap_or(u32::MAX);
    Ok(DocumentPage {
        documents,
        page,
        page_size,
        has_more,
        elapsed_ms,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mongo_capabilities_are_document_based() {
        let caps = mongo_capabilities();
        assert!(!caps.sql_queries);
        assert!(caps.document_queries);
    }

    #[test]
    fn parses_extended_json_ids_as_bson_object_ids() {
        let doc =
            parse_extended_document(r#"{"_id":{"$oid":"507f1f77bcf86cd799439011"}}"#, "document")
                .unwrap_or_else(|e| panic!("unexpected parse error: {e}"));
        assert!(matches!(doc.get("_id"), Some(Bson::ObjectId(_))));
    }

    #[test]
    fn replace_one_requires_matching_document_ids() {
        let valid = r#"{"filter":{"_id":{"$oid":"507f1f77bcf86cd799439011"}},"replacement":{"_id":{"$oid":"507f1f77bcf86cd799439011"},"name":"updated"}}"#;
        assert!(parse_replace_payload(valid).is_ok());

        let mismatch = r#"{"filter":{"_id":{"$oid":"507f1f77bcf86cd799439011"}},"replacement":{"_id":{"$oid":"507f1f77bcf86cd799439012"}}}"#;
        assert!(parse_replace_payload(mismatch).is_err());
    }
}
