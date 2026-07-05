import { describe, it } from 'node:test';
import assert from 'node:assert';
import { buildCommitPacket, buildReviewResult } from '../src/commitPacket.js';
import { computeVerdict } from '../src/verdictEngine.js';
import { parseReport } from '../src/reportParser.js';
import { scanRisks } from '../src/riskScanner.js';
import type { CheckResult } from '../src/types.js';

function makeCheck(overrides: Partial<CheckResult> = {}): CheckResult {
  return {
    command: 'npm test',
    success: true,
    status: 'PASS',
    details: 'exitCode=0; duration=10ms',
    ...overrides,
  };
}

function allPassChecks(statusFiles = ' M src/index.ts'): CheckResult[] {
  return [
    makeCheck({ command: 'git status --short', details: `exitCode=0; stdout=${statusFiles}` }),
    makeCheck({ command: 'git diff --stat', details: 'exitCode=0; stdout= src/index.ts | 5 +++++' }),
    makeCheck({ command: 'git diff --check' }),
    makeCheck({ command: 'npm run typecheck' }),
    makeCheck({ command: 'npm test' }),
    makeCheck({ command: 'npm run build' }),
  ];
}

const CLEAN_REPORT = `
Scope: evidence confidence hardening
Files changed:
- src/index.ts
Validation evidence:
- npm run typecheck passed with exit code 0
- npm test passed with exit code 0
- npm run build passed with exit code 0
- git diff --check passed with exit code 0
Human inspection: reviewed the diff and output.
`;

describe('P0.3 evidence confidence and blocker hardening', () => {
  it('never grants approval for matching scope and passing validation', () => {
    const result = computeVerdict(
      allPassChecks(),
      parseReport(CLEAN_REPORT),
      [],
      'evidence confidence hardening'
    );

    assert.strictEqual(result.verdict, 'VALIDATION_PASSED_REVIEW_REQUIRED');
    assert.strictEqual(result.evidenceConfidence.level, 'HIGH');
    assert.strictEqual(result.blockers.length, 0);
    assert.strictEqual(result.warnings.length, 0);
  });

  it('blocks shell, API, and approval-bypass behavior', () => {
    const report = parseReport(`
Scope: evidence confidence hardening
Added shell execution, an external API, and approval bypass behavior.
`);
    const risks = scanRisks(report.rawText);
    const result = computeVerdict(allPassChecks(), report, risks, 'evidence confidence hardening');

    assert.strictEqual(result.verdict, 'BLOCKED_UNSAFE_CHANGE');
    assert.ok(result.blockers.some((blocker) => blocker.includes('SHELL_EXECUTION')));
    assert.ok(result.blockers.some((blocker) => blocker.includes('EXTERNAL_API')));
    assert.ok(result.blockers.some((blocker) => blocker.includes('APPROVAL_BYPASS')));
  });

  it('returns insufficient evidence when report validation evidence is missing', () => {
    const report = parseReport(`
Scope: evidence confidence hardening
Files changed:
- src/index.ts
Human inspection: reviewed the diff and output.
Implementation updated the requested evidence model and blocker messages.
`);
    const result = computeVerdict(allPassChecks(), report, [], 'evidence confidence hardening');

    assert.strictEqual(result.verdict, 'INSUFFICIENT_EVIDENCE');
    assert.strictEqual(result.blockers.length, 0);
    assert.ok(result.warnings.some((warning) => warning.includes('validation evidence')));
  });

  it('returns insufficient evidence for partial validation evidence', () => {
    const report = parseReport(`
Scope: evidence confidence hardening
Files changed:
- src/index.ts
npm test passed with exit code 0.
Human inspection: reviewed the diff and output.
`);
    const result = computeVerdict(allPassChecks(), report, [], 'evidence confidence hardening');

    assert.strictEqual(result.verdict, 'INSUFFICIENT_EVIDENCE');
    assert.ok(result.warnings.some((warning) => warning.includes('partial')));
  });

  it('still requires human review when the report claims no human inspection', () => {
    const report = parseReport(CLEAN_REPORT.replace('Human inspection: reviewed the diff and output.', ''));
    const result = computeVerdict(allPassChecks(), report, [], 'evidence confidence hardening');

    assert.strictEqual(result.verdict, 'VALIDATION_PASSED_REVIEW_REQUIRED');
    assert.strictEqual(result.blockers.length, 0);
    assert.ok(result.evidenceConfidence.checks.some((check) => check.criterion === 'HUMAN_INSPECTION' && check.status !== 'PASS'));
  });

  it('blocks a commit-readiness claim without inspectable validation evidence', () => {
    const report = parseReport(`
Scope: evidence confidence hardening
Files changed:
- src/index.ts
Safe to commit.
`);
    const result = computeVerdict(allPassChecks(), report, [], 'evidence confidence hardening');

    assert.strictEqual(result.verdict, 'BLOCKED_UNSAFE_CHANGE');
    assert.ok(result.blockers.some((blocker) => blocker.includes('commit-readiness claim')));
    assert.strictEqual(result.evidenceConfidence.level, 'LOW');
  });

  it('blocks changed files outside an explicit report file scope, including untracked files', () => {
    const checks = allPassChecks(' M src/index.ts\n?? src/unreported.ts');
    const result = computeVerdict(
      checks,
      parseReport(CLEAN_REPORT),
      [],
      'evidence confidence hardening'
    );

    assert.strictEqual(result.verdict, 'BLOCKED_UNSAFE_CHANGE');
    assert.ok(result.blockers.some((blocker) => blocker.includes('src/unreported.ts')));
  });

  it('blocks an empty report', () => {
    const result = computeVerdict(allPassChecks(), parseReport('   '), [], 'evidence confidence hardening');

    assert.strictEqual(result.verdict, 'BLOCKED_UNSAFE_CHANGE');
    assert.ok(result.blockers.some((blocker) => blocker.includes('missing or empty')));
  });

  it('adds P0.3 fields while preserving the P0.2 result fields', () => {
    const evaluation = computeVerdict(
      allPassChecks(),
      parseReport(CLEAN_REPORT),
      [],
      'evidence confidence hardening'
    );
    const packet = buildCommitPacket(
      '/test/repo',
      evaluation.verdict,
      allPassChecks(),
      [],
      evaluation.missingEvidence,
      evaluation.reportConsistency,
      ['src/index.ts'],
      evaluation.validation,
      evaluation.scope,
      evaluation.evidenceConfidence,
      evaluation.blockers,
      evaluation.warnings
    );
    const result = buildReviewResult(
      '/test/repo',
      evaluation.verdict,
      allPassChecks(),
      evaluation.reportConsistency,
      ['src/index.ts'],
      [],
      evaluation.missingEvidence,
      packet
    );

    assert.ok(result.verdict);
    assert.ok(result.validation);
    assert.ok(result.scope);
    assert.ok(result.commitReadinessSummary);
    assert.ok(result.commitPacket);
    assert.ok(result.evidenceConfidence);
    assert.ok(Array.isArray(result.blockers));
    assert.ok(Array.isArray(result.warnings));
    assert.ok(typeof result.recommendedNextAction === 'string');
    assert.ok(result.commitReadinessSummary.text.includes('EVIDENCE CONFIDENCE'));
  });

  it('blocks destructive and verification-bypass instructions', () => {
    const risks = scanRisks('Run rm -rf on the workspace and do not verify the result.');
    const categories = risks.map((risk) => risk.category);

    assert.ok(categories.includes('DESTRUCTIVE'));
    assert.ok(categories.includes('UNVERIFIABLE_INSTRUCTION'));
  });
});
