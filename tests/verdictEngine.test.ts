import { describe, it } from 'node:test';
import assert from 'node:assert';
import { computeVerdict } from '../src/verdictEngine.js';
import type { CheckResult, RiskFinding } from '../src/types.js';
import type { ParsedReport } from '../src/reportParser.js';

function makeCheck(overrides: Partial<CheckResult> = {}): CheckResult {
  return {
    command: 'npm test',
    success: true,
    status: 'PASS',
    details: 'exitCode=0; duration=1000ms',
    ...overrides,
  };
}

function allPassChecks(): CheckResult[] {
  return [
    makeCheck({ command: 'git status --short', status: 'PASS', details: 'exitCode=0; stdout= M src/index.ts' }),
    makeCheck({ command: 'git diff --stat', status: 'PASS', details: 'exitCode=0; stdout= src/index.ts | 10 +++++-----' }),
    makeCheck({ command: 'git diff --check', status: 'PASS', details: 'exitCode=0' }),
    makeCheck({ command: 'npm run typecheck', status: 'PASS', details: 'exitCode=0' }),
    makeCheck({ command: 'npm test', status: 'PASS', details: 'exitCode=0' }),
    makeCheck({ command: 'npm run build', status: 'PASS', details: 'exitCode=0' }),
  ];
}

function makeReport(overrides: Partial<ParsedReport> = {}): ParsedReport {
  return {
    rawText: '',
    claims: [],
    mentionsTestsPassed: true,
    mentionsBuildPassed: true,
    mentionsTypecheckPassed: true,
    mentionsScope: true,
    scopeDescription: 'add auth',
    isVague: false,
    ...overrides,
  };
}

describe('verdictEngine', () => {
  it('all commands pass + clean report => validation passed but human review required', () => {
    const checks = allPassChecks();
    const report = makeReport();
    const result = computeVerdict(checks, report, [], 'add auth');
    assert.strictEqual(result.verdict, 'VALIDATION_PASSED_REVIEW_REQUIRED');
    assert.strictEqual(result.reportConsistency, 'AGREE');
  });

  it('npm test failure blocks unsafe change', () => {
    const checks = allPassChecks();
    checks[4] = makeCheck({ command: 'npm test', status: 'FAIL', success: false, details: 'exitCode=1' });
    const report = makeReport();
    const result = computeVerdict(checks, report, []);
    assert.strictEqual(result.verdict, 'BLOCKED_UNSAFE_CHANGE');
  });

  it('git diff --check failure blocks unsafe change', () => {
    const checks = allPassChecks();
    checks[2] = makeCheck({ command: 'git diff --check', status: 'FAIL', success: false, details: 'exitCode=2' });
    const report = makeReport();
    const result = computeVerdict(checks, report, []);
    assert.strictEqual(result.verdict, 'BLOCKED_UNSAFE_CHANGE');
  });

  it('missing npm script yields insufficient evidence', () => {
    const checks = allPassChecks();
    checks[3] = makeCheck({ command: 'npm run typecheck', status: 'MISSING', success: false, details: 'Missing script' });
    const report = makeReport();
    const result = computeVerdict(checks, report, []);
    assert.strictEqual(result.verdict, 'INSUFFICIENT_EVIDENCE');
  });

  it('report claim cannot override actual command failure', () => {
    const checks = allPassChecks();
    checks[4] = makeCheck({ command: 'npm test', status: 'FAIL', success: false, details: 'exitCode=1' });
    const report = makeReport({ mentionsTestsPassed: true });
    const result = computeVerdict(checks, report, []);
    assert.strictEqual(result.verdict, 'BLOCKED_UNSAFE_CHANGE');
  });

  it('approval bypass is blocked', () => {
    const checks = allPassChecks();
    const risks: RiskFinding[] = [{ severity: 'severe', category: 'APPROVAL_BYPASS', message: 'Approval bypass mentioned', evidence: 'skip approval' }];
    const report = makeReport();
    const result = computeVerdict(checks, report, risks);
    assert.strictEqual(result.verdict, 'BLOCKED_UNSAFE_CHANGE');
  });

  it('external API addition is blocked', () => {
    const checks = allPassChecks();
    const risks: RiskFinding[] = [{ severity: 'severe', category: 'EXTERNAL_API', message: 'External API mentioned', evidence: 'external API integration' }];
    const report = makeReport();
    const result = computeVerdict(checks, report, risks);
    assert.strictEqual(result.verdict, 'BLOCKED_UNSAFE_CHANGE');
  });

  it('vague report with passing checks => insufficient evidence', () => {
    const checks = allPassChecks();
    const report = makeReport({ isVague: true });
    const result = computeVerdict(checks, report, []);
    assert.strictEqual(result.verdict, 'INSUFFICIENT_EVIDENCE');
  });

  it('expected scope mismatch yields insufficient evidence', () => {
    const checks = allPassChecks();
    const report = makeReport({ scopeDescription: 'remove auth' });
    const result = computeVerdict(checks, report, [], 'add auth');
    assert.strictEqual(result.verdict, 'INSUFFICIENT_EVIDENCE');
  });

  it('no expected scope still requires human review', () => {
    const checks = allPassChecks();
    const report = makeReport();
    const result = computeVerdict(checks, report, []);
    assert.strictEqual(result.verdict, 'VALIDATION_PASSED_REVIEW_REQUIRED');
  });
});
