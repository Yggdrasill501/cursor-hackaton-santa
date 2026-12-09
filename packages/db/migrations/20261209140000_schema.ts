import { type Kysely, sql } from "kysely";

// Shared tables (tokens only) plus the vault (real values), in one database owned by apps/api.
// Enums are text + CHECK so the unions in @repo/contract stay the source of truth.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE organisations (
      id       text PRIMARY KEY,
      name     text NOT NULL,
      kind     text NOT NULL CHECK (kind IN ('hq','workshop','contractor','logistics','finance')),
      external boolean NOT NULL DEFAULT false
    )
  `.execute(db);

  await sql`
    CREATE TABLE items (
      id            text PRIMARY KEY,
      name          text NOT NULL,
      attrs         jsonb NOT NULL DEFAULT '{}',
      unit_cost_eur integer NOT NULL CHECK (unit_cost_eur >= 0)
    )
  `.execute(db);

  await sql`
    CREATE TABLE stock (
      org_id     text NOT NULL REFERENCES organisations(id),
      item_id    text NOT NULL REFERENCES items(id),
      qty        integer NOT NULL CHECK (qty >= 0),
      reserved   integer NOT NULL DEFAULT 0 CHECK (reserved >= 0 AND reserved <= qty),
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (org_id, item_id)
    )
  `.execute(db);

  await sql`
    CREATE TABLE requests (
      id               integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      source           text NOT NULL CHECK (source IN ('drone','traffic')),
      subject_token    text NOT NULL,
      city_token       text,
      address_token    text,
      zone             text NOT NULL,
      text_with_tokens text NOT NULL,
      attrs            jsonb NOT NULL DEFAULT '{}',
      item_id          text REFERENCES items(id),
      verdict          text CHECK (verdict IN ('nice','naughty')),
      verdict_reason   text,
      status           text NOT NULL DEFAULT 'received'
                       CHECK (status IN ('received','judged','ordered','delivered','failed')),
      created_at       timestamptz NOT NULL DEFAULT now(),
      updated_at       timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`
    CREATE TABLE transfers (
      id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      request_id integer REFERENCES requests(id) ON DELETE CASCADE,
      from_org   text NOT NULL REFERENCES organisations(id),
      to_org     text NOT NULL REFERENCES organisations(id),
      item_id    text NOT NULL REFERENCES items(id),
      qty        integer NOT NULL CHECK (qty > 0),
      status     text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','done','rejected')),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK (from_org <> to_org)
    )
  `.execute(db);

  await sql`
    CREATE TABLE tasks (
      id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      request_id    integer NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
      lane          text NOT NULL CHECK (lane IN ('stock','card','logistics','finance')),
      org_id        text NOT NULL REFERENCES organisations(id),
      model         text NOT NULL CHECK (model IN ('sonnet','haiku','grok','llama')),
      fallback_from text CHECK (fallback_from IN ('sonnet','haiku','grok','llama')),
      status        text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed')),
      input         jsonb NOT NULL,
      output        jsonb,
      error         text,
      started_at    timestamptz,
      finished_at   timestamptz,
      created_at    timestamptz NOT NULL DEFAULT now(),
      UNIQUE (request_id, lane)
    )
  `.execute(db);

  await sql`
    CREATE TABLE alerts (
      id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      request_id  integer REFERENCES requests(id) ON DELETE CASCADE,
      org_id      text NOT NULL REFERENCES organisations(id),
      item_id     text NOT NULL REFERENCES items(id),
      kind        text NOT NULL CHECK (kind IN ('out_of_stock')),
      message     text NOT NULL,
      opened_at   timestamptz NOT NULL DEFAULT now(),
      resolved_at timestamptz
    )
  `.execute(db);
  await sql`
    CREATE UNIQUE INDEX alerts_one_open ON alerts (org_id, item_id, kind) WHERE resolved_at IS NULL
  `.execute(db);

  await sql`
    CREATE TABLE events (
      id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      ts            timestamptz NOT NULL DEFAULT now(),
      request_id    integer REFERENCES requests(id) ON DELETE CASCADE,
      task_id       integer REFERENCES tasks(id) ON DELETE CASCADE,
      org_id        text REFERENCES organisations(id),
      lane          text CHECK (lane IN ('hq','stock','card','logistics','finance')),
      actor_kind    text NOT NULL CHECK (actor_kind IN ('agent','executor','system')),
      agent         text,
      model         text CHECK (model IN ('sonnet','haiku','grok','llama')),
      fallback_from text CHECK (fallback_from IN ('sonnet','haiku','grok','llama')),
      action        text NOT NULL,
      saw_text      text,
      args          jsonb NOT NULL DEFAULT '{}',
      result        jsonb NOT NULL DEFAULT '{}',
      ok            boolean NOT NULL DEFAULT true,
      duration_ms   integer
    )
  `.execute(db);
  await sql`CREATE INDEX events_request_id ON events (request_id)`.execute(db);

  // Vault: real values. Only apps/api/src/vault reads this table; no list endpoint ever selects from it.
  await sql`
    CREATE TABLE vault_entries (
      token            text PRIMARY KEY,
      type             text NOT NULL CHECK (type IN ('CHILD','CITY','ADDRESS','EMAIL','PHONE')),
      n                integer NOT NULL CHECK (n > 0),
      real_value       text NOT NULL,
      normalized_value text NOT NULL,
      seeded           boolean NOT NULL DEFAULT false,
      created_at       timestamptz NOT NULL DEFAULT now(),
      UNIQUE (type, n),
      UNIQUE (type, normalized_value),
      CHECK (token = '[[' || type || '_' || n || ']]')
    )
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS vault_entries`.execute(db);
  await sql`DROP TABLE IF EXISTS events`.execute(db);
  await sql`DROP TABLE IF EXISTS alerts`.execute(db);
  await sql`DROP TABLE IF EXISTS tasks`.execute(db);
  await sql`DROP TABLE IF EXISTS transfers`.execute(db);
  await sql`DROP TABLE IF EXISTS requests`.execute(db);
  await sql`DROP TABLE IF EXISTS stock`.execute(db);
  await sql`DROP TABLE IF EXISTS items`.execute(db);
  await sql`DROP TABLE IF EXISTS organisations`.execute(db);
}
