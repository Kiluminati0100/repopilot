import type { ProbotOctokit } from "probot";
import type { Logger } from "pino";
import { loadConfig, computeSize } from "../config.js";

/**
 * Pull Request size labeler.
 *
 * For every PR event we recompute the size from the live additions/deletions
 * payload, swap out any previously-applied size label, and (optionally)
 * upsert a comment with a +/− breakdown table. The comment is idempotent —
 * on `synchronize` we edit the previous comment instead of stacking new ones.
 *
 * The hidden HTML marker `<!-- repopilot:pr-size -->` is how we find our own
 * comment later. We never touch comments we did not write.
 */
export interface PrSizeInput {
  octokit: ProbotOctokit;
  log: Logger;
  owner: string;
  repo: string;
  number: number;
  additions: number;
  deletions: number;
  existingLabels: string[];
}

export async function prSizeHandler(input: PrSizeInput): Promise<void> {
  const { octokit, log, owner, repo, number: issue_number, additions, deletions, existingLabels } = input;

  const config = await loadConfig(octokit, owner, repo, log);
  if (!config.pr_size.enabled) {
    log.debug("pr-size disabled by config");
    return;
  }

  const total = additions + deletions;
  const size = computeSize(total, config.pr_size.thresholds);
  const newLabel = config.pr_size.labels[size];

  // 1. Remove any previously-applied size labels (we may be updating after a push).
  const allSizeLabels = Object.values(config.pr_size.labels);
  for (const label of allSizeLabels) {
    if (label === newLabel) continue;
    if (existingLabels.includes(label)) {
      try {
        await octokit.rest.issues.removeLabel({ owner, repo, issue_number, name: label });
      } catch (err: any) {
        if (err?.status !== 404) {
          log.warn({ err: err.message, label }, "Could not remove old size label");
        }
      }
    }
  }

  // 2. Apply the new size label if it isn't already there.
  if (!existingLabels.includes(newLabel)) {
    try {
      await octokit.rest.issues.addLabels({ owner, repo, issue_number, labels: [newLabel] });
    } catch (err: any) {
      log.warn({ err: err.message, label: newLabel }, "Could not add size label");
    }
  }

  // 3. Upsert the breakdown comment (when enabled).
  if (config.pr_size.comment) {
    await upsertSizeComment(octokit, log, {
      owner,
      repo,
      issue_number,
      additions,
      deletions,
      total,
      size,
      label: newLabel,
      thresholds: config.pr_size.thresholds,
    });
  }

  log.info(
    { pr: issue_number, size, label: newLabel, additions, deletions },
    "pr-size applied"
  );
}

const MARKER = "<!-- repopilot:pr-size -->";

async function upsertSizeComment(
  octokit: ProbotOctokit,
  log: Logger,
  args: {
    owner: string;
    repo: string;
    issue_number: number;
    additions: number;
    deletions: number;
    total: number;
    size: string;
    label: string;
    thresholds: Record<string, number>;
  }
): Promise<void> {
  const { owner, repo, issue_number, additions, deletions, total, size, label, thresholds } = args;

  const body = [
    MARKER,
    `### RepoPilot — Pull Request Size`,
    ``,
    `| Metric | Count |`,
    `| --- | --- |`,
    `| Additions | \`+${additions}\` |`,
    `| Deletions | \`-${deletions}\` |`,
    `| Total changed | **${total}** |`,
    ``,
    `**Size label:** \`${label}\``,
    ``,
    `<details><summary>Thresholds</summary>`,
    ``,
    `| Label | Upper bound (lines) |`,
    `| --- | --- |`,
    `| XS | ≤ ${thresholds.xs} |`,
    `| S | ≤ ${thresholds.s} |`,
    `| M | ≤ ${thresholds.m} |`,
    `| L | ≤ ${thresholds.l} |`,
    `| XL | > ${thresholds.xl} |`,
    ``,
    `</details>`,
    ``,
    `_Tune these in \`.github/repopilot.yml\` under the \`pr_size\` key._`,
  ].join("\n");

  try {
    const comments = await octokit.rest.issues.listComments({ owner, repo, issue_number });
    const existing = comments.data.find((c) => c.body?.includes(MARKER));
    if (existing) {
      await octokit.rest.issues.updateComment({
        owner,
        repo,
        comment_id: existing.id,
        body,
      });
    } else {
      await octokit.rest.issues.createComment({ owner, repo, issue_number, body });
    }
  } catch (err: any) {
    log.warn({ err: err.message, pr: issue_number }, "Could not upsert size comment");
  }
}
