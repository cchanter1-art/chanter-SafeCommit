import { resolve } from 'node:path';
import { validateRepo, runP1ReadOnlyCommands } from './commandRunner.js';
import { loadConfig, configExists, resolveReportDir } from './config.js';
import { scanAll } from './p1RiskScanner.js';
import { computeP1Verdict } from './p1VerdictEngine.js';
import { runValidation } from './p1ValidationRunner.js';
import { writeReports } from './reportWriter.js';
import type { P1ReviewResult, P1Verdict, SafeCommitConfig } from './p1types.js';

/** Breakdown of working-tree changed paths */
interface FileBreakdown {
  trackedModified: string[];
  staged: string[];
  untracked: string[];
  /** Union of all three, deduplicated */
  all: string[];
}

/** Parse git diff --name-status or --cached --name-status output */
function parseNameStatus(output: string): string[] {
  const files: string[] = [];
  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    if (parts.length < 2) continue;
    for (const rawPath of parts.slice(1)) {
      const p = rawPath.trim().replace(/^"|"$/g, '').replace(/^\.\//, '').replace(/\\/g, '/');
      if (p) files.push(p);
    }
  }
  return files;
}

/** Parse git diff --name-only output */
function parseNameOnly(output: string): string[] {
  return output.split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Parse git ls-files --others --exclude-standard (untracked) */
function parseUntracked(output: string): string[] {
  return output.split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

/**
 * Build the complete working-tree changed file list from raw git outputs.
 * Merges tracked diffs (name-only), staged (cached name-status), and untracked (ls-files --others).
 */
function buildFileBreakdown(
  nameOnlyOutput: string,
  cachedNameStatusOutput: string,
  untrackedOutput: string,
): FileBreakdown {
  const trackedModified = parseNameOnly(nameOnlyOutput);
  const staged = parseNameStatus(cachedNameStatusOutput);
  const untracked = parseUntracked(untrackedOutput);

  // Deduplicate union
  const allSet = new Set<string>();
  for (const f of trackedModified) allSet.add(f);
  for (const f of staged) allSet.add(f);
  for (const f of untracked) allSet.add(f);

  return {
    trackedModified,
    staged,
    untracked,
    all: [...allSet].sort(),
  };
}

/** Extract branch name from git branch --show-current output */
function extractBranch(branchOutput: string): string {
  return branchOutput.trim() || 'unknown';
}

/** Extract short HEAD hash */
function extractHead(headOutput: string): string {
  const trimmed = headOutput.trim();
  return trimmed.length > 8 ? trimmed.slice(0, 8) : trimmed || 'unknown';
}

export interface P1ReviewOptions {
  repo: string;
  config?: SafeCommitConfig;
  /** If true, reports are written to disk. Default: true */
  writeToDisk?: boolean;
}

/**
 * P1.0 One-Command Local Review Bundle.
 */
export async function reviewLocal(options: P1ReviewOptions): Promise<P1ReviewResult> {
  const repoPath = resolve(options.repo);
  const writeToDisk = options.writeToDisk !== false;

  const config = options.config ?? loadConfig(repoPath);
  const validationConfigured = configExists(repoPath) && (config.validationCommands?.length ?? 0) > 0;

  const repoCheck = await validateRepo(repoPath);
  if (!repoCheck.valid) {
    const result = buildErrorResult(repoPath, repoCheck.error ?? 'Not a git repository', config);
    if (writeToDisk) {
      const reportDir = resolveReportDir(config, repoPath);
      writeReports(result, reportDir);
    }
    return result;
  }

  // Run all read-only git commands in parallel
  const gitOutput = await runP1ReadOnlyCommands(repoPath);

  const branch = extractBranch(gitOutput.branch.stdout);
  const headCommit = extractHead(gitOutput.head.stdout);
  const gitStatusShort = gitOutput.statusShort.stdout.trim();
  const gitDiffStat = gitOutput.stat.stdout.trim();
  const gitDiffNameOnly = gitOutput.nameOnly.stdout.trim();
  const diffCheckPassed = gitOutput.diffCheck.exitCode === 0 && gitOutput.cachedCheck.exitCode === 0;
  const diffCheckOutput = (gitOutput.diffCheck.stdout + gitOutput.diffCheck.stderr + gitOutput.cachedCheck.stdout + gitOutput.cachedCheck.stderr).trim();
  const fullDiffOutput = (gitOutput.fullDiff.stdout || '') + (gitOutput.fullDiffCached.stdout || '');

  // Build file breakdown from all three sources
  const fileBreakdown = buildFileBreakdown(
    gitDiffNameOnly,
    gitOutput.cachedNameStatus.stdout,
    gitOutput.untracked.stdout,
  );

  const changedFiles = fileBreakdown.all;
  const changedFileCount = changedFiles.length;

  // Scan for risks across ALL changed files (including untracked)
  const { risks, blockedPaths } = scanAll(
    changedFiles,
    config.ignoredPaths ?? [],
    gitDiffStat,
    gitDiffNameOnly,
    diffCheckOutput,
    gitStatusShort,
    fullDiffOutput
  );

  // Run validation if configured
  let validationConfiguredActual = validationConfigured;
  let validationResults: Awaited<ReturnType<typeof runValidation>>['results'] = [];
  let validationPassed = true;

  if (validationConfigured) {
    const validationOut = await runValidation(config.validationCommands!, repoPath);
    validationResults = validationOut.results;
    validationPassed = validationOut.allPassed;
    if (validationResults.length > 0 && validationResults.every((r) => r.status === 'MISSING')) {
      validationConfiguredActual = false;
    }
  }

  // Compute verdict (uses changedFileCount which now includes untracked)
  const verdictOutput = computeP1Verdict({
    isGitRepo: true,
    diffCheckPassed,
    changedFileCount,
    risks,
    blockedPaths,
    validationConfigured: validationConfiguredActual,
    validationPassed,
    validationResults,
    config,
  });

  const result: P1ReviewResult = {
    repoPath,
    timestamp: new Date().toISOString(),
    verdict: verdictOutput.verdict,
    verdictReason: verdictOutput.reason,
    isGitRepo: true,
    branch,
    headCommit,
    gitStatusShort,
    gitDiffStat,
    gitDiffNameOnly,
    diffCheckPassed,
    diffCheckOutput,
    changedFileCount,
    changedFiles,
    // NEW: breakdown fields
    trackedModifiedFiles: fileBreakdown.trackedModified,
    stagedFiles: fileBreakdown.staged,
    untrackedFiles: fileBreakdown.untracked,
    risks,
    blockedPaths,
    validationResults,
    validationConfigured: validationConfiguredActual,
    validationPassed,
    configUsed: config,
    recommendedNextAction: verdictOutput.recommendedNextAction,
    warnings: verdictOutput.warnings,
    blockers: verdictOutput.blockers,
  };

  if (writeToDisk) {
    const reportDir = resolveReportDir(config, repoPath);
    writeReports(result, reportDir);
  }

  return result;
}

function buildErrorResult(repoPath: string, error: string, config: SafeCommitConfig): P1ReviewResult {
  return {
    repoPath,
    timestamp: new Date().toISOString(),
    verdict: 'RED' as P1Verdict,
    verdictReason: error,
    isGitRepo: false,
    branch: 'N/A',
    headCommit: 'N/A',
    gitStatusShort: '',
    gitDiffStat: '',
    gitDiffNameOnly: '',
    diffCheckPassed: false,
    diffCheckOutput: '',
    changedFileCount: 0,
    changedFiles: [],
    trackedModifiedFiles: [],
    stagedFiles: [],
    untrackedFiles: [],
    risks: [{
      severity: 'severe',
      category: 'NOT_A_GIT_REPO',
      message: error,
      evidence: repoPath,
    }],
    blockedPaths: [],
    validationResults: [],
    validationConfigured: false,
    validationPassed: false,
    configUsed: config,
    recommendedNextAction: 'The target path is not a valid git repository. Verify the path and try again.',
    warnings: [],
    blockers: [error],
  };
}
