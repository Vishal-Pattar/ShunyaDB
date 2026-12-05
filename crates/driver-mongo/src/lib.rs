use std::time::Instant;

use futures_util::TryStreamExt;
use mongodb::{
    Client,
    bson::{Bson, Document},
};
use shunyadb_core::{
    AppError, DatabaseEngine, DriverCapabilities,
    connections::ConnectionProfile,
    query::{DocumentPage, QueryRequest, SchemaItem, SchemaItemKind},
};
use tokio_util::sync::CancellationToken;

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

/// Executes a paginated, cancellable `MongoDB` operation (`find`, `insertOne`, `deleteOne`, `deleteMany`, `drop`).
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
    let trimmed = request.query.trim();
    let doc: Document = if trimmed.is_empty() {
        Document::new()
    } else {
        serde_json::from_str(trimmed)
            .map_err(|e| AppError::InvalidInput(format!("invalid JSON payload: {e}")))?
    };

    let client = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };
    let db = client.database(profile.database.trim());
    let coll = db.collection::<Document>(collection_name.trim());

    let summary = match op.as_str() {
        "insertone" => {
            let res = coll
                .insert_one(doc)
                .await
                .map_err(|e| AppError::InvalidInput(format!("insertOne failed: {e}")))?;
            format!(
                "{{\"acknowledged\": true, \"insertedId\": \"{}\"}}",
                res.inserted_id
            )
        }
        "deleteone" => {
            let res = coll
                .delete_one(doc)
                .await
                .map_err(|e| AppError::InvalidInput(format!("deleteOne failed: {e}")))?;
            format!("{{\"deletedCount\": {}}}", res.deleted_count)
        }
        "deletemany" => {
            let res = coll
                .delete_many(doc)
                .await
                .map_err(|e| AppError::InvalidInput(format!("deleteMany failed: {e}")))?;
            format!("{{\"deletedCount\": {}}}", res.deleted_count)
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
}
