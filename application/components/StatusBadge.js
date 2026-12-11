// Maps each status to a CSS class so the colour is defined in one place.
const STATUS_CLASS = {
  Pending: "badge-pending",
  "In Progress": "badge-progress",
  Success: "badge-success",
  Failed: "badge-failed",
  "Rolled Back": "badge-rolledback",
};

export default function StatusBadge({ status }) {
  return (
    <span className={`badge ${STATUS_CLASS[status] || ""}`}>
      <span className="badge-dot" aria-hidden="true" />
      {status}
    </span>
  );
}
