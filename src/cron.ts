import type { Probot } from "probot";
import type { Logger } from "pino";
import { loadConfig } from "./config.js";
import { runStaleSweep } from "./features/stale.js";

/**
 * Drives the stale sweep across every installation of the app.
 *
 * Triggered by the Vercel Cron endpoint at `/api/cron/stale` (see
 * `api/cron/stale.ts`). The cron runs once per day at midnight UTC by
 * default — adjust the schedule in `vercel.json`.
 *
 * Flow:
 *   1. Authenticate as the app (JWT) via `probot.auth()` — can list installs.
 *   2. For each installation, get an installation-authenticated octokit.
 *   3. List every repo the installation can see.
 *   4. For each repo, load its `.github/repopilot.yml` and run the sweep.
 *
 * Repo-level failures are isolated — one bad repo never aborts the whole run.
 */
export interface CronSweepResult {
  installations: number;
  repos: number;
  marked: number;
  closed: number;
  ops: number;
  durationMs: number;
}

export async function runStaleSweepForAllInstallations(
  probot: Probot,
  log: Logger
): Promise<CronSweepResult> {
  const startedAt = Date.now();
  const result: CronSweepResult = {
    installations: 0,
    repos: 0,
    marked: 0,
    closed: 0,
    ops: 0,
    durationMs: 0,
  };

  // app-level octokit (JWT auth) — can list installations
  const appOctokit = await probot.auth();

  const installations = await appOctokit.paginate(
    appOctokit.rest.apps.listInstallations,
    { per_page: 100 }
  );

  log.info({ count: installations.length }, "stale cron: starting sweep");

  for (const installation of installations) {
    result.installations++;
    const installLog = log.child({ installation: installation.id });

    let installationOctokit;
    try {
      installationOctokit = await probot.auth(installation.id);
    } catch (err: any) {
      installLog.warn({ err: err.message }, "stale cron: could not auth installation — skipping");
      continue;
    }

    // listReposAccessibleToInstallation returns { total_count, repositories }
    // in the raw HTTP response, but Octokit's paginate flattens this to a
    // plain array of repo objects. Use `any` to avoid friction with the
    // plugin-rest-endpoint-methods type signatures.
    let repos: Array<{ owner: { login: string }; name: string }>;
    try {
      repos = await installationOctokit.paginate(
        installationOctokit.rest.apps.listReposAccessibleToInstallation,
        { per_page: 100 }
      ) as unknown as Array<{ owner: { login: string }; name: string }>;
    } catch (err: any) {
      installLog.warn({ err: err.message }, "stale cron: could not list repos — skipping installation");
      continue;
    }

    for (const repo of repos) {
      result.repos++;
      const owner = repo.owner.login;
      const name = repo.name;
      const repoLog = installLog.child({ repo: `${owner}/${name}` });

      try {
        const config = await loadConfig(installationOctokit, owner, name, repoLog);
        const sweep = await runStaleSweep(installationOctokit, owner, name, config, repoLog);
        result.marked += sweep.marked;
        result.closed += sweep.closed;
        result.ops += sweep.ops;
      } catch (err: any) {
        repoLog.warn({ err: err.message }, "stale cron: sweep failed for repo");
      }
    }
  }

  result.durationMs = Date.now() - startedAt;
  log.info(result, "stale cron: complete");
  return result;
}
