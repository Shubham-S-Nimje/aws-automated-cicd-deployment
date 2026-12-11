"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import SummaryCards from "@/components/SummaryCards";
import DeploymentTable from "@/components/DeploymentTable";
import DeploymentForm from "@/components/DeploymentForm";
import ConfirmDialog from "@/components/ConfirmDialog";
import { ENVIRONMENTS, STATUSES } from "@/lib/constants";

// Small helper: call the API and turn error responses into thrown errors.
async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (HTTP ${response.status})`);
    error.details = data.details;
    throw error;
  }
  return data;
}

export default function DashboardPage() {
  const [deployments, setDeployments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");

  const [formRecord, setFormRecord] = useState(undefined); // undefined = closed, null = add, object = edit
  const [deleteRecord, setDeleteRecord] = useState(null);

  const [search, setSearch] = useState("");
  const [envFilter, setEnvFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [server, setServer] = useState(null);

  const loadDeployments = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      setDeployments(await api("/api/deployments"));
    } catch (err) {
      setLoadError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDeployments();
    // Show which server answered: useful to see the ALB switching between EC2 instances.
    fetch("/api/health", { cache: "no-store" })
      .then((r) => r.json())
      .then(setServer)
      .catch(() => setServer(null));
  }, [loadDeployments]);

  // Hide the success message after a few seconds.
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return deployments.filter((d) => {
      if (envFilter && d.environment !== envFilter) return false;
      if (statusFilter && d.status !== statusFilter) return false;
      if (!term) return true;
      return [d.app_name, d.version, d.description].some((v) => (v || "").toLowerCase().includes(term));
    });
  }, [deployments, search, envFilter, statusFilter]);

  async function handleSave(values) {
    if (formRecord) {
      const updated = await api(`/api/deployments/${formRecord.id}`, {
        method: "PUT",
        body: JSON.stringify(values),
      });
      setDeployments((list) => list.map((d) => (d.id === updated.id ? updated : d)));
      setNotice(`Deployment "${updated.app_name} ${updated.version}" updated.`);
    } else {
      await api("/api/deployments", { method: "POST", body: JSON.stringify(values) });
      setNotice(`Deployment "${values.app_name} ${values.version}" added.`);
      await loadDeployments(); // reload so the new record appears in the right order
    }
    setFormRecord(undefined);
  }

  async function handleDelete() {
    await api(`/api/deployments/${deleteRecord.id}`, { method: "DELETE" });
    setDeployments((list) => list.filter((d) => d.id !== deleteRecord.id));
    setNotice(`Deployment "${deleteRecord.app_name} ${deleteRecord.version}" deleted.`);
    setDeleteRecord(null);
  }

  return (
    <div className="page">
      <header className="header">
        <div>
          <h1>Deployment Manager</h1>
          <p className="muted">Track application releases across Development, Staging and Production.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setFormRecord(null)}>+ Add Deployment</button>
      </header>

      {notice && <div className="alert alert-success" role="status">{notice}</div>}

      <SummaryCards deployments={deployments} />

      <section className="panel">
        <div className="toolbar">
          <input
            className="search"
            type="search"
            placeholder="Search application, version or description..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search deployments"
          />
          <select value={envFilter} onChange={(e) => setEnvFilter(e.target.value)} aria-label="Filter by environment">
            <option value="">All environments</option>
            {ENVIRONMENTS.map((env) => <option key={env}>{env}</option>)}
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status">
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
          <button className="btn btn-secondary" onClick={loadDeployments} disabled={loading}>
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        {loading && deployments.length === 0 ? (
          <div className="loading"><span className="spinner" aria-hidden="true" /> Loading deployments...</div>
        ) : loadError ? (
          <div className="alert alert-error">
            {loadError}{" "}
            <button className="link-button" onClick={loadDeployments}>Try again</button>
          </div>
        ) : (
          <DeploymentTable deployments={filtered} onEdit={setFormRecord} onDelete={setDeleteRecord} />
        )}
      </section>

      <footer className="footer">
        {server ? (
          <>
            Served by <strong>{server.instance}</strong> · version <strong>{server.version}</strong> ·
            database{" "}
            <span className={server.database === "connected" ? "text-ok" : "text-bad"}>{server.database}</span>
          </>
        ) : (
          "Server information unavailable"
        )}
      </footer>

      {formRecord !== undefined && (
        <DeploymentForm record={formRecord} onSubmit={handleSave} onCancel={() => setFormRecord(undefined)} />
      )}

      {deleteRecord && (
        <ConfirmDialog
          title="Delete deployment?"
          message={`This will permanently delete "${deleteRecord.app_name} ${deleteRecord.version}" (${deleteRecord.environment}). This cannot be undone.`}
          onConfirm={handleDelete}
          onCancel={() => setDeleteRecord(null)}
        />
      )}
    </div>
  );
}
