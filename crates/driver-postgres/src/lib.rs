use std::{sync::Arc, time::Instant};

use futures_util::TryStreamExt;
use rustls::{
    ClientConfig, DigitallySignedStruct, SignatureScheme,
    client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier},
    pki_types::{CertificateDer, ServerName, UnixTime},
};
use rustls_platform_verifier::ConfigVerifierExt;
use shunyadb_core::{
    AppError, DatabaseEngine, DriverCapabilities,
    connections::{ConnectionProfile, SslMode},
    query::{
        CellUpdateRequest, CellValue, ColumnMeta, RowPage, SchemaItem, SchemaItemKind,
        TableColumnInfo, validate_sql_identifier,
    },
};
use tokio_postgres::{Client, NoTls, Row, types::Type};
use tokio_postgres_rustls::MakeRustlsConnect;
use tokio_util::sync::CancellationToken;

/// Returns the static capabilities for the `PostgreSQL` driver.
#[must_use]
pub const fn postgres_capabilities() -> DriverCapabilities {
    DriverCapabilities {
        sql_queries: true,
        document_queries: false,
        schemas: true,
        transactions: true,
    }
}

/// Returns the engine identifier for `PostgreSQL`.
#[must_use]
pub const fn engine() -> DatabaseEngine {
    DatabaseEngine::Postgres
}

fn build_conn_string(profile: &ConnectionProfile, secret: Option<&str>) -> String {
    if let Some(raw) = secret
        && (raw.starts_with("postgres://") || raw.starts_with("postgresql://"))
    {
        return raw.to_owned();
    }

    let mut parts = vec![
        format!("host={}", profile.host.trim()),
        format!("port={}", profile.port),
        format!("dbname={}", profile.database.trim()),
    ];
    if !profile.username.trim().is_empty() {
        parts.push(format!("user={}", profile.username.trim()));
    }
    if let Some(pw) = secret
        && !pw.is_empty()
    {
        let escaped = pw.replace('\\', "\\\\").replace('\'', "\\'");
        parts.push(format!("password='{escaped}'"));
    }
    parts.join(" ")
}

#[derive(Debug)]
struct EncryptedOnlyVerifier;

impl ServerCertVerifier for EncryptedOnlyVerifier {
    fn verify_server_cert(
        &self,
        _end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn verify_tls13_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        vec![
            SignatureScheme::RSA_PKCS1_SHA256,
            SignatureScheme::ECDSA_NISTP256_SHA256,
            SignatureScheme::RSA_PSS_SHA256,
            SignatureScheme::ED25519,
            SignatureScheme::RSA_PKCS1_SHA384,
            SignatureScheme::ECDSA_NISTP384_SHA384,
            SignatureScheme::RSA_PSS_SHA384,
            SignatureScheme::RSA_PKCS1_SHA512,
            SignatureScheme::RSA_PSS_SHA512,
        ]
    }
}

fn build_tls_connector(ssl_mode: SslMode) -> Result<MakeRustlsConnect, AppError> {
    let config = if ssl_mode == SslMode::VerifyFull {
        ClientConfig::with_platform_verifier()
            .map_err(|e| AppError::ConnectionFailed(format!("TLS initialization failed: {e}")))?
    } else {
        ClientConfig::builder()
            .dangerous()
            .with_custom_certificate_verifier(Arc::new(EncryptedOnlyVerifier))
            .with_no_client_auth()
    };
    Ok(MakeRustlsConnect::new(config))
}

async fn connect_client(
    profile: &ConnectionProfile,
    secret: Option<&str>,
) -> Result<Client, AppError> {
    let conn_str = build_conn_string(profile, secret);

    if profile.ssl_mode == SslMode::Disable {
        let (client, connection) = tokio_postgres::connect(&conn_str, NoTls)
            .await
            .map_err(|e| AppError::ConnectionFailed(format!("PostgreSQL connect failed: {e}")))?;
        tokio::spawn(async move {
            if let Err(err) = connection.await {
                tracing::warn!(error = %err, "PostgreSQL connection closed with error");
            }
        });
        return Ok(client);
    }

    let tls = build_tls_connector(profile.ssl_mode)?;
    let (client, connection) = tokio_postgres::connect(&conn_str, tls)
        .await
        .map_err(|e| AppError::ConnectionFailed(format!("PostgreSQL TLS connect failed: {e}")))?;
    tokio::spawn(async move {
        if let Err(err) = connection.await {
            tracing::warn!(error = %err, "PostgreSQL TLS connection closed with error");
        }
    });
    Ok(client)
}

