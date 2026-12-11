-- Deployment Manager - database schema
--
-- The application creates this table automatically on first use
-- (see lib/db.js -> ensureSchema). This file is provided so the table can
-- also be created manually, for example on AWS RDS with:
--   psql -h <rds-endpoint> -U <user> -d deployments_db -f schema.sql

CREATE TABLE IF NOT EXISTS deployments (
  id              SERIAL PRIMARY KEY,
  app_name        VARCHAR(100) NOT NULL,
  version         VARCHAR(50)  NOT NULL,
  environment     VARCHAR(20)  NOT NULL,   -- Development | Staging | Production
  status          VARCHAR(20)  NOT NULL,   -- Pending | In Progress | Success | Failed | Rolled Back
  deployment_date DATE         NOT NULL,
  description     TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
