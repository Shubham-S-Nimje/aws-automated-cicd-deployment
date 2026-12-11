import StatusBadge from "./StatusBadge";

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(`${value}T00:00:00`);
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export default function DeploymentTable({ deployments, onEdit, onDelete }) {
  if (deployments.length === 0) {
    return (
      <div className="empty-state">
        <p>No deployment records found.</p>
        <p className="muted">Click &quot;Add Deployment&quot; to create the first record.</p>
      </div>
    );
  }

  return (
    <div className="table-wrapper">
      <table className="table">
        <thead>
          <tr>
            <th>#</th>
            <th>Application</th>
            <th>Version</th>
            <th>Environment</th>
            <th>Status</th>
            <th>Deployment Date</th>
            <th>Description</th>
            <th className="actions-col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {deployments.map((d) => (
            <tr key={d.id}>
              <td data-label="#">{d.id}</td>
              <td data-label="Application" className="strong">{d.app_name}</td>
              <td data-label="Version"><code>{d.version}</code></td>
              <td data-label="Environment">
                <span className={`env env-${d.environment.toLowerCase()}`}>{d.environment}</span>
              </td>
              <td data-label="Status"><StatusBadge status={d.status} /></td>
              <td data-label="Deployment Date">{formatDate(d.deployment_date)}</td>
              <td data-label="Description" className="description">{d.description || "-"}</td>
              <td data-label="Actions" className="actions-col">
                <button className="btn btn-small btn-secondary" onClick={() => onEdit(d)}>Edit</button>
                <button className="btn btn-small btn-danger" onClick={() => onDelete(d)}>Delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
