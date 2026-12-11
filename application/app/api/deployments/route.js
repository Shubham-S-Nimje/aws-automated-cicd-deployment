import { NextResponse } from "next/server";
import { query, ensureSchema } from "@/lib/db";
import { validateDeployment } from "@/lib/validation";

// Always run on each request; never cache database results.
export const dynamic = "force-dynamic";

// GET /api/deployments -> list all deployment records (newest first)
export async function GET() {
  try {
    await ensureSchema();
    const result = await query(
      `SELECT * FROM deployments ORDER BY deployment_date DESC, id DESC`
    );
    return NextResponse.json(result.rows);
  } catch (err) {
    console.error("[api] GET /api/deployments failed:", err.message);
    return NextResponse.json(
      { error: "Could not load deployments. Please check the database connection." },
      { status: 500 }
    );
  }
}

// POST /api/deployments -> create a new deployment record
export async function POST(request) {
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
      `INSERT INTO deployments (app_name, version, environment, status, deployment_date, description)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [data.app_name, data.version, data.environment, data.status, data.deployment_date, data.description]
    );
    return NextResponse.json(result.rows[0], { status: 201 });
  } catch (err) {
    console.error("[api] POST /api/deployments failed:", err.message);
    return NextResponse.json({ error: "Could not create the deployment record." }, { status: 500 });
  }
}
