import type {
  Verdict,
  CheckResult,
  RiskFinding,
  ValidationSection,
  ScopeInfo,
  EvidenceConfidence,
  EvidenceConfidenceCheck,
} from './types.js';
import type { ParsedReport } from './reportParser.js';
import { extractChangedFiles } from './changedFiles.js';

interface VerdictResult {
  verdict: Verdict;
  missingEvidence: string[];
  reportConsistency: 'AGREE' | 'DISAGREE' | 'UNCERTAIN';
  validation: ValidationSection;
  scope: ScopeInfo;
  evidenceConfidence: EvidenceConfidence;
  blockers: string[];
  warnings: string[];
}

export function computeVerdict(
  checks: CheckResult[],
  report: ParsedReport,
  risks: RiskFinding[],
  expectedScope?: string
): VerdictResult {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const needsReviewReasons: string[] = [];
  const validation = buildValidation(checks);
  const scope = buildScopeInfo(expectedScope, report);
  const changedFiles = extractChangedFiles(checks);

  const addBlocker = (message: string): void => {
    if (!blockers.includes(message)) blockers.push(message);
  };
  const addWarning = (message: string, requiresReview = true): void => {
    if (!warnings.includes(message)) warnings.push(message);
    if (requiresReview && !needsReviewReasons.includes(message)) needsReviewReasons.push(message);
  };

  const reportExists = Boolean(
    report.rawText.trim() ||
      report.claims.length > 0 ||
      report.mentionsTestsPassed ||
      report.mentionsBuildPassed ||
      report.mentionsTypecheckPassed
  );
  const validationClaimCount = [
    report.mentionsTestsPassed,
    report.mentionsBuildPassed,
    report.mentionsTypecheckPassed,
  ].filter(Boolean).length;
  const validationPresent = report.hasValidationEvidence ?? validationClaimCount > 0;
  const validationSpecific =
    report.hasSpecificValidationEvidence ?? validationClaimCount >= 2;
  const validationComplete =
    report.hasCompleteValidationEvidence ?? validationClaimCount >= 3;
  const commitClaim = report.commitRecommendationClaim ?? 'NONE';

  if (!reportExists) {
    addBlocker('Implementation report is missing or empty.');
  }

  for (const check of checks) {
    if (check.status === 'FAIL') {
      addBlocker(`Validation command failed: ${check.command}.`);
    } else if (check.status === 'ERROR') {
      addBlocker(`Validation command could not be executed: ${check.command}.`);
    } else if (check.status === 'MISSING') {
      addWarning(`Missing npm script: ${check.command}; validation is incomplete.`);
    } else if (check.status === 'UNKNOWN') {
      addWarning(`Command result is unknown: ${check.command}; outcome is unverifiable.`);
    }
  }

  const claimChecks: Array<[boolean, string]> = [
    [report.mentionsTestsPassed, 'npm test'],
    [report.mentionsBuildPassed, 'npm run build'],
    [report.mentionsTypecheckPassed, 'npm run typecheck'],
  ];
  let reportConsistency: VerdictResult['reportConsistency'] = 'AGREE';

  for (const [isClaimedPassed, command] of claimChecks) {
    if (!isClaimedPassed) continue;
    const check = checks.find((candidate) => candidate.command === command);
    if (!check || check.status === 'MISSING' || check.status === 'UNKNOWN') {
      reportConsistency = 'UNCERTAIN';
      addWarning(`Report claims ${command} passed, but no inspectable result is available.`);
    } else if (check.status !== 'PASS') {
      reportConsistency = 'DISAGREE';
      addBlocker(`Report claims ${command} passed, but the terminal result is ${check.status}.`);
    }
  }

  for (const risk of risks.filter((finding) => finding.severity === 'severe')) {
    addBlocker(`[${risk.category}] ${risk.message}; evidence: "${risk.evidence}".`);
  }

  if (report.isVague && reportExists) {
    addWarning('Report wording is ambiguous or lacks specific implementation claims.');
  }

  if (changedFiles.length === 0) {
    addWarning('No changed files were detected; the implementation scope cannot be inspected.');
  }

  if (expectedScope && !report.scopeDescription) {
    addWarning(`Requested scope "${expectedScope}" is not stated in the report.`);
  } else if (expectedScope && report.scopeDescription && !scope.match) {
    addWarning(
      `Report scope does not match the request: expected "${expectedScope}", reported "${report.scopeDescription}".`
    );
  } else if (!expectedScope) {
    addWarning('No requested scope was provided; human scope inspection is required.', false);
  }

  const expectedScopeFiles = extractFilePaths(expectedScope ?? '');
  const explicitlyReportedFiles = report.hasExplicitFileScope ? report.reportedFiles ?? [] : [];
  const allowedFiles = expectedScopeFiles.length > 0 ? expectedScopeFiles : explicitlyReportedFiles;
  const outOfScopeFiles = allowedFiles.length > 0
    ? changedFiles.filter((file) => !allowedFiles.some((allowed) => pathsMatch(file, allowed)))
    : [];

  if (outOfScopeFiles.length > 0) {
    addBlocker(`Out-of-scope changed files detected: ${outOfScopeFiles.join(', ')}.`);
    reportConsistency = 'DISAGREE';
  }

  if (!validationPresent) {
    const message = 'Report does not include validation evidence.';
    if (commitClaim === 'YES') addBlocker(`${message} The commit-readiness claim is not justified.`);
    else addWarning(message);
  } else if (!validationSpecific) {
    const message = 'Validation evidence is too general to inspect; include exact commands and outcomes.';
    if (commitClaim === 'YES') addBlocker(`${message} The commit-readiness claim is not justified.`);
    else addWarning(message);
  } else if (!validationComplete) {
    addWarning('Report validation evidence is partial; include typecheck, test, and build outcomes.');
  }

  if (report.mentionsHumanInspection === false) {
    addWarning('Report does not state that a human inspected the diff or output.');
  }

  const requiredChecksPass = checks.every((check) => check.status === 'PASS');
  const scopeEvidenceMatches = !expectedScope || scope.match;
  const humanInspectionAddressed = report.mentionsHumanInspection !== false;
  const commitEvidenceReady =
    reportExists &&
    validationPresent &&
    validationSpecific &&
    validationComplete &&
    requiredChecksPass &&
    scopeEvidenceMatches &&
    outOfScopeFiles.length === 0 &&
    humanInspectionAddressed;
  const commitEvidenceHasNoBlockers = blockers.length === 0;
  const justifiedCommitEvidence = commitEvidenceReady && commitEvidenceHasNoBlockers;

  if (commitClaim === 'YES' && !justifiedCommitEvidence) {
    addBlocker('Report claims commit readiness without complete, inspectable supporting evidence.');
    reportConsistency = 'DISAGREE';
  } else if (commitClaim === 'NO') {
    addWarning('Report recommends not committing; resolve the stated concern before proceeding.');
    reportConsistency = 'UNCERTAIN';
  }

  if (blockers.length > 0 && reportConsistency === 'AGREE') {
    reportConsistency = risks.some((risk) => risk.severity === 'severe') ? 'DISAGREE' : 'UNCERTAIN';
  } else if (needsReviewReasons.length > 0 && reportConsistency === 'AGREE') {
    reportConsistency = 'UNCERTAIN';
  }

  const evidenceConfidence = buildEvidenceConfidence({
    reportExists,
    scope,
    expectedScope,
    validationPresent,
    validationSpecific,
    validationComplete,
    mentionsHumanInspection: report.mentionsHumanInspection,
    commitClaim,
    commitEvidenceReady: justifiedCommitEvidence,
  });

  let verdict: Verdict;
  if (blockers.length > 0) {
    verdict = 'BLOCKED';
  } else if (needsReviewReasons.length > 0) {
    verdict = 'NEEDS_REVIEW';
  } else if (!expectedScope) {
    verdict = 'SAFE_TO_REVIEW';
  } else if (justifiedCommitEvidence && reportConsistency === 'AGREE') {
    verdict = 'SAFE_TO_COMMIT';
  } else {
    verdict = 'SAFE_TO_REVIEW';
  }

  return {
    verdict,
    missingEvidence: [...new Set([...blockers, ...warnings])],
    reportConsistency,
    validation,
    scope,
    evidenceConfidence,
    blockers,
    warnings,
  };
}

