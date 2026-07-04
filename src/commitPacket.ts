import type { CommitPacket, ReviewResult, Verdict, CheckResult, RiskFinding } from './types.js';

export function buildCommitPacket(
  repoPath: string,
  verdict: Verdict,
  checks: CheckResult[],
  risks: RiskFinding[],
  missingEvidence: string[],
  reportConsistency: 'AGREE' | 'DISAGREE' | 'UNCERTAIN',
  changedFiles: string[]
): CommitPacket {
  const timestamp = new Date().toISOString();
  const suggestedCommitMessage = generateCommitMessage(verdict, checks, changedFiles);

  return {
    repoPath,
    timestamp,
    verdict,
    changedFiles,
    checks,
    risks,
    missingEvidence,
    suggestedCommitMessage,
    reportConsistency,
    humanInspectionRequired: true,
    commitRecommendation: verdict === 'SAFE_TO_COMMIT' ? 'YES' : 'NO',
  };
}

function generateCommitMessage(verdict: Verdict, _checks: CheckResult[], changedFiles: string[]): string | undefined {
  if (verdict === 'BLOCKED') return undefined;

  const fileCount = changedFiles.length;
  if (fileCount === 0) return undefined;

  const prefix = verdict === 'SAFE_TO_COMMIT' ? 'feat:' : 'wip:';
  const scope = inferScope(changedFiles);
  const summary = changedFiles.length === 1
    ? `update ${changedFiles[0].replace(/\//g, '-')}`
    : `update ${fileCount} files`;

  return `${prefix}${scope ? `(${scope})` : ''} ${summary}`;
}

function inferScope(files: string[]): string | undefined {
  const dirs = files
    .map((f) => f.split('/')[0])
    .filter((d) => d && !d.startsWith('.'));

  if (dirs.length === 0) return undefined;

  // Find most common directory
  const counts = new Map<string, number>();
  for (const d of dirs) {
    counts.set(d, (counts.get(d) || 0) + 1);
  }
  const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  return sorted[0]?.[0];
}

export function buildReviewResult(
  repoPath: string,
  verdict: Verdict,
  checks: CheckResult[],
  reportConsistency: 'AGREE' | 'DISAGREE' | 'UNCERTAIN',
  changedFiles: string[],
  risks: RiskFinding[],
  missingEvidence: string[],
  commitPacket: CommitPacket
): ReviewResult {
  const timestamp = new Date().toISOString();

  const recommendedNextAction = (() => {
    switch (verdict) {
      case 'BLOCKED':
        return 'Fix failing checks and severe risks before proceeding. Review terminal output for details.';
      case 'NEEDS_REVIEW':
        return 'Review missing evidence and scope mismatch. Run checks manually and clarify the report.';
      case 'SAFE_TO_REVIEW':
        return 'All checks pass, but human visual inspection is still required before committing.';
      case 'SAFE_TO_COMMIT':
        return 'All checks pass and report is consistent. Human should still inspect before committing.';
    }
  })();

  return {
    projectPath: repoPath,
    timestamp,
    verdict,
    checks,
    reportConsistency,
    changedFiles,
    risks,
    missingEvidence,
    recommendedNextAction,
    suggestedCommitMessage: commitPacket.suggestedCommitMessage,
    commitPacket,
  };
}
