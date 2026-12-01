import type { ProbotOctokit } from "probot";
import type { Logger } from "pino";
import type { RepoPilotConfig } from "../types.js";

/**
 * Stale issue & PR closer.
 *
 * Probot 14 dropped the deprecated `schedule.repository` event, so the stale
 * sweep is now triggered by a Vercel Cron job that hits `/api/cron/stale`
 * once per day (see `vercel.json` and `api/cron/stale.ts`).
 *
 * Two-pass logic over the oldest-updated open items first (asc sort):
 *   1. Items inactive >= `days_until_stale` and NOT already stale
 *      → apply `stale_label` + post `stale_message`.
 *   2. Items already stale and inactive >= `days_until_close` since being
 *      marked → post `close_message` + close.
 *
 * `operations_per_run` caps API calls per sweep so big repos don't blow the
 * function's time budget. Items with any exempt label are skipped entirely.
 *
 * The caller (`src/cron.ts`) loads the per-repo config and passes it in —
 * that lets us batch the config fetch separately from the sweep itself.
 */
export interface StaleSweepResult {
  marked: number;
  closed: number;
  ops: number;
}

export async function runStaleSweep(
  octokit: ProbotOctokit,
  owner: string,
  repo: string,
  config: RepoPilotConfig,
  log: Logger
): Promise<StaleSweepResult> {
  const result: StaleSweepResult = { marked: 0, closed: 0, ops: 0 };

  if (!config.stale.enabled) {
    log.debug("stale disabled by config");
    return result;
  }

  const now = new Date();
  const {
    days_until_stale,
    days_until_close,
    stale_label,
    exempt_labels,
    operations_per_run,
  } = config.stale;

  // listForRepo returns BOTH issues and PRs (PRs are issues in the REST API).
  const { data: items } = await octokit.rest.issues.listForRepo({
    owner,
    repo,
    state: "open",
    sort: "updated",
    direction: "asc", // oldest first — these are the most likely to be stale
    per_page: Math.min(operations_per_run, 100),
  });

  for (const item of items) {
    if (result.ops >= operations_per_run) break;

    const labels = (item.labels ?? []).map((l) =>
      typeof l === "string" ? l : l?.name ?? ""
    );
    if (labels.some((name) => exempt_labels.includes(name))) continue;

    const isStale = labels.includes(stale_label);
    const daysSinceUpdate = daysBetween(item.updated_at, now);

    if (!isStale && daysSinceUpdate >= days_until_stale) {
      const body = config.stale.stale_message
        .replaceAll("{{days}}", String(days_until_stale))
        .replaceAll("{{close_days}}", String(days_until_close));
      try {
        await octokit.rest.issues.addLabels({
          owner,
          repo,
          issue_number: item.number,
          labels: [stale_label],
        });
        await octokit.rest.issues.createComment({ owner, repo, issue_number: item.number, body });
        result.ops += 2;
        result.marked++;
        log.info({ item: item.number, action: "marked-stale" }, "stale: marked");
      } catch (err: any) {
        log.warn({ err: err.message, item: item.number }, "stale: failed to mark");
      }
    } else if (isStale && daysSinceUpdate >= days_until_close) {
      const body = config.stale.close_message.replaceAll("{{close_days}}", String(days_until_close));
      try {
        await octokit.rest.issues.createComment({ owner, repo, issue_number: item.number, body });
        await octokit.rest.issues.update({
          owner,
          repo,
          issue_number: item.number,
          state: "closed",
        });
        result.ops += 2;
        result.closed++;
        log.info({ item: item.number, action: "closed" }, "stale: closed");
      } catch (err: any) {
        log.warn({ err: err.message, item: item.number }, "stale: failed to close");
      }
    }
  }

  log.info({ repo: `${owner}/${repo}`, ...result }, "stale: run complete");
  return result;
}

function daysBetween(fromIso: string, to: Date): number {
  const from = new Date(fromIso);
  return Math.floor((to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24));
}
