import yaml from "js-yaml";
import type { ProbotOctokit } from "probot";
import type { Logger } from "pino";
import type { RepoPilotConfig, Size } from "./types.js";

/**
 * Path inside the installer's repo where per-repo overrides live.
 * Users drop this file to override any subset of the default config.
 */
const CONFIG_PATH = ".github/repopilot.yml";

/**
 * Built-in default config. Every field has a value so feature handlers can
 * read `config.pr_size.enabled` etc. without null-checks.
 *
 * Sensible defaults were chosen to be useful out-of-the-box: a 60-day stale
 * window with a 7-day grace period, size buckets calibrated for typical web
 * repos, and a starter set of auto-label rules covering bug/enhancement/docs/
 * frontend/backend/test/dependencies.
 */
export const DEFAULT_CONFIG: RepoPilotConfig = {
  pr_size: {
    enabled: true,
    labels: { xs: "size/XS", s: "size/S", m: "size/M", l: "size/L", xl: "size/XL" },
    thresholds: { xs: 10, s: 30, m: 100, l: 500, xl: 1000 },
    comment: true,
  },
  auto_label: {
    enabled: true,
    rules: [
      { label: "bug", match: "title", pattern: "\\b(fix|bug|broken|error|crash|fail|regression)\\b", flags: "i" },
      { label: "enhancement", match: "title", pattern: "\\b(feature|enhance|improve|add|support)\\b", flags: "i" },
      { label: "docs", match: "files", pattern: "(^|/)(docs?|readme)|\\.md$|\\.mdx$" },
      { label: "frontend", match: "files", pattern: "\\.(jsx?|tsx?|css|scss|sass|less|vue|svelte)$" },
      { label: "backend", match: "files", pattern: "\\.(go|rs|py|rb|java|kt|php|ex)$|(^|/)(api|server|backend|src)/" },
      { label: "test", match: "files", pattern: "(__tests__|\\.test\\.|\\.spec\\.|tests?/|e2e/)" },
      {
        label: "dependencies",
        match: "files",
        pattern:
          "(^|/)(package\\.json|package-lock\\.json|yarn\\.lock|pnpm-lock\\.yaml|go\\.mod|go\\.sum|Cargo\\.toml|Cargo\\.lock|requirements\\.txt|pyproject\\.toml|poetry\\.lock|Gemfile|Gemfile\\.lock|composer\\.json|composer\\.lock)$",
      },
      { label: "ci", match: "files", pattern: "(^|/)(\\.github/workflows|\\.gitlab-ci|\\.circleci|Jenkinsfile)" },
    ],
    defaults: [],
  },
  stale: {
    enabled: true,
    days_until_stale: 60,
    days_until_close: 7,
    stale_label: "stale",
    exempt_labels: ["pinned", "security", "good first issue", "help wanted"],
    stale_message:
      "This item has been inactive for {{days}} days and is being marked as stale. " +
      "It will be closed in {{close_days}} days unless there is new activity. " +
      "Add a comment or remove the `stale` label to keep it open.",
    close_message:
      "This item was closed automatically after {{close_days}} days of inactivity since being marked stale. " +
      "Feel free to reopen if it is still relevant.",
    operations_per_run: 30,
  },
};

/**
 * Loads the per-repo config from `.github/repopilot.yml`. Falls back to
 * {@link DEFAULT_CONFIG} when the file is missing or unreadable — RepoPilot
 * must never crash a webhook delivery because of a malformed YAML.
 *
 * Accepts an explicit octokit + owner + repo rather than a Probot `Context`
 * so the same loader works from both webhook handlers and the cron sweep.
 */
export async function loadConfig(
  octokit: ProbotOctokit,
  owner: string,
  repo: string,
  log: Logger
): Promise<RepoPilotConfig> {
  try {
    const res = await octokit.rest.repos.getContent({ owner, repo, path: CONFIG_PATH });
    if ("content" in res.data && !Array.isArray(res.data) && res.data.type === "file") {
      const encoding = (res.data.encoding ?? "base64") as BufferEncoding;
      const text = Buffer.from(res.data.content, encoding).toString("utf8");
      const parsed = yaml.load(text) as Partial<RepoPilotConfig> | null;
      if (parsed && typeof parsed === "object") {
        return mergeConfig(DEFAULT_CONFIG, parsed);
      }
    }
  } catch (err: any) {
    log.debug(
      { owner, repo, path: CONFIG_PATH, code: err?.status ?? "unknown" },
      "No repopilot.yml found — using defaults"
    );
  }
  return DEFAULT_CONFIG;
}

/**
 * Shallow-merges each top-level feature block; arrays (rules, defaults,
 * exempt_labels) are replaced rather than concatenated, which matches the
 * principle of least surprise for users overriding them.
 */
function mergeConfig(base: RepoPilotConfig, override: Partial<RepoPilotConfig>): RepoPilotConfig {
  return {
    pr_size: {
      ...base.pr_size,
      ...override.pr_size,
      labels: { ...base.pr_size.labels, ...override.pr_size?.labels },
      thresholds: { ...base.pr_size.thresholds, ...override.pr_size?.thresholds },
    },
    auto_label: {
      ...base.auto_label,
      ...override.auto_label,
      rules: override.auto_label?.rules ?? base.auto_label.rules,
      defaults: override.auto_label?.defaults ?? base.auto_label.defaults,
    },
    stale: {
      ...base.stale,
      ...override.stale,
      exempt_labels: override.stale?.exempt_labels ?? base.stale.exempt_labels,
    },
  };
}

/** Picks the size bucket for a given total lines-changed count. */
export function computeSize(total: number, thresholds: Record<Size, number>): Size {
  if (total <= thresholds.xs) return "xs";
  if (total <= thresholds.s) return "s";
  if (total <= thresholds.m) return "m";
  if (total <= thresholds.l) return "l";
  return "xl";
}
