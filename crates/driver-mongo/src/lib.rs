use shunyadb_core::{DatabaseEngine, DriverCapabilities};

/// Returns the static capabilities for the MongoDB driver.
#[must_use]
pub const fn mongo_capabilities() -> DriverCapabilities {
    DriverCapabilities {
        sql_queries: false,
        document_queries: true,
        schemas: false,
        transactions: true,
    }
}

/// Returns the engine identifier for MongoDB.
#[must_use]
pub const fn engine() -> DatabaseEngine {
    DatabaseEngine::MongoDb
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
