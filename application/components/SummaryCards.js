import { STATUSES } from "@/lib/constants";

const CARD_CLASS = {
  Pending: "card-pending",
  "In Progress": "card-progress",
  Success: "card-success",
  Failed: "card-failed",
  "Rolled Back": "card-rolledback",
};

export default function SummaryCards({ deployments }) {
  // Count how many records have each status.
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const d of deployments) {
    if (counts[d.status] !== undefined) counts[d.status] += 1;
  }

  return (
    <section className="cards" aria-label="Deployment summary">
      <div className="card card-total">
        <span className="card-label">Total Deployments</span>
        <span className="card-value">{deployments.length}</span>
      </div>
      {STATUSES.map((status) => (
        <div key={status} className={`card ${CARD_CLASS[status]}`}>
          <span className="card-label">{status}</span>
          <span className="card-value">{counts[status]}</span>
        </div>
      ))}
    </section>
  );
}
