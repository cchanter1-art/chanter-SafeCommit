import type { P1ReviewResult, P1Verdict } from './p1types.js';

/**
 * P1.1 Advisory Review Contract.
 *
 * A stable, machine-readable summary designed for consumption by
 * CHANTER Operator, Loop Governor, or any downstream automation.
 *
 * This contract NEVER grants commit approval. It is ADVISORY_ONLY.
 * SafeCommit is a review assistant, not a gatekeeper.
 */
export interface AdvisoryContract {
  /** Fixed schema version for downstream parsing stability */
  schema: 'safecommit-advisory/v1';

  /** Always ADVISORY_ONLY — this is never a gate */
  mode: 'ADVISORY_ONLY';

  /** Whether this tool can autonomously approve commits (always false) */
  isCommitGate: false;

  /** Target repository absolute path */
  repoPath: string;

  /** ISO-8601 review timestamp */
  timestamp: string;

  /** Current branch name */
  branch: string;

  /** Short HEAD commit hash */
  headCommit: string;

  /** Advisory verdict */
  verdict: P1Verdict;

  /** Human-readable reason for the verdict */
  verdictReason: string;

  /** Risk severity summary */
  riskLevel: 'NONE' | 'LOW' | 'MODERATE' | 'HIGH';

  /** Total working-tree changed file count */
  changedFileCount: number;

  /** Number of tracked modified (unstaged) files */
  trackedModifiedCount: number;

  /** Number of staged files */
  stagedCount: number;

  /** Number of untracked files */
  untrackedCount: number;

  /** Diff whitespace check result */
  diffCheckPassed: boolean;

  /** Whether repo-level validation is configured */
  validationConfigured: boolean;

  /** Whether all configured validation commands passed */
  validationPassed: boolean;

  /** Summary of validation results (command → status) */
  validationSummary: Array<{ command: string; status: string }>;

  /** Number of severe risks found */
  severeRiskCount: number;

  /** Number of moderate risks found */
  moderateRiskCount: number;

  /** Number of blocked paths detected */
  blockedPathCount: number;

  /** Number of blockers */
  blockerCount: number;

  /** Number of warnings */
  warningCount: number;

  /** Commit approval: always NOT_GRANTED */
  commitApproval: 'NOT_GRANTED';

  /** Commit recommendation: always REVIEW_RECOMMENDED */
  commitRecommendation: 'REVIEW_RECOMMENDED';

  /** Human-readable recommended next action */
  recommendedNextAction: string;

  /** Top-level blockers (first 5) */
  topBlockers: string[];

  /** Top-level warnings (first 5) */
  topWarnings: string[];
}

/**
 * Build a stable AdvisoryContract from a full P1ReviewResult.
 * The contract is a slimmed-down, machine-readable summary with
 * explicit ADVISORY_ONLY markers and fixed schema version.
 */
export function buildAdvisoryContract(result: P1ReviewResult): AdvisoryContract {
  const severeRisks = result.risks.filter((r) => r.severity === 'severe').length;
  const moderateRisks = result.risks.filter((r) => r.severity === 'moderate').length;

  let riskLevel: AdvisoryContract['riskLevel'];
  if (result.verdict === 'RED') {
    riskLevel = 'HIGH';
  } else if (result.verdict === 'YELLOW') {
    riskLevel = 'MODERATE';
  } else if (result.changedFileCount > 0 || !result.validationConfigured) {
    riskLevel = 'LOW';
  } else {
    riskLevel = 'NONE';
  }

  return {
    schema: 'safecommit-advisory/v1',
    mode: 'ADVISORY_ONLY',
    isCommitGate: false,
    repoPath: result.repoPath,
    timestamp: result.timestamp,
    branch: result.branch,
    headCommit: result.headCommit,
    verdict: result.verdict,
    verdictReason: result.verdictReason,
    riskLevel,
    changedFileCount: result.changedFileCount,
    trackedModifiedCount: result.trackedModifiedFiles.length,
    stagedCount: result.stagedFiles.length,
    untrackedCount: result.untrackedFiles.length,
    diffCheckPassed: result.diffCheckPassed,
    validationConfigured: result.validationConfigured,
    validationPassed: result.validationPassed,
    validationSummary: result.validationResults.map((v) => ({
      command: v.command,
      status: v.status,
    })),
    severeRiskCount: severeRisks,
    moderateRiskCount: moderateRisks,
    blockedPathCount: result.blockedPaths.length,
    blockerCount: result.blockers.length,
    warningCount: result.warnings.length,
    commitApproval: 'NOT_GRANTED',
    commitRecommendation: 'REVIEW_RECOMMENDED',
    recommendedNextAction: result.recommendedNextAction,
    topBlockers: result.blockers.slice(0, 5),
    topWarnings: result.warnings.slice(0, 5),
  };
}
