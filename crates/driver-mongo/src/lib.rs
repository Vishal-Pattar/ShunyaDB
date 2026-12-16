use std::time::Instant;

use futures_util::{StreamExt as _, TryStreamExt};
use mongodb::{
    Client, IndexModel,
    bson::{Bson, Document, doc},
    options::IndexOptions,
};
use shunyadb_core::{
    AppError, DatabaseEngine, DriverCapabilities,
    connections::ConnectionProfile,
    query::{
        CollectionStats, DocumentPage, IndexInfo, IndexKeyInfo, QueryRequest, SchemaItem,
        SchemaItemKind, TableColumnInfo, TruncateTarget,
    },
};
use shunyadb_ssh_tunnel::{SshTunnel, tunnel_endpoint};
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

fn parse_extended_array(raw: &str, label: &str) -> Result<Vec<Document>, AppError> {
    let value: serde_json::Value = serde_json::from_str(raw)
        .map_err(|e| AppError::InvalidInput(format!("invalid {label} JSON: {e}")))?;
    match Bson::try_from(value)
        .map_err(|e| AppError::InvalidInput(format!("invalid {label} Extended JSON: {e}")))?
    {
        Bson::Array(items) => {
            let mut docs = Vec::with_capacity(items.len());
            for item in items {
                match item {
                    Bson::Document(doc) => docs.push(doc),
                    _ => {
                        return Err(AppError::InvalidInput(format!(
                            "{label} entries must be JSON objects"
                        )));
                    }
                }
            }
            Ok(docs)
        }
        _ => Err(AppError::InvalidInput(format!(
            "{label} must be a JSON array"
        ))),
    }
}

fn parse_update_payload(raw: &str) -> Result<(Document, Document), AppError> {
    let payload: serde_json::Value = serde_json::from_str(raw)
        .map_err(|e| AppError::InvalidInput(format!("invalid update JSON payload: {e}")))?;
    let filter = payload
        .get("filter")
        .cloned()
        .ok_or_else(|| AppError::InvalidInput("update filter is required".to_owned()))?;
    let update = payload
        .get("update")
        .cloned()
        .ok_or_else(|| AppError::InvalidInput("update document is required".to_owned()))?;
    let Bson::Document(filter) = Bson::try_from(filter)
        .map_err(|_| AppError::InvalidInput("invalid update filter".to_owned()))?
    else {
        return Err(AppError::InvalidInput(
            "update filter must be an object".to_owned(),
        ));
    };
    let Bson::Document(update) = Bson::try_from(update)
        .map_err(|_| AppError::InvalidInput("invalid update document".to_owned()))?
    else {
        return Err(AppError::InvalidInput(
            "update document must be an object".to_owned(),
        ));
    };
    Ok((filter, update))
}

fn parse_distinct_payload(raw: &str) -> Result<(String, Document), AppError> {
    if raw.trim().is_empty() {
        return Err(AppError::InvalidInput(
            "distinct field is required".to_owned(),
        ));
    }
    let payload: serde_json::Value = serde_json::from_str(raw)
        .map_err(|e| AppError::InvalidInput(format!("invalid distinct JSON payload: {e}")))?;
    let field = payload
        .get("field")
        .and_then(serde_json::Value::as_str)
        .filter(|f| !f.trim().is_empty())
        .ok_or_else(|| AppError::InvalidInput("distinct field is required".to_owned()))?
        .to_owned();
    let filter = match payload.get("filter") {
        Some(filter) => match Bson::try_from(filter.clone())
            .map_err(|_| AppError::InvalidInput("invalid distinct filter".to_owned()))?
        {
            Bson::Document(doc) => doc,
            _ => {
                return Err(AppError::InvalidInput(
                    "distinct filter must be an object".to_owned(),
                ));
            }
        },
        None => Document::new(),
    };
    Ok((field, filter))
}

