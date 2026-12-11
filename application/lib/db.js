import { Pool, types } from "pg";

// Return DATE columns as plain "YYYY-MM-DD" strings instead of JavaScript
// Date objects. This avoids dates shifting by one day because of time zones.
types.setTypeParser(1082, (value) => value);

function createPool() {
  const newPool = new Pool({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME || "deployments_db",
    user: process.env.DB_USER || "postgres",
    password: process.env.DB_PASSWORD || "",
    // AWS RDS requires/encourages SSL. Enable it with DB_SSL=true.
    ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: false } : false,
    max: 10,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
  });

  // An idle client losing its connection must not crash the whole app.
  newPool.on("error", (err) => {
    console.error("[db] Unexpected error on idle PostgreSQL client:", err.message);
  });

  return newPool;
}

// Keep a single pool per process. In development, Next.js reloads modules,
// so the pool is stored on globalThis to avoid opening new pools each reload.
const globalForDb = globalThis;

export function getPool() {
  if (!globalForDb.__pgPool) {
    globalForDb.__pgPool = createPool();
  }
  return globalForDb.__pgPool;
}

export async function query(text, params) {
  return getPool().query(text, params);
}

const CREATE_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS deployments (
    id              SERIAL PRIMARY KEY,
    app_name        VARCHAR(100) NOT NULL,
    version         VARCHAR(50)  NOT NULL,
    environment     VARCHAR(20)  NOT NULL,
    status          VARCHAR(20)  NOT NULL,
    deployment_date DATE         NOT NULL,
    description     TEXT,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
  )
`;

// Creates the "deployments" table the first time the app talks to the
// database. Both EC2 instances share one RDS database and may start at the
// same moment, so an advisory lock makes sure only one creates the table.
export async function ensureSchema() {
  if (globalForDb.__schemaReady) return;

  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(424242)");
    await client.query(CREATE_TABLE_SQL);
    await client.query("COMMIT");
    globalForDb.__schemaReady = true;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