/// Lists tables and views in `PostgreSQL` (excluding system catalogs).
pub async fn list_schema_items(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    cancel: CancellationToken,
) -> Result<Vec<SchemaItem>, AppError> {
    let client = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };

    let sql = "SELECT table_schema, table_name, table_type
               FROM information_schema.tables
               WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
               ORDER BY table_schema, table_name
               LIMIT 2000";

    let rows = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = client.query(sql, &[]) => res.map_err(|e| AppError::ConnectionFailed(format!("schema query failed: {e}")))?,
    };

    let items = rows
        .into_iter()
        .map(|row| {
            let schema: String = row.get(0);
            let name: String = row.get(1);
            let table_type: String = row.get(2);
            let kind = if table_type.eq_ignore_ascii_case("VIEW") {
                SchemaItemKind::View
            } else {
                SchemaItemKind::Table
            };
            SchemaItem { schema, name, kind }
        })
        .collect();

    Ok(items)
}

/// Returns column structure metadata for a `PostgreSQL` table or view.
pub async fn describe_table(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    schema: &str,
    table: &str,
    cancel: CancellationToken,
) -> Result<Vec<TableColumnInfo>, AppError> {
    let client = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };

    let sql = "SELECT
                   c.column_name,
                   c.data_type,
                   c.is_nullable = 'YES' AS nullable,
                   c.column_default,
                   EXISTS (
                       SELECT 1
                       FROM information_schema.table_constraints tc
                       JOIN information_schema.key_column_usage kcu
                         ON tc.constraint_name = kcu.constraint_name
                        AND tc.table_schema = kcu.table_schema
                       WHERE tc.constraint_type = 'PRIMARY KEY'
                         AND tc.table_schema = c.table_schema
                         AND tc.table_name = c.table_name
                         AND kcu.column_name = c.column_name
                   ) AS is_primary_key
               FROM information_schema.columns c
               WHERE c.table_schema = $1 AND c.table_name = $2
               ORDER BY c.ordinal_position";

    let params: [&(dyn tokio_postgres::types::ToSql + Sync); 2] = [&schema, &table];
    let rows = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = client.query(sql, &params) => {
            res.map_err(|e| AppError::ConnectionFailed(format!("table structure query failed: {e}")))?
        }
    };

    Ok(rows
        .into_iter()
        .map(|row| TableColumnInfo {
            name: row.get(0),
            data_type: row.get(1),
            nullable: row.get(2),
            default_value: row.get(3),
            is_primary_key: row.get(4),
        })
        .collect())
}

/// Executes a paginated, cancellable `PostgreSQL` query.
pub async fn execute_query(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    sql: &str,
    page: u32,
    page_size: u32,
    cancel: CancellationToken,
) -> Result<RowPage, AppError> {
    let started = Instant::now();
    let client = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = connect_client(profile, secret) => res?,
    };

    let cancel_token = client.cancel_token();
    let cancel_clone = cancel.clone();
    let ssl_mode = profile.ssl_mode;
    tokio::spawn(async move {
        cancel_clone.cancelled().await;
        if ssl_mode == SslMode::Disable {
            let _ = cancel_token.cancel_query(NoTls).await;
        } else if let Ok(tls) = build_tls_connector(ssl_mode) {
            let _ = cancel_token.cancel_query(tls).await;
        }
    });

    let params: [&(dyn tokio_postgres::types::ToSql + Sync); 0] = [];
    let stream = tokio::select! {
        () = cancel.cancelled() => return Err(AppError::QueryCancelled),
        res = client.query_raw(sql, params) => {
            res.map_err(|e| AppError::InvalidInput(format!("PostgreSQL query error: {e}")))?
        }
    };

    futures_util::pin_mut!(stream);
    let skip_count = usize::try_from(page).unwrap_or(0) * usize::try_from(page_size).unwrap_or(100);
    let take_limit = usize::try_from(page_size).unwrap_or(100);

    let mut columns: Option<Vec<ColumnMeta>> = None;
    let mut rows = Vec::with_capacity(take_limit);
    let mut has_more = false;
    let mut index: usize = 0;

    loop {
        let next = tokio::select! {
            () = cancel.cancelled() => return Err(AppError::QueryCancelled),
            item = stream.try_next() => {
                item.map_err(|e| AppError::InvalidInput(format!("PostgreSQL stream error: {e}")))?
            }
        };

        let Some(row) = next else {
            break;
        };

        if columns.is_none() {
            columns = Some(
                row.columns()
                    .iter()
                    .map(|c| ColumnMeta {
                        name: c.name().to_owned(),
                        data_type: c.type_().name().to_owned(),
                    })
                    .collect(),
            );
        }

        if index < skip_count {
            index += 1;
            continue;
        }

        if rows.len() >= take_limit {
            has_more = true;
            break;
        }

        rows.push(decode_row(&row));
        index += 1;
    }

    let elapsed_ms = u32::try_from(started.elapsed().as_millis()).unwrap_or(u32::MAX);
    Ok(RowPage {
        columns: columns.unwrap_or_default(),
        rows,
        page,
        page_size,
        has_more,
        elapsed_ms,
    })
}