// Stats conversions saturate/truncate intentionally (display magnitudes only).
#[allow(clippy::cast_possible_truncation)]
fn bson_to_i64(value: Option<&Bson>) -> i64 {
    match value {
        Some(Bson::Int64(v)) => *v,
        Some(Bson::Int32(v)) => i64::from(*v),
        Some(Bson::Double(v)) => *v as i64,
        _ => 0,
    }
}

/// Drains a document cursor into one paginated page (overflow item -> `has_more`).
async fn collect_document_page<S>(
    mut stream: S,
    page: u32,
    page_size: u32,
    cancel: CancellationToken,
    started: Instant,
) -> Result<DocumentPage, AppError>
where
    S: futures_util::Stream<Item = Result<Document, mongodb::error::Error>> + Unpin,
{
    let mut documents = Vec::with_capacity(usize::try_from(page_size).unwrap_or(50));
    let mut has_more = false;
    let take_limit = usize::try_from(page_size).unwrap_or(50);

    loop {
        let next = tokio::select! {
            () = cancel.cancelled() => return Err(AppError::QueryCancelled),
            item = stream.next() => item,
        };
        let Some(item) = next else {
            break;
        };
        let doc = item.map_err(|e| AppError::InvalidInput(format!("MongoDB cursor error: {e}")))?;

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

fn summary_page(summary: String, started: Instant) -> DocumentPage {
    let elapsed_ms = u32::try_from(started.elapsed().as_millis()).unwrap_or(u32::MAX);
    DocumentPage {
        documents: vec![summary],
        page: 0,
        page_size: 1,
        has_more: false,
        elapsed_ms,
    }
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

fn build_mongo_uri(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    host: &str,
    port: u16,
) -> String {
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
        host.trim(),
        port,
        profile.database.trim()
    )
}

async fn connect_client(
    profile: &ConnectionProfile,
    secret: Option<&str>,
) -> Result<(Client, Option<SshTunnel>), AppError> {
    // mongodb+srv URIs resolve hosts via DNS and cannot be proxied through
    // a single direct-tcpip channel; skip the tunnel (with a warning) there.
    let is_srv = secret.is_some_and(|raw| raw.starts_with("mongodb+srv://"));
    let (tunnel, host, port) = if profile.ssh_enabled && is_srv {
        tracing::warn!(
            connection = %profile.id,
            "SSH tunnel ignored for mongodb+srv connection"
        );
        (None, profile.host.trim().to_owned(), profile.port)
    } else {
        match tunnel_endpoint(profile, &profile.host, profile.port).await? {
            Some((tunnel, host, port)) => (Some(tunnel), host, port),
            None => (None, profile.host.trim().to_owned(), profile.port),
        }
    };
    let uri = build_mongo_uri(profile, secret, &host, port);
    let client = Client::with_uri_str(&uri)
        .await
        .map_err(|e| AppError::ConnectionFailed(format!("MongoDB connect failed: {e}")))?;
    Ok((client, tunnel))
}

/// Lists all databases on the configured `MongoDB` server.
pub async fn list_databases(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    cancel: CancellationToken,
) -> Result<Vec<String>, AppError> {
    let (client, _ssh_tunnel) = tokio::select! {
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

/// Creates an empty `MongoDB` collection (optionally capped, Compass create-collection parity).
pub async fn create_collection(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    name: &str,
    capped: bool,
    capped_size_bytes: Option<i64>,
    max_documents: Option<i64>,
    cancel: CancellationToken,
) -> Result<(), AppError> {
    let name = validate_mongo_collection_name(name)?;
    let (client, _ssh_tunnel) = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };
    let db = client.database(profile.database.trim());
    if capped {
        let mut cmd = doc! { "create": name };
        cmd.insert("capped", true);
        cmd.insert("size", capped_size_bytes.unwrap_or(16_777_216));
        if let Some(max) = max_documents.filter(|m| *m > 0) {
            cmd.insert("max", max);
        }
        tokio::select! {
            () = cancel.cancelled() => return Err(AppError::QueryCancelled),
            res = db.run_command(cmd) => {
                res.map_err(|e| AppError::InvalidInput(format!("create collection failed: {e}")))?;
            }
        };
    } else {
        tokio::select! {
            () = cancel.cancelled() => return Err(AppError::QueryCancelled),
            res = db.create_collection(name) => {
                res.map_err(|e| AppError::InvalidInput(format!("create collection failed: {e}")))?;
            }
        };
    }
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
    let (client, _ssh_tunnel) = tokio::select! {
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
    let (client, _ssh_tunnel) = tokio::select! {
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
    let (client, _ssh_tunnel) = tokio::select! {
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
    let (client, _ssh_tunnel) = tokio::select! {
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
    let (client, _ssh_tunnel) = tokio::select! {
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
#[allow(clippy::too_many_lines)]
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
            request.mongo_sort.as_deref(),
            request.mongo_projection.as_deref(),
            request.page,
            page_size,
            cancel,
        )
        .await;
    }
    if op == "findone" {
        return execute_find_query(
            profile,
            secret,
            collection_name,
            &request.query,
            request.mongo_sort.as_deref(),
            request.mongo_projection.as_deref(),
            0,
            1,
            cancel,
        )
        .await;
    }
    if matches!(
        op.as_str(),
        "aggregate" | "countdocuments" | "distinct" | "insertmany" | "updateone" | "updatemany"
    ) {
        return execute_special_operation(
            profile,
            secret,
            collection_name,
            &op,
            request,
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

    let (client, _ssh_tunnel) = tokio::select! {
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
            let res = tokio::select! {
                () = cancel.cancelled() => return Err(AppError::QueryCancelled),
                result = coll.delete_many(doc) => {
                    result.map_err(|e| AppError::InvalidInput(format!("MongoDB deleteMany failed: {e}")))?
                }
            };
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
            tokio::select! {
                () = cancel.cancelled() => return Err(AppError::QueryCancelled),
                result = coll.drop() => {
                    result.map_err(|e| AppError::InvalidInput(format!("drop failed: {e}")))?;
                }
            };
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

fn parse_optional_document(raw: Option<&str>, label: &str) -> Result<Option<Document>, AppError> {
    match raw {
        Some(text) if !text.trim().is_empty() => Ok(Some(parse_extended_document(text, label)?)),
        _ => Ok(None),
    }
}

/// Executes a paginated, cancellable `MongoDB` `find` query returning native JSON documents.
#[allow(clippy::too_many_arguments)]
pub async fn execute_find_query(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    collection_name: &str,
    filter_json: &str,
    sort_json: Option<&str>,
    projection_json: Option<&str>,
    page: u32,
    page_size: u32,
    cancel: CancellationToken,
) -> Result<DocumentPage, AppError> {
    let started = Instant::now();
    let filter = parse_extended_document(filter_json, "filter")?;
    let sort = parse_optional_document(sort_json, "sort")?;
    let projection = parse_optional_document(projection_json, "projection")?;

    let (client, _ssh_tunnel) = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };

    let db = client.database(profile.database.trim());
    let coll = db.collection::<Document>(collection_name.trim());
    let skip = u64::from(page) * u64::from(page_size);
    let limit = i64::from(page_size) + 1;

    let mut find = coll.find(filter).skip(skip).limit(limit);
    if let Some(sort_doc) = sort {
        find = find.sort(sort_doc);
    }
    if let Some(projection_doc) = projection {
        find = find.projection(projection_doc);
    }

    let cursor = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = find => {
            res.map_err(|e| AppError::InvalidInput(format!("MongoDB find failed: {e}")))?
        }
    };

    collect_document_page(cursor, page, page_size, cancel, started).await
}

/// Executes Compass-parity operations (`aggregate`, `countDocuments`, `distinct`, `insertMany`, `updateOne`, `updateMany`).
async fn execute_special_operation(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    collection_name: &str,
    op: &str,
    request: &QueryRequest,
    page_size: u32,
    cancel: CancellationToken,
) -> Result<DocumentPage, AppError> {
    let started = Instant::now();
    let (client, _ssh_tunnel) = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };
    let db = client.database(profile.database.trim());
    let coll = db.collection::<Document>(collection_name.trim());

    match op {
        "aggregate" => {
            let mut pipeline = parse_extended_array(&request.query, "aggregate pipeline")?;
            let skip =
                i64::try_from(u64::from(request.page) * u64::from(page_size)).unwrap_or(i64::MAX);
            if skip > 0 {
                pipeline.push(doc! { "$skip": skip });
            }
            pipeline.push(doc! { "$limit": i64::from(page_size) + 1 });
            let cursor = tokio::select! {
                () = cancel.cancelled() => return Err(AppError::QueryCancelled),
                res = coll.aggregate(pipeline) => {
                    res.map_err(|e| AppError::InvalidInput(format!("MongoDB aggregate failed: {e}")))?
                }
            };
            collect_document_page(cursor, request.page, page_size, cancel, started).await
        }
        "countdocuments" => {
            let filter = parse_extended_document(&request.query, "filter")?;
            let count = tokio::select! {
                () = cancel.cancelled() => return Err(AppError::QueryCancelled),
                res = coll.count_documents(filter) => {
                    res.map_err(|e| AppError::InvalidInput(format!("MongoDB countDocuments failed: {e}")))?
                }
            };
            Ok(summary_page(format!("{{\"count\": {count}}}"), started))
        }
        "distinct" => {
            let (field, filter) = parse_distinct_payload(&request.query)?;
            let values = tokio::select! {
                () = cancel.cancelled() => return Err(AppError::QueryCancelled),
                res = coll.distinct(&field, filter) => {
                    res.map_err(|e| AppError::InvalidInput(format!("MongoDB distinct failed: {e}")))?
                }
            };
            let ext = Bson::Document(doc! { "values": values }).into_relaxed_extjson();
            let pretty = serde_json::to_string_pretty(&ext).unwrap_or_else(|_| ext.to_string());
            Ok(summary_page(pretty, started))
        }
        "insertmany" => {
            let docs = parse_extended_array(&request.query, "insertMany documents")?;
            if docs.is_empty() {
                return Err(AppError::InvalidInput(
                    "insertMany requires at least one document".to_owned(),
                ));
            }
            let res = tokio::select! {
                () = cancel.cancelled() => return Err(AppError::QueryCancelled),
                result = coll.insert_many(docs) => {
                    result.map_err(|e| AppError::InvalidInput(format!("MongoDB insertMany failed: {e}")))?
                }
            };
            let mut ids: Vec<(&usize, &Bson)> = res.inserted_ids.iter().collect();
            ids.sort_by_key(|(idx, _)| **idx);
            let id_values: Vec<Bson> = ids.into_iter().map(|(_, id)| id.clone()).collect();
            let ext = Bson::Document(doc! { "insertedCount": i64::try_from(id_values.len()).unwrap_or(0), "insertedIds": id_values })
                .into_relaxed_extjson();
            let pretty = serde_json::to_string_pretty(&ext).unwrap_or_else(|_| ext.to_string());
            Ok(summary_page(pretty, started))
        }
        "updateone" | "updatemany" => {
            let (filter, update) = parse_update_payload(&request.query)?;
            let res = if op == "updateone" {
                tokio::select! {
                    () = cancel.cancelled() => return Err(AppError::QueryCancelled),
                    result = coll.update_one(filter, update) => {
                        result.map_err(|e| AppError::InvalidInput(format!("MongoDB updateOne failed: {e}")))?
                    }
                }
            } else {
                tokio::select! {
                    () = cancel.cancelled() => return Err(AppError::QueryCancelled),
                    result = coll.update_many(filter, update) => {
                        result.map_err(|e| AppError::InvalidInput(format!("MongoDB updateMany failed: {e}")))?
                    }
                }
            };
            let upserted_count = i64::from(res.upserted_id.is_some());
            Ok(summary_page(
                format!(
                    "{{\"matchedCount\": {}, \"modifiedCount\": {}, \"upsertedCount\": {}}}",
                    res.matched_count, res.modified_count, upserted_count
                ),
                started,
            ))
        }
        _ => Err(AppError::InvalidInput(format!(
            "unsupported MongoDB operation: {op}"
        ))),
    }
}

fn validate_mongo_database_name(raw: &str) -> Result<&str, AppError> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || matches!(trimmed, "admin" | "local" | "config")
        || trimmed
            .chars()
            .any(|c| c == '\0' || matches!(c, '/' | '\\' | '.' | '"' | '$' | ' '))
    {
        return Err(AppError::InvalidInput(format!(
            "invalid MongoDB database name: {trimmed}"
        )));
    }
    Ok(trimmed)
}

/// Returns `collStats` for a collection (Compass collection-header parity).
// Specta requires f64 exports; counts/sizes stay exact below 2^53.
#[allow(clippy::cast_precision_loss)]
pub async fn collection_stats(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    collection_name: &str,
    cancel: CancellationToken,
) -> Result<CollectionStats, AppError> {
    let name = validate_mongo_collection_name(collection_name)?;
    let (client, _ssh_tunnel) = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };
    let db = client.database(profile.database.trim());
    let stats = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = db.run_command(doc! { "collStats": name, "scale": 1 }) => {
            res.map_err(|e| AppError::InvalidInput(format!("collStats failed: {e}")))?
        }
    };
    let index_size_total = match stats.get("indexSizes") {
        Some(Bson::Document(sizes)) => sizes.values().map(|v| bson_to_i64(Some(v))).sum(),
        _ => 0,
    };
    Ok(CollectionStats {
        document_count: bson_to_i64(stats.get("count")) as f64,
        total_size: bson_to_i64(stats.get("size")) as f64,
        storage_size: bson_to_i64(stats.get("storageSize")) as f64,
        avg_obj_size: bson_to_i64(stats.get("avgObjSize")) as f64,
        index_count: bson_to_i64(stats.get("nindexes")) as f64,
        index_size_total: index_size_total as f64,
        capped: matches!(stats.get("capped"), Some(Bson::Boolean(true))),
    })
}

/// Lists indexes with sizes (`collStats.indexSizes`) and usage (`$indexStats`, best effort).
#[allow(clippy::cast_precision_loss)]
pub async fn list_indexes(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    collection_name: &str,
    cancel: CancellationToken,
) -> Result<Vec<IndexInfo>, AppError> {
    let name = validate_mongo_collection_name(collection_name)?;
    let (client, _ssh_tunnel) = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };
    let db = client.database(profile.database.trim());
    let coll = db.collection::<Document>(name);

    let mut cursor = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = coll.list_indexes() => {
            res.map_err(|e| AppError::InvalidInput(format!("list indexes failed: {e}")))?
        }
    };
    let mut indexes = Vec::new();
    loop {
        let next = tokio::select! {
            () = cancel.cancelled() => return Err(AppError::QueryCancelled),
            item = cursor.try_next() => item,
        };
        let Some(model) =
            next.map_err(|e| AppError::InvalidInput(format!("list indexes failed: {e}")))?
        else {
            break;
        };
        let keys = model
            .keys
            .iter()
            .map(|(field, value)| IndexKeyInfo {
                field: field.clone(),
                order: match value {
                    Bson::String(s) => s.clone(),
                    other => other.clone().into_relaxed_extjson().to_string(),
                },
            })
            .collect();
        indexes.push(IndexInfo {
            name: model
                .options
                .as_ref()
                .and_then(|o| o.name.clone())
                .unwrap_or_default(),
            keys,
            unique: model
                .options
                .as_ref()
                .and_then(|o| o.unique)
                .unwrap_or(false),
            size_bytes: 0.0,
            accesses: 0.0,
            last_accessed_at: None,
        });
    }

    // Sizes from collStats.indexSizes (best effort).
    if let Ok(stats_doc) = tokio::select! {
        () = cancel.cancelled() => Err(AppError::QueryCancelled),
        res = db.run_command(doc! { "collStats": name, "scale": 1 }) => {
            res.map_err(|e| AppError::InvalidInput(format!("collStats failed: {e}")))
        }
    } && let Some(Bson::Document(sizes)) = stats_doc.get("indexSizes")
    {
        for index in &mut indexes {
            index.size_bytes = bson_to_i64(sizes.get(&index.name)) as f64;
        }
    }

    // Usage from $indexStats (best effort; needs profiling data on the server).
    if let Ok(mut usage_cursor) = coll.aggregate(vec![doc! { "$indexStats": {} }]).await {
        while let Ok(Some(usage)) = usage_cursor.try_next().await {
            let Ok(index_name) = usage.get_str("name") else {
                continue;
            };
            let Ok(accesses) = usage.get_document("accesses") else {
                continue;
            };
            if let Some(index) = indexes.iter_mut().find(|i| i.name == index_name) {
                index.accesses = bson_to_i64(accesses.get("ops")) as f64;
                if let Some(Bson::DateTime(since)) = accesses.get("since") {
                    index.last_accessed_at = Some(since.to_string());
                }
            }
        }
    }

    Ok(indexes)
}

/// Creates an index from a keys document JSON (e.g. `{"email": 1}`).
pub async fn create_index(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    collection_name: &str,
    keys_json: &str,
    name: Option<&str>,
    unique: bool,
    cancel: CancellationToken,
) -> Result<String, AppError> {
    let collection = validate_mongo_collection_name(collection_name)?;
    let keys = parse_extended_document(keys_json, "index keys")?;
    if keys.is_empty() {
        return Err(AppError::InvalidInput(
            "index keys must not be empty".to_owned(),
        ));
    }
    let trimmed_name = name
        .filter(|n| !n.trim().is_empty())
        .map(|n| n.trim().to_owned());
    let mut options = IndexOptions::default();
    options.unique = unique.then_some(true);
    options.name = trimmed_name;
    let model = IndexModel::builder().keys(keys).options(options).build();

    let (client, _ssh_tunnel) = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };
    let coll = client
        .database(profile.database.trim())
        .collection::<Document>(collection);
    let created = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = coll.create_index(model) => {
            res.map(|r| r.index_name)
                .map_err(|e| AppError::InvalidInput(format!("create index failed: {e}")))
        }
    };
    created
}

