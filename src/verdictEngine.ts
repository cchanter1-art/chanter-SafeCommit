import type { Verdict, CheckResult, RiskFinding } from './types.js';
import type { ParsedReport } from './reportParser.js';

export function computeVerdict(
  checks: CheckResult[],
  report: ParsedReport,
  risks: RiskFinding[],
  expectedScope?: string
): { verdict: Verdict; missingEvidence: string[]; reportConsistency: 'AGREE' | 'DISAGREE' | 'UNCERTAIN' } {
  const missingEvidence: string[] = [];

  // --- BLOCKED checks (highest priority) ---

  // Any required command fails (not missing, but actual fail)
  const failedCheck = checks.find((c) => c.status === 'FAIL');
  if (failedCheck) {
    return { verdict: 'BLOCKED', missingEvidence, reportConsistency: 'DISAGREE' };
  }

  // git diff --check fails (whitespace errors)
  const diffCheck = checks.find((c) => c.command === 'git diff --check');
  if (diffCheck && diffCheck.status === 'FAIL') {
    return { verdict: 'BLOCKED', missingEvidence, reportConsistency: 'DISAGREE' };
  }

  // Command execution errors unexpectedly
  const errorCheck = checks.find((c) => c.status === 'ERROR');
  if (errorCheck) {
    return { verdict: 'BLOCKED', missingEvidence, reportConsistency: 'DISAGREE' };
  }

  // Report claims tests passed but actual terminal check failed
  const testCheck = checks.find((c) => c.command === 'npm test');
  if (report.mentionsTestsPassed && testCheck && testCheck.status !== 'PASS') {
    return { verdict: 'BLOCKED', missingEvidence, reportConsistency: 'DISAGREE' };
  }

  // Severe risks detected
  const severeRisks = risks.filter((r) => r.severity === 'severe');
  if (severeRisks.length > 0) {
    return { verdict: 'BLOCKED', missingEvidence, reportConsistency: 'DISAGREE' };
  }

  // --- NEEDS_REVIEW checks ---

  // npm scripts missing
  const missingScripts = checks.filter((c) => c.status === 'MISSING');
  if (missingScripts.length > 0) {
    for (const m of missingScripts) {
      missingEvidence.push(`Missing npm script: ${m.command}`);
    }
    // Continue to evaluate other conditions; missing scripts alone may not block
  }

  // Unknown command results
  const unknownCheck = checks.find((c) => c.status === 'UNKNOWN');
  if (unknownCheck) {
    missingEvidence.push(`Command result unknown: ${unknownCheck.command}`);
    return { verdict: 'NEEDS_REVIEW', missingEvidence, reportConsistency: 'UNCERTAIN' };
  }

  // Report is vague
  if (report.isVague) {
    missingEvidence.push('Agent report is vague or lacks specific claims');
    return { verdict: 'NEEDS_REVIEW', missingEvidence, reportConsistency: 'UNCERTAIN' };
  }

  // Changed files are unclear
  const diffStat = checks.find((c) => c.command === 'git diff --stat');
  if (!diffStat || !diffStat.details.includes('stdout=') || diffStat.details.includes('stdout=') && diffStat.details.split('stdout=')[1]?.trim() === '') {
    missingEvidence.push('Changed files summary is unclear or empty');
  }

  // Expected scope mismatch
  if (expectedScope && report.scopeDescription) {
    const scopeLower = expectedScope.toLowerCase();
    const descLower = report.scopeDescription.toLowerCase();
    if (!scopeLower.includes(descLower) && !descLower.includes(scopeLower)) {
      missingEvidence.push(`Expected scope "${expectedScope}" does not match report scope "${report.scopeDescription}"`);
      return { verdict: 'NEEDS_REVIEW', missingEvidence, reportConsistency: 'UNCERTAIN' };
    }
  }

  // Target repo is dirty in unexpected ways
  const statusCheck = checks.find((c) => c.command === 'git status --short');
  if (statusCheck && statusCheck.details.includes('stdout=')) {
    const stdoutPart = statusCheck.details.split('stdout=')[1]?.split(';')[0] || '';
    if (stdoutPart.trim().length === 0) {
      missingEvidence.push('No staged or unstaged changes detected');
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
    return { verdict: 'BLOCKED', missingEvidence, reportConsistency: 'DISAGREE' };
  }

  // If we have missing evidence but all checks pass, it's SAFE_TO_REVIEW
  if (missingEvidence.length > 0) {
    return { verdict: 'NEEDS_REVIEW', missingEvidence, reportConsistency };
  }

  // No expected scope provided → require human inspection
  if (!expectedScope) {
    missingEvidence.push('No expected scope provided; human inspection recommended');
    return { verdict: 'SAFE_TO_REVIEW', missingEvidence, reportConsistency };
  }

  // If report doesn't mention scope but scope was expected
  if (expectedScope && !report.mentionsScope) {
    missingEvidence.push('Report does not mention scope; cannot verify scope match');
    return { verdict: 'SAFE_TO_REVIEW', missingEvidence, reportConsistency };
  }

  // --- SAFE_TO_COMMIT (strict criteria) ---
  const allPass = checks.every((c) => c.status === 'PASS' || c.status === 'MISSING');
  const noSevereRisks = severeRisks.length === 0;
  const diffCheckPass = diffCheck?.status === 'PASS';
  const clearFiles = diffStat?.status === 'PASS' && diffStat.details.includes('stdout=');
  const scopeMatch = !expectedScope || (report.mentionsScope && !!report.scopeDescription);

  if (allPass && noSevereRisks && diffCheckPass && clearFiles && scopeMatch && reportConsistency === 'AGREE') {
    return { verdict: 'SAFE_TO_COMMIT', missingEvidence, reportConsistency: 'AGREE' };
  }

  // Default fallback
  return { verdict: 'SAFE_TO_REVIEW', missingEvidence, reportConsistency };
}
