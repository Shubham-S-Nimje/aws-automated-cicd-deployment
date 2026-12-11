"use client";

import { useState } from "react";

export default function ConfirmDialog({ title, message, confirmLabel = "Delete", onConfirm, onCancel }) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  async function handleConfirm() {
    setWorking(true);
    setError("");
    try {
      await onConfirm();
    } catch (err) {
      setError(err.message || "Something went wrong.");
      setWorking(false);
    }
  }

  return (
    <div className="modal-backdrop" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
      <div className="modal modal-small">
        <h2 id="confirm-title">{title}</h2>
        <p>{message}</p>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="modal-actions">
          <button className="btn btn-secondary" onClick={onCancel} disabled={working}>Cancel</button>
          <button className="btn btn-danger" onClick={handleConfirm} disabled={working} autoFocus>
            {working ? "Deleting..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
