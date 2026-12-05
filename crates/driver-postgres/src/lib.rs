use shunyadb_core::{DatabaseEngine, DriverCapabilities};

/// Returns the static capabilities for the PostgreSQL driver.
#[must_use]
pub const fn postgres_capabilities() -> DriverCapabilities {
    DriverCapabilities {
        sql_queries: true,
        document_queries: false,
        schemas: true,
        transactions: true,
    }
}

/// Returns the engine identifier for PostgreSQL.
#[must_use]
pub const fn engine() -> DatabaseEngine {
    DatabaseEngine::Postgres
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
