import type { Verdict, CheckResult, RiskFinding, ValidationSection, ScopeInfo } from './types.js';
import type { ParsedReport } from './reportParser.js';

export function computeVerdict(
  checks: CheckResult[],
  report: ParsedReport,
  risks: RiskFinding[],
  expectedScope?: string
): {
  verdict: Verdict;
  missingEvidence: string[];
  reportConsistency: 'AGREE' | 'DISAGREE' | 'UNCERTAIN';
  validation: ValidationSection;
  scope: ScopeInfo;
} {
  const missingEvidence: string[] = [];
  const detected: string[] = [];
  const missing: string[] = [];
  const passed: string[] = [];
  const failed: string[] = [];

  // Build validation breakdown from checks
  for (const check of checks) {
    detected.push(check.command);
    if (check.status === 'PASS') {
      passed.push(check.command);
    } else if (check.status === 'FAIL' || check.status === 'ERROR') {
      failed.push(check.command);
    } else if (check.status === 'MISSING') {
      missing.push(check.command);
    }
  }

  // --- BLOCKED checks (highest priority) ---

  // Any required command fails (not missing, but actual fail)
  const failedCheck = checks.find((c) => c.status === 'FAIL');
  if (failedCheck) {
    return {
      verdict: 'BLOCKED',
      missingEvidence: [`Command failed: ${failedCheck.command}`],
      reportConsistency: 'DISAGREE',
      validation: { detected, missing, passed, failed },
      scope: buildScopeInfo(expectedScope, report),
    };
  }

  // git diff --check fails (whitespace errors)
  const diffCheck = checks.find((c) => c.command === 'git diff --check');
  if (diffCheck && diffCheck.status === 'FAIL') {
    return {
      verdict: 'BLOCKED',
      missingEvidence: ['git diff --check found whitespace errors — fix before committing'],
      reportConsistency: 'DISAGREE',
      validation: { detected, missing, passed, failed },
      scope: buildScopeInfo(expectedScope, report),
    };
  }

  // Command execution errors unexpectedly
  const errorCheck = checks.find((c) => c.status === 'ERROR');
  if (errorCheck) {
    return {
      verdict: 'BLOCKED',
      missingEvidence: [`Command execution error: ${errorCheck.command}`],
      reportConsistency: 'DISAGREE',
      validation: { detected, missing, passed, failed },
      scope: buildScopeInfo(expectedScope, report),
    };
  }

  // Report claims tests passed but actual terminal check failed
  const testCheck = checks.find((c) => c.command === 'npm test');
  if (report.mentionsTestsPassed && testCheck && testCheck.status !== 'PASS') {
    const detail = testCheck.status === 'FAIL'
      ? 'Report claims tests passed but terminal test run failed'
      : 'Report claims tests passed but no test command was run';
    return {
      verdict: 'BLOCKED',
      missingEvidence: [detail],
      reportConsistency: 'DISAGREE',
      validation: { detected, missing, passed, failed },
      scope: buildScopeInfo(expectedScope, report),
    };
  }

  // Severe risks detected
  const severeRisks = risks.filter((r) => r.severity === 'severe');
  if (severeRisks.length > 0) {
    const riskMessages = severeRisks.map(
      (r) => `[${r.category}] ${r.message} — evidence: "${r.evidence}"`
    );
    return {
      verdict: 'BLOCKED',
      missingEvidence: riskMessages,
      reportConsistency: 'DISAGREE',
      validation: { detected, missing, passed, failed },
      scope: buildScopeInfo(expectedScope, report),
    };
  }

  // --- NEEDS_REVIEW checks ---

  // npm scripts missing
  const missingScripts = checks.filter((c) => c.status === 'MISSING');
  if (missingScripts.length > 0) {
    for (const m of missingScripts) {
      missingEvidence.push(`Missing npm script: ${m.command} — package.json may not define this command`);
    }
  }

  // Unknown command results
  const unknownCheck = checks.find((c) => c.status === 'UNKNOWN');
  if (unknownCheck) {
    missingEvidence.push(`Command result unknown: ${unknownCheck.command} — cannot determine outcome`);
    return {
      verdict: 'NEEDS_REVIEW',
      missingEvidence,
      reportConsistency: 'UNCERTAIN',
      validation: { detected, missing, passed, failed },
      scope: buildScopeInfo(expectedScope, report),
    };
  }

  // Report is vague
  if (report.isVague) {
    missingEvidence.push('Agent report is vague or lacks specific claims — cannot verify implementation details');
    return {
      verdict: 'NEEDS_REVIEW',
      missingEvidence,
      reportConsistency: 'UNCERTAIN',
      validation: { detected, missing, passed, failed },
      scope: buildScopeInfo(expectedScope, report),
    };
  }

  // Changed files are unclear
  const diffStat = checks.find((c) => c.command === 'git diff --stat');
  if (!diffStat || !diffStat.details.includes('stdout=') || (diffStat.details.includes('stdout=') && (diffStat.details.split('stdout=')[1]?.trim() === '' || diffStat.details.split('stdout=')[1]?.trim() === ';'))) {
    missingEvidence.push('Changed files summary is unclear or empty — verify which files were modified');
  }

  // Expected scope mismatch
  const scopeInfo = buildScopeInfo(expectedScope, report);
  if (!scopeInfo.match && expectedScope && report.scopeDescription) {
    missingEvidence.push(
      `Scope mismatch: Expected "${expectedScope}" but report describes "${report.scopeDescription}"`
    );
    return {
      verdict: 'NEEDS_REVIEW',
      missingEvidence,
      reportConsistency: 'UNCERTAIN',
      validation: { detected, missing, passed, failed },
      scope: scopeInfo,
    };
  }

  // Target repo is dirty in unexpected ways
  const statusCheck = checks.find((c) => c.command === 'git status --short');
  if (statusCheck && statusCheck.details.includes('stdout=')) {
    const stdoutPart = statusCheck.details.split('stdout=')[1]?.split(';')[0] || '';
    if (stdoutPart.trim().length === 0) {
      missingEvidence.push('No staged or unstaged changes detected — verify the working tree has expected modifications');
    }
  }

  // Report vs terminal consistency check
  const buildCheck = checks.find((c) => c.command === 'npm run build');
  const typecheckCheck = checks.find((c) => c.command === 'npm run typecheck');

  let reportConsistency: 'AGREE' | 'DISAGREE' | 'UNCERTAIN' = 'AGREE';

  if (report.mentionsTestsPassed && testCheck && testCheck.status === 'PASS') {
    // consistent
  } else if (report.mentionsTestsPassed && testCheck && (testCheck.status === 'FAIL' || testCheck.status === 'ERROR')) {
    reportConsistency = 'DISAGREE';
  } else if (!report.mentionsTestsPassed && testCheck && testCheck.status === 'PASS') {
    // report didn't mention but tests pass — okay
  }

  if (report.mentionsBuildPassed && buildCheck && buildCheck.status === 'PASS') {
    // consistent
  } else if (report.mentionsBuildPassed && buildCheck && (buildCheck.status === 'FAIL' || buildCheck.status === 'ERROR')) {
    reportConsistency = 'DISAGREE';
  }

  if (report.mentionsTypecheckPassed && typecheckCheck && typecheckCheck.status === 'PASS') {
    // consistent
  } else if (report.mentionsTypecheckPassed && typecheckCheck && (typecheckCheck.status === 'FAIL' || typecheckCheck.status === 'ERROR')) {
    reportConsistency = 'DISAGREE';
  }

  if (reportConsistency === 'DISAGREE') {
    return {
      verdict: 'BLOCKED',
      missingEvidence: ['Report claims do not match terminal results — possible agent hallucination'],
      reportConsistency: 'DISAGREE',
      validation: { detected, missing, passed, failed },
      scope: scopeInfo,
    };
  }

  // If we have missing evidence but all checks pass, it's SAFE_TO_REVIEW
  if (missingEvidence.length > 0) {
    return {
      verdict: 'NEEDS_REVIEW',
      missingEvidence,
      reportConsistency,
      validation: { detected, missing, passed, failed },
      scope: scopeInfo,
    };
  }

  // No expected scope provided — require human inspection
  if (!expectedScope) {
    missingEvidence.push('No expected scope provided; human inspection recommended to verify changes match intent');
    return {
      verdict: 'SAFE_TO_REVIEW',
      missingEvidence,
      reportConsistency,
      validation: { detected, missing, passed, failed },
      scope: scopeInfo,
    };
  }

  // If report doesn't mention scope but scope was expected
  if (expectedScope && !report.mentionsScope) {
    missingEvidence.push('Report does not mention scope; cannot verify scope match against expected scope');
    return {
      verdict: 'SAFE_TO_REVIEW',
      missingEvidence,
      reportConsistency,
      validation: { detected, missing, passed, failed },
      scope: scopeInfo,
    };
  }

  // --- SAFE_TO_COMMIT (strict criteria) ---
  const allPass = checks.every((c) => c.status === 'PASS' || c.status === 'MISSING');
  const noSevereRisks = severeRisks.length === 0;
  const diffCheckPass = diffCheck?.status === 'PASS';
  const clearFiles = diffStat?.status === 'PASS' && diffStat?.details.includes('stdout=');
  const scopeMatch = !expectedScope || (report.mentionsScope && !!report.scopeDescription);

  if (allPass && noSevereRisks && diffCheckPass && clearFiles && scopeMatch && reportConsistency === 'AGREE') {
    return {
      verdict: 'SAFE_TO_COMMIT',
      missingEvidence,
      reportConsistency: 'AGREE',
      validation: { detected, missing, passed, failed },
      scope: scopeInfo,
    };
  }

  // Default fallback
  return {
    verdict: 'SAFE_TO_REVIEW',
    missingEvidence,
    reportConsistency,
    validation: { detected, missing, passed, failed },
    scope: scopeInfo,
  };
}

function buildScopeInfo(expectedScope: string | undefined, report: ParsedReport): ScopeInfo {
  const reported = report.scopeDescription;
  let match = false;
  let message: string;

  if (!expectedScope && !reported) {
    message = 'No scope provided — human inspection recommended';
  } else if (!expectedScope) {
    message = reported
      ? `Report describes scope as: "${reported}" — no expected scope to compare against`
      : 'No scope information available';
  } else if (!reported) {
    message = `Expected scope "${expectedScope}" — report does not mention scope`;
  } else {
    const expLower = expectedScope.toLowerCase();
    const repLower = reported.toLowerCase();
    match = expLower.includes(repLower) || repLower.includes(expLower);
    message = match
      ? `Expected scope "${expectedScope}" matches reported "${reported}"`
      : `MISMATCH: Expected scope "${expectedScope}" does not match reported "${reported}"`;
  }

  return { expected: expectedScope, reported, match, message };
}