function buildValidation(checks: CheckResult[]): ValidationSection {
  const detected = checks.map((check) => check.command);
  const missing = checks.filter((check) => check.status === 'MISSING').map((check) => check.command);
  const passed = checks.filter((check) => check.status === 'PASS').map((check) => check.command);
  const failed = checks
    .filter((check) => check.status === 'FAIL' || check.status === 'ERROR')
    .map((check) => check.command);
  return { detected, missing, passed, failed };
}

function buildEvidenceConfidence(input: {
  reportExists: boolean;
  scope: ScopeInfo;
  expectedScope?: string;
  validationPresent: boolean;
  validationSpecific: boolean;
  validationComplete: boolean;
  mentionsHumanInspection?: boolean;
  commitClaim: 'YES' | 'NO' | 'NONE';
  commitEvidenceReady: boolean;
}): EvidenceConfidence {
  const checks: EvidenceConfidenceCheck[] = [
    {
      criterion: 'REPORT_EXISTS',
      status: input.reportExists ? 'PASS' : 'FAIL',
      message: input.reportExists ? 'Report content is present.' : 'Report content is missing or empty.',
    },
    {
      criterion: 'SCOPE_MATCH',
      status: !input.expectedScope ? 'WARN' : input.scope.match ? 'PASS' : 'FAIL',
      message: !input.expectedScope
        ? 'No requested scope was supplied.'
        : input.scope.match
          ? 'Reported scope matches the requested scope.'
          : 'Reported scope does not establish a match with the requested scope.',
    },
    {
      criterion: 'VALIDATION_PRESENT',
      status: input.validationPresent ? 'PASS' : 'FAIL',
      message: input.validationPresent
        ? 'The report includes validation evidence.'
        : 'The report has no validation evidence.',
    },
    {
      criterion: 'VALIDATION_SPECIFIC',
      status: !input.validationPresent
        ? 'FAIL'
        : input.validationSpecific && input.validationComplete
          ? 'PASS'
          : 'WARN',
      message: !input.validationSpecific
        ? 'Validation evidence is not specific enough to inspect.'
        : input.validationComplete
          ? 'Validation commands and outcomes are inspectable and complete.'
          : 'Validation evidence is inspectable but partial.',
    },
    {
      criterion: 'HUMAN_INSPECTION',
      status: input.mentionsHumanInspection === undefined
        ? 'NOT_APPLICABLE'
        : input.mentionsHumanInspection
          ? 'PASS'
          : 'WARN',
      message: input.mentionsHumanInspection === undefined
        ? 'Legacy parsed report did not expose a human-inspection field.'
        : input.mentionsHumanInspection
          ? 'The report states that human inspection occurred.'
          : 'The report does not state that human inspection occurred.',
    },
    {
      criterion: 'COMMIT_JUSTIFICATION',
      status: input.commitEvidenceReady ? 'PASS' : input.commitClaim === 'YES' ? 'FAIL' : 'WARN',
      message: input.commitEvidenceReady
        ? 'Available evidence justifies the tool commit recommendation.'
        : input.commitClaim === 'YES'
          ? 'The report commit claim is not justified by complete evidence.'
          : 'Evidence is insufficient for a commit recommendation.',
    },
  ];

  const scoredChecks = checks.filter((check) => check.status !== 'NOT_APPLICABLE');
  const earned = scoredChecks.reduce((total, check) => {
    if (check.status === 'PASS') return total + 100;
    if (check.status === 'WARN') return total + 50;
    return total;
  }, 0);
  const score = scoredChecks.length > 0 ? Math.round(earned / scoredChecks.length) : 0;
  const hasFailure = scoredChecks.some((check) => check.status === 'FAIL');
  const level = !hasFailure && score >= 80 ? 'HIGH' : score >= 50 ? 'MEDIUM' : 'LOW';

  return {
    level,
    score,
    summary: `${level} confidence (${score}/100): ${checks.filter((check) => check.status === 'PASS').length} passed, ${checks.filter((check) => check.status === 'WARN').length} warnings, ${checks.filter((check) => check.status === 'FAIL').length} failed.`,
    checks,
  };
}

