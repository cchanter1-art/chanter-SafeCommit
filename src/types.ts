export interface CommandResult {
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
  error?: string;
}

export interface CheckResult {
  command: string;
  success: boolean;
  status: 'PASS' | 'FAIL' | 'MISSING' | 'ERROR' | 'UNKNOWN';
  details: string;
}

export interface ReportClaim {
  type: 'test' | 'build' | 'typecheck' | 'general' | 'scope' | 'other';
  text: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface RiskFinding {
  severity: 'severe' | 'moderate' | 'info';
  category: string;
  message: string;
  evidence: string;
  explanation?: string;
}

export type Verdict = 'BLOCKED' | 'NEEDS_REVIEW' | 'SAFE_TO_REVIEW' | 'SAFE_TO_COMMIT';

/** Structured validation breakdown for terminal + JSON output */
export interface ValidationSection {
  detected: string[];      // Validation checks that were found and ran
  missing: string[];       // Validation checks that were expected but not found
  passed: string[];        // Checks that passed
  failed: string[];        // Checks that failed
}

/** Scope tracking for review context */
export interface ScopeInfo {
  expected?: string;
  reported?: string;
  match: boolean;
  message: string;
}

/** Copy-paste ready commit readiness summary text block */
export interface CommitReadinessSummary {
  /** Pre-formatted text block ready for copy-paste */
  text: string;
  /** Individual fields for programmatic access */
  fields: {
    verdict: Verdict;
    repoPath: string;
    scope: string;
    checksRun: string[];
    checksPassed: number;
    checksFailed: number;
    changedFileCount: number;
    keyChangedFiles: string[];
    risksFound: number;
    riskSeverity: string;
    missingEvidence: string[];
    humanInspectionRequired: boolean;
    commitRecommendation: 'YES' | 'NO';
    reportConsistency: 'AGREE' | 'DISAGREE' | 'UNCERTAIN';
  };
}

export interface CommitPacket {
  repoPath: string;
  timestamp: string;
  verdict: Verdict;
  changedFiles: string[];
  checks: CheckResult[];
  risks: RiskFinding[];
  missingEvidence: string[];
  suggestedCommitMessage?: string;
  reportConsistency: 'AGREE' | 'DISAGREE' | 'UNCERTAIN';
  humanInspectionRequired: boolean;
  commitRecommendation: 'YES' | 'NO';
  /** P0.2: structured validation breakdown */
  validation: ValidationSection;
  /** P0.2: scope tracking */
  scope: ScopeInfo;
  /** P0.2: copy-paste readiness summary */
  commitReadinessSummary: CommitReadinessSummary;
}

export interface ReviewOptions {
  repo: string;
  report?: string;
  reportText?: string;
  scope?: string;
  json?: boolean;
  output?: string;
}

export interface ReviewResult {
  projectPath: string;
  timestamp: string;
  verdict: Verdict;
  checks: CheckResult[];
  reportConsistency: 'AGREE' | 'DISAGREE' | 'UNCERTAIN';
  changedFiles: string[];
  risks: RiskFinding[];
  missingEvidence: string[];
  recommendedNextAction: string;
  suggestedCommitMessage?: string;
  commitPacket: CommitPacket;
  /** P0.2: structured validation breakdown */
  validation: ValidationSection;
  /** P0.2: scope tracking */
  scope: ScopeInfo;
  /** P0.2: copy-paste readiness summary */
  commitReadinessSummary: CommitReadinessSummary;
}