/// Drops an index by name.
pub async fn drop_index(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    collection_name: &str,
    index_name: &str,
    cancel: CancellationToken,
) -> Result<(), AppError> {
    let collection = validate_mongo_collection_name(collection_name)?;
    let index_name = index_name.trim();
    if index_name.is_empty() {
        return Err(AppError::InvalidInput("index name is required".to_owned()));
    }
    let (client, _ssh_tunnel) = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };
    let coll = client
        .database(profile.database.trim())
        .collection::<Document>(collection);
    let dropped = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = coll.drop_index(index_name) => {
            res.map_err(|e| AppError::InvalidInput(format!("drop index failed: {e}")))
        }
    };
    dropped
}

/// Creates a database by creating its first collection (Compass create-database parity).
#[allow(clippy::too_many_arguments)]
pub async fn create_database(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    database_name: &str,
    collection_name: &str,
    capped: bool,
    capped_size_bytes: Option<i64>,
    max_documents: Option<i64>,
    cancel: CancellationToken,
) -> Result<(), AppError> {
    let database_name = validate_mongo_database_name(database_name)?;
    let collection_name = validate_mongo_collection_name(collection_name)?;
    let (client, _ssh_tunnel) = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };
    let db = client.database(database_name);
    let mut cmd = doc! { "create": collection_name };
    if capped {
        cmd.insert("capped", true);
        cmd.insert("size", capped_size_bytes.unwrap_or(16_777_216));
        if let Some(max) = max_documents.filter(|m| *m > 0) {
            cmd.insert("max", max);
        }
    }
    tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = db.run_command(cmd) => {
            res.map_err(|e| AppError::InvalidInput(format!("create database failed: {e}")))?
        }
    };
    Ok(())
}