function buildScopeInfo(expectedScope: string | undefined, report: ParsedReport): ScopeInfo {
  const reported = report.scopeDescription;
  let match = false;
  let message: string;

  if (!expectedScope && !reported) {
    message = 'No scope provided - human inspection recommended';
  } else if (!expectedScope) {
    message = reported
      ? `Report describes scope as: "${reported}" - no expected scope to compare against`
      : 'No scope information available';
  } else if (!reported) {
    message = `Expected scope "${expectedScope}" - report does not mention scope`;
  } else {
    const expected = normalizeScope(expectedScope);
    const actual = normalizeScope(reported);
    match = expected.includes(actual) || actual.includes(expected);
    message = match
      ? `Expected scope "${expectedScope}" matches reported "${reported}"`
      : `MISMATCH: Expected scope "${expectedScope}" does not match reported "${reported}"`;
  }

  return { expected: expectedScope, reported, match, message };
}

function normalizeScope(scope: string): string {
  return scope.toLowerCase().replace(/[^a-z0-9./\\-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractFilePaths(text: string): string[] {
  const matches = text.match(/(?:[\w.-]+[\\/])+[\w.-]+\.[A-Za-z0-9]+/g) ?? [];
  return [...new Set(matches.map((file) => file.replace(/^\.\//, '').replace(/\\/g, '/')))];
}

function pathsMatch(actual: string, allowed: string): boolean {
  const normalize = (path: string): string => path.replace(/^\.\//, '').replace(/\\/g, '/').toLowerCase();
  return normalize(actual) === normalize(allowed);
}
