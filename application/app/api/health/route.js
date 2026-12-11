import os from "node:os";
import { NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * GET /api/health
 *
 * Used by:
 *  - the AWS ALB target group health check (is this EC2 target healthy?)
 *  - the Jenkins validation step after a new deployment (is the new version working?)
 *
 * Returns HTTP 200 when the app is running AND the database answers.
 * Returns HTTP 503 when the database cannot be reached.
 */
export async function GET() {
  const info = {
    application: "deployment-manager",
    version: process.env.APP_VERSION || "unknown",
    instance: process.env.INSTANCE_NAME || os.hostname(),
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  };
  const headers = { "Cache-Control": "no-store" };

  const started = Date.now();
  try {
    await query("SELECT 1");
    return NextResponse.json(
      { status: "healthy", database: "connected", dbResponseMs: Date.now() - started, ...info },
      { status: 200, headers }
    );
  } catch (err) {
    console.error("[health] Database check failed:", err.message);
    return NextResponse.json(
      { status: "unhealthy", database: "disconnected", ...info },
      { status: 503, headers }
    );
  }
}
