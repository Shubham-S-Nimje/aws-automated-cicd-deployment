import { ENVIRONMENTS, STATUSES } from "./constants";

/**
 * Checks the request body for a deployment record.
 * Returns { data } when valid, or { errors } (field -> message) when invalid.
 */
export function validateDeployment(body) {
  const errors = {};

  if (!body || typeof body !== "object") {
    return { errors: { body: "Request body must be a JSON object." } };
  }

  const clean = (value) => (typeof value === "string" ? value.trim() : "");

  const data = {
    app_name: clean(body.app_name),
    version: clean(body.version),
    environment: clean(body.environment),
    status: clean(body.status),
    deployment_date: clean(body.deployment_date),
    description: clean(body.description),
  };

  if (!data.app_name) errors.app_name = "Application name is required.";
  else if (data.app_name.length > 100) errors.app_name = "Application name must be 100 characters or less.";

  if (!data.version) errors.version = "Version is required.";
  else if (data.version.length > 50) errors.version = "Version must be 50 characters or less.";

  if (!ENVIRONMENTS.includes(data.environment)) {
    errors.environment = `Environment must be one of: ${ENVIRONMENTS.join(", ")}.`;
  }

  if (!STATUSES.includes(data.status)) {
    errors.status = `Status must be one of: ${STATUSES.join(", ")}.`;
  }

  if (!isValidDate(data.deployment_date)) {
    errors.deployment_date = "Deployment date must be a valid date (YYYY-MM-DD).";
  }

  if (data.description.length > 1000) {
    errors.description = "Description must be 1000 characters or less.";
  }

  if (Object.keys(errors).length > 0) return { errors };
  return { data };
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** Converts a route parameter to a positive integer id, or null if invalid. */
export function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}
