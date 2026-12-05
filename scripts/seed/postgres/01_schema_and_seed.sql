-- ShunyaDB development seed: covers enums, JSONB, arrays, NULLs, huge text, composite keys, and 1M+ rows.

CREATE TYPE order_status AS ENUM ('pending', 'processing', 'shipped', 'delivered', 'cancelled');

CREATE TABLE customers (
    id BIGSERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT,
    tags TEXT[] NOT NULL DEFAULT '{}',
    preferences JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE edge_cases (
    tenant_id INT NOT NULL,
    item_id INT NOT NULL,
    status order_status NOT NULL DEFAULT 'pending',
    nullable_note TEXT,
    huge_payload TEXT,
    numbers INT[],
    metadata JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, item_id)
);

-- Seed customers
INSERT INTO customers (email, full_name, tags, preferences)
VALUES
    ('alice@example.com', 'Alice Vance', ARRAY['vip', 'beta'], '{"theme":"dark","notifications":{"email":true,"sms":false}}'::jsonb),
    ('bob@example.com', NULL, ARRAY[]::TEXT[], NULL),
    ('carol@example.com', 'Carol Danvers', ARRAY['enterprise'], '{"limits":[10,20,50],"region":"us-east"}'::jsonb);

-- Seed edge cases including huge text (~64KB) and NULLs
INSERT INTO edge_cases (tenant_id, item_id, status, nullable_note, huge_payload, numbers, metadata)
VALUES
    (1, 1, 'shipped', NULL, repeat('ShunyaDB-Large-Text-Block-', 2500), ARRAY[1, 2, NULL, 4], '{"nested":{"a":[1,2,3],"flag":true}}'::jsonb),
    (1, 2, 'cancelled', 'Cancelled by user', NULL, NULL, '{"reason":null,"retries":0}'::jsonb),
    (2, 1, 'pending', '', 'short', ARRAY[]::INT[], '{}'::jsonb);

-- Seed 1,000,000+ rows for virtualization & pagination stress testing
CREATE TABLE events_million (
    id BIGSERIAL PRIMARY KEY,
    event_type TEXT NOT NULL,
    severity SMALLINT NOT NULL,
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO events_million (event_type, severity, payload, created_at)
SELECT
    (ARRAY['query.exec', 'conn.open', 'conn.close', 'auth.unlock', 'export.csv'])[1 + (g % 5)],
    (g % 5)::SMALLINT,
    jsonb_build_object('seq', g, 'ok', (g % 10) <> 0, 'ms', (g % 250)),
    NOW() - ((1000000 - g) * INTERVAL '1 second')
FROM generate_series(1, 1000000) AS g;
