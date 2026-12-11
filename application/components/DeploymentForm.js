"use client";

import { useState } from "react";
import { ENVIRONMENTS, STATUSES } from "@/lib/constants";

function today() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now - offset).toISOString().slice(0, 10);
}

const EMPTY_FORM = {
  app_name: "",
  version: "",
  environment: "Development",
  status: "Pending",
  deployment_date: "",
  description: "",
};

/**
 * Modal form used for both "Add" (record = null) and "Edit" (record = existing row).
 * onSubmit must return a promise; it may throw an error with a `details` object
 * containing field-level validation messages from the API.
 */
export default function DeploymentForm({ record, onSubmit, onCancel }) {
  const isEdit = Boolean(record);
  const [form, setForm] = useState(() =>
    record
      ? { ...EMPTY_FORM, ...record, description: record.description || "" }
      : { ...EMPTY_FORM, deployment_date: today() }
  );
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  function handleChange(event) {
    const { name, value } = event.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    setFieldErrors((prev) => ({ ...prev, [name]: undefined }));
  }

  // Basic checks in the browser. The API repeats these checks on the server.
  function validate() {
    const errors = {};
    if (!form.app_name.trim()) errors.app_name = "Application name is required.";
    if (!form.version.trim()) errors.version = "Version is required.";
    if (!form.deployment_date) errors.deployment_date = "Deployment date is required.";
    return errors;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError("");

    const errors = validate();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSaving(true);
    try {
      await onSubmit({
        app_name: form.app_name,
        version: form.version,
        environment: form.environment,
        status: form.status,
        deployment_date: form.deployment_date,
        description: form.description,
      });
    } catch (err) {
      setFormError(err.message || "Something went wrong.");
      if (err.details) setFieldErrors(err.details);
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="form-title">
      <form className="modal" onSubmit={handleSubmit} noValidate>
        <h2 id="form-title">{isEdit ? "Edit Deployment" : "Add Deployment"}</h2>

        {formError && <div className="alert alert-error">{formError}</div>}

        <div className="form-grid">
          <Field label="Application Name" error={fieldErrors.app_name}>
            <input name="app_name" value={form.app_name} onChange={handleChange}
              placeholder="e.g. payment-service" maxLength={100} autoFocus />
          </Field>

          <Field label="Version" error={fieldErrors.version}>
            <input name="version" value={form.version} onChange={handleChange}
              placeholder="e.g. v1.4.2" maxLength={50} />
          </Field>

          <Field label="Environment" error={fieldErrors.environment}>
            <select name="environment" value={form.environment} onChange={handleChange}>
              {ENVIRONMENTS.map((env) => <option key={env}>{env}</option>)}
            </select>
          </Field>

          <Field label="Deployment Status" error={fieldErrors.status}>
            <select name="status" value={form.status} onChange={handleChange}>
              {STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>

          <Field label="Deployment Date" error={fieldErrors.deployment_date}>
            <input type="date" name="deployment_date" value={form.deployment_date} onChange={handleChange} />
          </Field>

          <Field label="Description" error={fieldErrors.description} wide>
            <textarea name="description" value={form.description} onChange={handleChange}
              rows={3} maxLength={1000} placeholder="What changed in this deployment?" />
          </Field>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? "Saving..." : isEdit ? "Save Changes" : "Add Deployment"}
          </button>
        </div>
      </form>
    </div>
  );
}

function Field({ label, error, wide, children }) {
  return (
    <label className={`field ${wide ? "field-wide" : ""} ${error ? "field-invalid" : ""}`}>
      <span className="field-label">{label}</span>
      {children}
      {error && <span className="field-error">{error}</span>}
    </label>
  );
}