/// Drops a database.
pub async fn drop_database(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    database_name: &str,
    cancel: CancellationToken,
) -> Result<(), AppError> {
    let database_name = validate_mongo_database_name(database_name)?;
    let (client, _ssh_tunnel) = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };
    let db = client.database(database_name);
    tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = db.run_command(doc! { "dropDatabase": 1 }) => {
            res.map_err(|e| AppError::InvalidInput(format!("drop database failed: {e}")))?
        }
    };
    Ok(())
}

/// Runs `explain` (executionStats) for a find and returns relaxed Extended JSON.
pub async fn explain_find(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    collection_name: &str,
    filter_json: &str,
    sort_json: Option<&str>,
    projection_json: Option<&str>,
    cancel: CancellationToken,
) -> Result<String, AppError> {
    let collection = validate_mongo_collection_name(collection_name)?;
    let filter = parse_extended_document(filter_json, "filter")?;
    let mut find = doc! { "find": collection, "filter": filter, "singleBatch": false };
    if let Some(sort) = parse_optional_document(sort_json, "sort")? {
        find.insert("sort", sort);
    }
    if let Some(projection) = parse_optional_document(projection_json, "projection")? {
        find.insert("projection", projection);
    }
    let cmd = doc! { "explain": find, "verbosity": "executionStats" };

    let (client, _ssh_tunnel) = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };
    let db = client.database(profile.database.trim());
    let result = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = db.run_command(cmd) => {
            res.map_err(|e| AppError::InvalidInput(format!("explain failed: {e}")))?
        }
    };
    let ext = Bson::Document(result).into_relaxed_extjson();
    Ok(serde_json::to_string_pretty(&ext).unwrap_or_else(|_| ext.to_string()))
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
    fn parses_extended_array_update_and_distinct_payloads() {
        let docs = parse_extended_array(r#"[{"a":1},{"b":2}]"#, "pipeline")
            .unwrap_or_else(|e| panic!("unexpected parse error: {e}"));
        assert_eq!(docs.len(), 2);
        assert!(parse_extended_array(r#"{"a":1}"#, "pipeline").is_err());
        assert!(parse_extended_array("[1]", "pipeline").is_err());

        let (filter, update) =
            parse_update_payload(r#"{"filter":{"a":1},"update":{"$set":{"b":2}}}"#)
                .unwrap_or_else(|e| panic!("unexpected parse error: {e}"));
        assert_eq!(filter.get_i32("a"), Ok(1));
        assert!(update.contains_key("$set"));
        assert!(parse_update_payload(r#"{"filter":{}}"#).is_err());

        let (field, filter) =
            parse_distinct_payload(r#"{"field":"status","filter":{"active":true}}"#)
                .unwrap_or_else(|e| panic!("unexpected parse error: {e}"));
        assert_eq!(field, "status");
        assert_eq!(filter.get_bool("active"), Ok(true));
        assert!(parse_distinct_payload(r#"{"filter":{}}"#).is_err());
    }

    #[test]
    fn replace_one_requires_matching_document_ids() {
        let valid = r#"{"filter":{"_id":{"$oid":"507f1f77bcf86cd799439011"}},"replacement":{"_id":{"$oid":"507f1f77bcf86cd799439011"},"name":"updated"}}"#;
        assert!(parse_replace_payload(valid).is_ok());

        let mismatch = r#"{"filter":{"_id":{"$oid":"507f1f77bcf86cd799439011"}},"replacement":{"_id":{"$oid":"507f1f77bcf86cd799439012"}}}"#;
        assert!(parse_replace_payload(mismatch).is_err());
    }
}
