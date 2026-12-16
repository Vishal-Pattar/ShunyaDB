-- ShunyaDB MySQL dev seed (runs on first container init).
CREATE TABLE IF NOT EXISTS users (
  id INT NOT NULL AUTO_INCREMENT,
  email VARCHAR(255) NOT NULL,
  display_name VARCHAR(120) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  profile JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email)
) ENGINE = InnoDB;

CREATE TABLE IF NOT EXISTS orders (
  id BIGINT NOT NULL AUTO_INCREMENT,
  user_id INT NOT NULL,
  total DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  PRIMARY KEY (id),
  CONSTRAINT fk_orders_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB;

INSERT INTO users (email, display_name, profile) VALUES
  ('ada@example.com', 'Ada Lovelace', JSON_OBJECT('plan', 'PROFESSIONAL', 'quota', 10)),
  ('grace@example.com', 'Grace Hopper', JSON_OBJECT('plan', 'BUNDLED', 'quota', 5))
ON DUPLICATE KEY UPDATE email = VALUES(email);

INSERT INTO orders (user_id, total, status) VALUES
  ((SELECT id FROM users WHERE email = 'ada@example.com'), 49.99, 'paid'),
  ((SELECT id FROM users WHERE email = 'grace@example.com'), 12.30, 'pending');
