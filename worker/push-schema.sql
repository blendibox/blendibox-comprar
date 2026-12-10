-- Notificações no aparelho (Web Push) da lista "Acompanhando" (ver push-worker.js).
-- Mesmo banco da lista de presentes (binding REGISTRY_DB). Aplicar com:
--   npx wrangler d1 execute blendibox-registry --remote --file=push-schema.sql
--
-- Só entra aqui quem aceitou as notificações no navegador. Nada de nome ou
-- e-mail: o aparelho é o endereço técnico de push que o navegador gera.

-- Um aparelho/navegador inscrito. id = SHA-256 do endpoint (hex).
CREATE TABLE IF NOT EXISTS push_devices (
  id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_sync_at INTEGER NOT NULL,
  -- última notificação enviada (intervalo mínimo entre duas, ver MIN_GAP_MS)
  last_push_at INTEGER NOT NULL DEFAULT 0
);

-- Produtos acompanhados por aparelho (cópia da lista "Acompanhando" do site).
-- Horários em milissegundos (Date.now()).
CREATE TABLE IF NOT EXISTS push_items (
  device_id TEXT NOT NULL,
  product_key TEXT NOT NULL,          -- "<loja>/<slug>"
  name TEXT NOT NULL,
  image TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL,                 -- link da loja (afiliado)
  store TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'BRL',
  seen_price REAL NOT NULL,           -- preço na última visita
  price REAL NOT NULL,                -- preço mais recente conferido
  last_seen_at INTEGER NOT NULL,      -- última visita (a sequência conta daqui)
  step INTEGER NOT NULL DEFAULT 0,    -- próximo lembrete da sequência (1 h, 1, 2, 7, 15, 30 dias)
  next_at INTEGER,                    -- quando o próximo lembrete vence; NULL = acabou
  drop_alert_price REAL,              -- última queda já avisada
  checked_at INTEGER NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0,    -- 1 = foi à loja pela notificação (o site apaga na próxima sincronização)
  PRIMARY KEY (device_id, product_key)
);

CREATE INDEX IF NOT EXISTS push_items_next_at ON push_items (done, next_at);
CREATE INDEX IF NOT EXISTS push_items_checked_at ON push_items (done, checked_at);
CREATE INDEX IF NOT EXISTS push_items_product ON push_items (product_key);
