/**
 * RepoPilot — feature flag type definitions.
 *
 * Every feature is optional at the repo level. When a user does not ship a
 * `.github/repopilot.yml`, the loader falls back to {@link DEFAULT_CONFIG}
 * in `config.ts`.
 */

export type Size = "xs" | "s" | "m" | "l" | "xl";

export interface PrSizeConfig {
  enabled: boolean;
  /** GitHub label names applied for each size bucket. */
  labels: Record<Size, string>;
  /** Upper bound (inclusive) of total lines changed for each bucket. */
  thresholds: Record<Size, number>;
  /** When true, posts an updatable comment with a +/− breakdown table. */
  comment: boolean;
}

export interface AutoLabelRule {
  /** GitHub label name to apply when this rule matches. */
  label: string;
  /** Where to test the regex: PR/issue title, body, or the PR's file list. */
  match: "title" | "body" | "files";
  /** JavaScript regex pattern string. */
  pattern: string;
  /** Optional regex flags. Defaults to "i" if omitted for title/body. */
  flags?: string;
}

export interface AutoLabelConfig {
  enabled: boolean;
  /** User-defined rules. Merged on top of the built-in defaults. */
  rules: AutoLabelRule[];
  /** Labels always applied when an item is auto-labeled (e.g. ["triage"]). */
  defaults: string[];
}

export interface StaleConfig {
  enabled: boolean;
  /** Days of inactivity before marking an item stale. */
  days_until_stale: number;
  /** Days after being marked stale before the item is auto-closed. */
  days_until_close: number;
  /** Label applied to mark an item as stale. */
  stale_label: string;
  /** Labels that exempt an item from being marked stale. */
  exempt_labels: string[];
  /** Comment posted when marking stale. Supports {{days}} and {{close_days}}. */
  stale_message: string;
  /** Comment posted when closing. Supports {{close_days}}. */
  close_message: string;
  /** Maximum number of API operations per scheduled run. */
  operations_per_run: number;
}

export interface RepoPilotConfig {
  pr_size: PrSizeConfig;
  auto_label: AutoLabelConfig;
  stale: StaleConfig;
}
