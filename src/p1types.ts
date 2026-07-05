// ============================================================
// P1.0: One-Command Local Review Bundle
// ============================================================

/** P1.0 advisory verdict — human-readable, no false trust */
export type P1Verdict = 'GREEN' | 'YELLOW' | 'RED';

/** safecommit.config.json schema */
export interface SafeCommitConfig {
  /** Advisory validation commands (npm scripts) to run against target repo */
  validationCommands?: string[];
  /** Paths to exclude from risk scanning */
  ignoredPaths?: string[];
  /** Directory to write reports into (relative to repo root or absolute) */
  reportDir?: string;
}

/** Default config used when safecommit.config.json is missing */
export const DEFAULT_CONFIG: SafeCommitConfig = {
  validationCommands: [],
  ignoredPaths: ['dist/', 'node_modules/', '.cache/', 'build/', 'coverage/', '.next/', 'out/'],
  reportDir: '.safecommit',
};

/** Complete P1.0 review result */
export interface P1ReviewResult {
  /** Target repo path (absolute) */
  repoPath: string;
  /** ISO timestamp */
  timestamp: string;
  /** Advisory verdict */
  verdict: P1Verdict;
  /** Explanation of the verdict */
  verdictReason: string;
  /** Git repository check result */
  isGitRepo: boolean;
  /** Current branch name */
  branch: string;
  /** HEAD commit hash (short) */
  headCommit: string;
  /** Raw git status --short output */
  gitStatusShort: string;
  /** Raw git diff --stat output */
  gitDiffStat: string;
  /** Raw git diff --name-only output */
  gitDiffNameOnly: string;
  /** git diff --check result (true = clean) */
  diffCheckPassed: boolean;
  /** git diff --check raw output */
  diffCheckOutput: string;
  /** Number of changed files */
  changedFileCount: number;
  /** Complete changed file list */
  changedFiles: string[];
  /** Tracked modified files (unstaged, from git diff --name-only) */
  trackedModifiedFiles: string[];
  /** Staged files (from git diff --cached --name-status) */
  stagedFiles: string[];
  /** Untracked files (from git ls-files --others --exclude-standard) */
  untrackedFiles: string[];
  /** Risk findings */
  risks: P1RiskFinding[];
  /** Blocked paths found in changed files */
  blockedPaths: P1BlockedPath[];
  /** Validation command results */
  validationResults: P1ValidationResult[];
  /** Whether validation is configured */
  validationConfigured: boolean;
  /** Whether validation passed (all green) */
  validationPassed: boolean;
  /** Config that was used */
  configUsed: SafeCommitConfig;
  /** Recommended next action */
  recommendedNextAction: string;
  /** List of warnings (non-blocking) */
  warnings: string[];
  /** List of blockers */
  blockers: string[];
}

/** Risk finding for P1.0 file-path-based scanning */
export interface P1RiskFinding {
  severity: 'severe' | 'moderate' | 'info';
  category: string;
  message: string;
  /** The file or evidence that triggered the finding */
  file?: string;
  evidence: string;
}

/** Blocked path detection result */
export interface P1BlockedPath {
  path: string;
  reason: string;
  severity: 'severe' | 'moderate';
}

/** Validation command execution result */
export interface P1ValidationResult {
  command: string;
  passed: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  error?: string;
  status: 'PASS' | 'FAIL' | 'MISSING' | 'ERROR';
}
