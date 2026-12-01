import { Probot } from "probot";
import { prSizeHandler } from "./features/pr-size.js";
import { autoLabelHandler } from "./features/auto-label.js";

/**
 * RepoPilot — Probot application entry point.
 *
 * Wired events:
 *   - pull_request.opened | reopened | synchronize | ready_for_review
 *       → pr-size + auto-label
 *   - issues.opened | reopened | edited
 *       → auto-label
 *   - installation.created → log a friendly line
 *
 * The stale sweep is NOT wired here — Probot 14 dropped `schedule.repository`
 * events, so the sweep is driven by a Vercel Cron job that hits
 * `/api/cron/stale` daily. See `api/cron/stale.ts` and `src/cron.ts`.
 *
 * Each feature reads its own per-repo config via `loadConfig()`, so handlers
 * stay independent and can be toggled on or off per repository without code
 * changes.
 */
export default (app: Probot) => {
  app.on(
    [
      "pull_request.opened",
      "pull_request.reopened",
      "pull_request.synchronize",
      "pull_request.ready_for_review",
    ],
    async (ctx) => {
      const owner = ctx.payload.repository.owner.login;
      const repo = ctx.payload.repository.name;
      const pr = ctx.payload.pull_request;
      const existingLabels = pr.labels.map((l) => l.name);

      await prSizeHandler({
        octokit: ctx.octokit,
        log: app.log.child({ feature: "pr-size" }),
        owner,
        repo,
        number: pr.number,
        additions: pr.additions ?? 0,
        deletions: pr.deletions ?? 0,
        existingLabels,
      });

      await autoLabelHandler({
        octokit: ctx.octokit,
        log: app.log.child({ feature: "auto-label" }),
        owner,
        repo,
        number: pr.number,
        title: pr.title || "",
        body: pr.body || "",
        existingLabels,
        isPR: true,
      });
    }
  );

  app.on(["issues.opened", "issues.reopened", "issues.edited"], async (ctx) => {
    const issue = ctx.payload.issue;
    await autoLabelHandler({
      octokit: ctx.octokit,
      log: app.log.child({ feature: "auto-label" }),
      owner: ctx.payload.repository.owner.login,
      repo: ctx.payload.repository.name,
      number: issue.number,
      title: issue.title || "",
      body: issue.body || "",
      existingLabels: (issue.labels ?? [])
        .map((l) => (typeof l === "string" ? l : l?.name ?? ""))
        .filter(Boolean),
      isPR: false,
    });
  });

  app.on("installation.created", async (ctx) => {
    app.log.info(
      { sender: ctx.payload.sender.login, installation: ctx.payload.installation.id },
      "RepoPilot installed"
    );
  });

  app.log.info(
    "RepoPilot app loaded — features: pr-size, auto-label (stale runs via /api/cron/stale)"
  );
};
