import type { ProbotOctokit } from "probot";
import type { Logger } from "pino";
import { loadConfig } from "../config.js";

/**
 * Auto-labeler.
 *
 * Tests each configured rule's regex against the appropriate haystack:
 *   - "title" → item title
 *   - "body"  → item body (description)
 *   - "files" → PR file list (issues never match `files` rules; they're skipped)
 *
 * Matched labels are added in a single API call. Already-applied labels are
 * de-duped client-side. Invalid regexes are warned and skipped — one bad rule
 * never breaks the whole feature.
 *
 * The handler takes a normalized input object (not a Probot `Context`) so it
 * can be reused for both PR and issue events with different payload shapes.
 */
export interface AutoLabelInput {
  octokit: ProbotOctokit;
  log: Logger;
  owner: string;
  repo: string;
  number: number;
  title: string;
  body: string;
  existingLabels: string[];
  isPR: boolean;
}

export async function autoLabelHandler(input: AutoLabelInput): Promise<void> {
  const {
    octokit,
    log,
    owner,
    repo,
    number: issue_number,
    title,
    body,
    existingLabels,
    isPR,
  } = input;

  const config = await loadConfig(octokit, owner, repo, log);
  if (!config.auto_label.enabled) {
    log.debug("auto-label disabled by config");
    return;
  }

  const matched = new Set<string>(config.auto_label.defaults);

  // Cache the file list once across all `files` rules to avoid N round-trips.
  let filesCache: string[] | null = null;
  const getFileHaystack = async (): Promise<string> => {
    if (filesCache !== null) return filesCache.join("\n");
    if (!isPR) {
      filesCache = [];
      return "";
    }
    try {
      const res = await octokit.rest.pulls.listFiles({
        owner,
        repo,
        pull_number: issue_number,
        per_page: 100,
      });
      filesCache = res.data.map((f) => f.filename);
    } catch (err: any) {
      log.warn({ err: err.message, pr: issue_number }, "Could not list PR files");
      filesCache = [];
    }
    return filesCache.join("\n");
  };

  for (const rule of config.auto_label.rules) {
    let haystack: string;
    if (rule.match === "title") {
      haystack = title;
    } else if (rule.match === "body") {
      haystack = body;
    } else if (rule.match === "files") {
      if (!isPR) continue; // `files` rules don't apply to issues
      haystack = await getFileHaystack();
    } else {
      continue;
    }

    let re: RegExp;
    try {
      const flags = rule.flags ?? (rule.match === "files" ? "" : "i");
      re = new RegExp(rule.pattern, flags);
    } catch (err: any) {
      log.warn({ rule, err: err.message }, "Invalid regex in auto_label rule — skipping");
      continue;
    }

    if (re.test(haystack)) {
      matched.add(rule.label);
    }
  }

  if (matched.size === 0) {
    log.debug({ item: issue_number }, "auto-label: no rules matched");
    return;
  }

  // Filter out labels already on the item to avoid an unnecessary API call.
  const toAdd = Array.from(matched).filter((l) => !existingLabels.includes(l));
  if (toAdd.length === 0) {
    log.debug({ item: issue_number }, "auto-label: all matched labels already applied");
    return;
  }

  try {
    await octokit.rest.issues.addLabels({ owner, repo, issue_number, labels: toAdd });
    log.info({ item: issue_number, added: toAdd }, "auto-label applied");
  } catch (err: any) {
    log.warn({ err: err.message, labels: toAdd }, "auto-label: failed to add labels");
  }
}