fn decode_row(row: &Row) -> Vec<CellValue> {
    (0..row.len()).map(|i| decode_cell(row, i)).collect()
}

fn decode_cell(row: &Row, idx: usize) -> CellValue {
    let col_type = row.columns()[idx].type_();
    match *col_type {
        Type::BOOL => match row.try_get::<_, Option<bool>>(idx) {
            Ok(Some(v)) => CellValue::Bool(v),
            Ok(None) => CellValue::Null,
            Err(_) => CellValue::Text("<err>".to_owned()),
        },
        Type::INT2 => match row.try_get::<_, Option<i16>>(idx) {
            Ok(Some(v)) => CellValue::Int(i32::from(v)),
            Ok(None) => CellValue::Null,
            Err(_) => CellValue::Text("<err>".to_owned()),
        },
        Type::INT4 => match row.try_get::<_, Option<i32>>(idx) {
            Ok(Some(v)) => CellValue::Int(v),
            Ok(None) => CellValue::Null,
            Err(_) => CellValue::Text("<err>".to_owned()),
        },
        Type::INT8 => match row.try_get::<_, Option<i64>>(idx) {
            Ok(Some(v)) => CellValue::Text(v.to_string()),
            Ok(None) => CellValue::Null,
            Err(_) => CellValue::Text("<err>".to_owned()),
        },
        Type::FLOAT4 => match row.try_get::<_, Option<f32>>(idx) {
            Ok(Some(v)) => CellValue::Float(f64::from(v)),
            Ok(None) => CellValue::Null,
            Err(_) => CellValue::Text("<err>".to_owned()),
        },
        Type::FLOAT8 => match row.try_get::<_, Option<f64>>(idx) {
            Ok(Some(v)) => CellValue::Float(v),
            Ok(None) => CellValue::Null,
            Err(_) => CellValue::Text("<err>".to_owned()),
        },
        Type::JSON | Type::JSONB => match row.try_get::<_, Option<serde_json::Value>>(idx) {
            Ok(Some(v)) => CellValue::Json(v.to_string()),
            Ok(None) => CellValue::Null,
            Err(_) => CellValue::Text("<err>".to_owned()),
        },
        Type::UUID => match row.try_get::<_, Option<uuid::Uuid>>(idx) {
            Ok(Some(v)) => CellValue::Text(v.to_string()),
            Ok(None) => CellValue::Null,
            Err(_) => CellValue::Text("<err>".to_owned()),
        },
        Type::TIMESTAMPTZ => match row.try_get::<_, Option<chrono::DateTime<chrono::Utc>>>(idx) {
            Ok(Some(v)) => CellValue::Text(v.to_rfc3339()),
            Ok(None) => CellValue::Null,
            Err(_) => CellValue::Text("<err>".to_owned()),
        },
        Type::TIMESTAMP => match row.try_get::<_, Option<chrono::NaiveDateTime>>(idx) {
            Ok(Some(v)) => CellValue::Text(v.to_string()),
            Ok(None) => CellValue::Null,
            Err(_) => CellValue::Text("<err>".to_owned()),
        },
        _ => match row.try_get::<_, Option<String>>(idx) {
            Ok(Some(v)) => CellValue::Text(v),
            Ok(None) => CellValue::Null,
            Err(_) => CellValue::Text(format!("<{}>", col_type.name())),
        },
    }
}

/// Executes a safe parameterized single-cell update on a `PostgreSQL` table.
pub async fn update_cell(
    profile: &ConnectionProfile,
    secret: Option<&str>,
    req: &CellUpdateRequest,
) -> Result<(), AppError> {
    let schema = validate_sql_identifier(&req.schema)?;
    let table = validate_sql_identifier(&req.table)?;
    let column = validate_sql_identifier(&req.column)?;
    let pk_col = validate_sql_identifier(&req.pk_column)?;

    let client = connect_client(profile, secret).await?;
    let sql = format!(
        "UPDATE \"{schema}\".\"{table}\" SET \"{column}\" = $1::text WHERE \"{pk_col}\"::text = $2"
    );
    let affected = client
        .execute(&sql, &[&req.new_value, &req.pk_value])
        .await
        .map_err(|e| AppError::InvalidInput(format!("PostgreSQL update failed: {e}")))?;

    if affected == 0 {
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
    fn postgres_capabilities_are_relational() {
        let caps = postgres_capabilities();
        assert!(caps.sql_queries);
        assert!(!caps.document_queries);
    }
}
