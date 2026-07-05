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
  status: 'PASS' | 'FAIL' | 'MISSING' | 'ERROR' | 'UNKNOWN' | 'INFO';
  details: string;
  /** Complete command output retained for evidence parsing. `details` may be truncated for display. */
  stdout?: string;
  stderr?: string;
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

export type Verdict =
  | 'BLOCKED_UNSAFE_CHANGE'
  | 'INSUFFICIENT_EVIDENCE'
  | 'VALIDATION_PASSED_REVIEW_REQUIRED'
  | 'NO_CHANGES_TO_REVIEW';

export interface ChangeSummary {
  staged: string[];
  unstaged: string[];
  untracked: string[];
  all: string[];
  protected: string[];
  generated: string[];
}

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

export type EvidenceConfidenceLevel = 'HIGH' | 'MEDIUM' | 'LOW';

export interface EvidenceConfidenceCheck {
  criterion:
    | 'REPORT_EXISTS'
    | 'SCOPE_MATCH'
    | 'VALIDATION_PRESENT'
    | 'VALIDATION_SPECIFIC'
    | 'HUMAN_INSPECTION'
    | 'COMMIT_JUSTIFICATION';
  status: 'PASS' | 'WARN' | 'FAIL' | 'NOT_APPLICABLE';
  message: string;
}

/** P0.3: inspectable explanation of how much confidence the report evidence supports. */
export interface EvidenceConfidence {
  level: EvidenceConfidenceLevel;
  score: number;
  summary: string;
  checks: EvidenceConfidenceCheck[];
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
    commitRecommendation: 'NO';
    commitApproval: 'NOT_GRANTED';
    reportConsistency: 'AGREE' | 'DISAGREE' | 'UNCERTAIN';
    evidenceConfidence: EvidenceConfidence;
    blockers: string[];
    warnings: string[];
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
  commitRecommendation: 'NO';
  commitApproval: 'NOT_GRANTED';
  changes: ChangeSummary;
  /** P0.2: structured validation breakdown */
  validation: ValidationSection;
  /** P0.2: scope tracking */
  scope: ScopeInfo;
  /** P0.2: copy-paste readiness summary */
  commitReadinessSummary: CommitReadinessSummary;
  /** P0.3: structured report-evidence confidence */
  evidenceConfidence: EvidenceConfidence;
  /** P0.3: reasons that prevent commit recommendation */
  blockers: string[];
  /** P0.3: non-blocking evidence gaps requiring review */
  warnings: string[];
}

export interface ReviewOptions {
  repo: string;
  report?: string;
  reportText?: string;
  scope?: string;
  json?: boolean;
  output?: string;
  /** Explicit opt-in for target package scripts. Results are advisory and never grant approval. */
  runValidation?: boolean;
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
  /** P0.3: structured report-evidence confidence */
  evidenceConfidence: EvidenceConfidence;
  /** P0.3: reasons that prevent commit recommendation */
  blockers: string[];
  /** P0.3: non-blocking evidence gaps requiring review */
  warnings: string[];
  commitApproval: 'NOT_GRANTED';
  changes: ChangeSummary;
}
