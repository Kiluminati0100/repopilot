import type { IncomingMessage, ServerResponse } from "node:http";
import { createProbot } from "probot";
import { runStaleSweepForAllInstallations } from "../../src/cron.js";

/**
 * Vercel Cron endpoint — drives the daily stale sweep.
 *
 * Schedule is configured in `vercel.json` under `crons` (default: `0 0 * * *`,
 * midnight UTC daily). Vercel makes a GET request to this path on schedule.
 *
 * Authentication:
 *   - If `CRON_SECRET` env var is set, the request must include an
 *     `Authorization: Bearer <CRON_SECRET>` header. Vercel Cron automatically
 *     sends this when you set the env var.
 *   - If `CRON_SECRET` is unset, the endpoint is open (the sweep is
 *     idempotent and harmless if triggered externally).
 *
 * The endpoint iterates every installation of the app, every repo in each
 * installation, loads per-repo config, and runs the stale sweep. Returns a
 * JSON summary that's useful for log scraping.
 */

const probot = createProbot();

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method !== "GET" && req.method !== "POST") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: "Method not allowed" }));
    return;
  }

  // Verify CRON_SECRET if configured.
  if (process.env.CRON_SECRET) {
    const auth = req.headers.authorization || "";
    if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
      res.statusCode = 401;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: false, error: "Unauthorized" }));
      return;
    }
  }

  const log = probot.log.child({ cron: "stale" });

  try {
    const result = await runStaleSweepForAllInstallations(probot, log);
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: true, ...result }));
  } catch (err: any) {
    log.error({ err: err.message }, "stale cron failed");
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: err.message }));
  }
}
