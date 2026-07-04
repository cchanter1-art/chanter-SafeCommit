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
}

export type Verdict = 'BLOCKED' | 'NEEDS_REVIEW' | 'SAFE_TO_REVIEW' | 'SAFE_TO_COMMIT';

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
}
