import { NextResponse } from "next/server";
import { query, ensureSchema } from "@/lib/db";
import { validateDeployment, parseId } from "@/lib/validation";

export const dynamic = "force-dynamic";

const notFound = () => NextResponse.json({ error: "Deployment record not found." }, { status: 404 });
const badId = () => NextResponse.json({ error: "Invalid deployment id." }, { status: 400 });

// GET /api/deployments/:id -> one deployment record
export async function GET(request, { params }) {
  const id = parseId((await params).id);
  if (!id) return badId();

  try {
    await ensureSchema();
    const result = await query(`SELECT * FROM deployments WHERE id = $1`, [id]);
    if (result.rowCount === 0) return notFound();
    return NextResponse.json(result.rows[0]);
  } catch (err) {
    console.error(`[api] GET /api/deployments/${id} failed:`, err.message);
    return NextResponse.json({ error: "Could not load the deployment record." }, { status: 500 });
  }
}

// PUT /api/deployments/:id -> update a deployment record
export async function PUT(request, { params }) {
  const id = parseId((await params).id);
  if (!id) return badId();

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON in request body." }, { status: 400 });
  }

  const { data, errors } = validateDeployment(body);
  if (errors) {
    return NextResponse.json({ error: "Validation failed.", details: errors }, { status: 400 });
  }

  try {
    await ensureSchema();
    const result = await query(
      `UPDATE deployments
          SET app_name = $1, version = $2, environment = $3, status = $4,
              deployment_date = $5, description = $6, updated_at = NOW()
        WHERE id = $7
        RETURNING *`,
      [data.app_name, data.version, data.environment, data.status, data.deployment_date, data.description, id]
    );
    if (result.rowCount === 0) return notFound();
    return NextResponse.json(result.rows[0]);
  } catch (err) {
    console.error(`[api] PUT /api/deployments/${id} failed:`, err.message);
    return NextResponse.json({ error: "Could not update the deployment record." }, { status: 500 });
  }
}

// DELETE /api/deployments/:id -> delete a deployment record
export async function DELETE(request, { params }) {
  const id = parseId((await params).id);
  if (!id) return badId();

  try {
    await ensureSchema();
    const result = await query(`DELETE FROM deployments WHERE id = $1 RETURNING id`, [id]);
    if (result.rowCount === 0) return notFound();
    return NextResponse.json({ message: "Deployment record deleted.", id });
  } catch (err) {
    console.error(`[api] DELETE /api/deployments/${id} failed:`, err.message);
    return NextResponse.json({ error: "Could not delete the deployment record." }, { status: 500 });
  }
}
