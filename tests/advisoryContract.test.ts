import { describe, it } from 'node:test';
import assert from 'node:assert';
import { buildAdvisoryContract } from '../src/advisoryContract.js';
import type { AdvisoryContract } from '../src/advisoryContract.js';
import { DEFAULT_CONFIG } from '../src/p1types.js';
import type { P1ReviewResult, P1Verdict } from '../src/p1types.js';

function makeResult(overrides: Partial<P1ReviewResult> = {}): P1ReviewResult {
  return {
    repoPath: '/test/repo',
    timestamp: '2026-01-01T00:00:00.000Z',
    verdict: 'GREEN' as P1Verdict,
    verdictReason: 'All checks passed.',
    isGitRepo: true,
    branch: 'main',
    headCommit: 'abc12345',
    gitStatusShort: '',
    gitDiffStat: '',
    gitDiffNameOnly: '',
    diffCheckPassed: true,
    diffCheckOutput: '',
    changedFileCount: 3,
    changedFiles: ['src/a.ts', 'src/b.ts', 'src/c.ts'],
    trackedModifiedFiles: ['src/a.ts', 'src/b.ts'],
    stagedFiles: ['src/c.ts'],
    untrackedFiles: [],
    risks: [],
    blockedPaths: [],
    validationResults: [],
    validationConfigured: false,
    validationPassed: true,
    configUsed: DEFAULT_CONFIG,
    recommendedNextAction: 'Review and commit manually.',
    warnings: [],
    blockers: [],
    ...overrides,
  };
}

describe('P1.1 Advisory Contract', () => {
  it('has fixed schema version and ADVISORY_ONLY mode', () => {
    const result = makeResult();
    const contract = buildAdvisoryContract(result);

    assert.strictEqual(contract.schema, 'safecommit-advisory/v1');
    assert.strictEqual(contract.mode, 'ADVISORY_ONLY');
  });

  it('isCommitGate is always false', () => {
    // Test with GREEN, YELLOW, RED — never changes
    for (const v of ['GREEN', 'YELLOW', 'RED'] as P1Verdict[]) {
      const contract = buildAdvisoryContract(makeResult({ verdict: v }));
      assert.strictEqual(contract.isCommitGate, false, 'isCommitGate must always be false');
    }
  });

  it('commitApproval is always NOT_GRANTED', () => {
    for (const v of ['GREEN', 'YELLOW', 'RED'] as P1Verdict[]) {
      const contract = buildAdvisoryContract(makeResult({ verdict: v }));
      assert.strictEqual(contract.commitApproval, 'NOT_GRANTED');
    }
  });

  it('commitRecommendation is always REVIEW_RECOMMENDED', () => {
    for (const v of ['GREEN', 'YELLOW', 'RED'] as P1Verdict[]) {
      const contract = buildAdvisoryContract(makeResult({ verdict: v }));
      assert.strictEqual(contract.commitRecommendation, 'REVIEW_RECOMMENDED');
    }
  });

  it('exposes repo path, timestamp, branch, and HEAD', () => {
    const contract = buildAdvisoryContract(makeResult());
    assert.strictEqual(contract.repoPath, '/test/repo');
    assert.strictEqual(contract.timestamp, '2026-01-01T00:00:00.000Z');
    assert.strictEqual(contract.branch, 'main');
    assert.strictEqual(contract.headCommit, 'abc12345');
  });

  it('riskLevel maps GREEN→LOW, YELLOW→MODERATE, RED→HIGH', () => {
    assert.strictEqual(buildAdvisoryContract(makeResult({ verdict: 'GREEN', changedFileCount: 3 })).riskLevel, 'LOW');
    assert.strictEqual(buildAdvisoryContract(makeResult({ verdict: 'YELLOW' })).riskLevel, 'MODERATE');
    assert.strictEqual(buildAdvisoryContract(makeResult({ verdict: 'RED' })).riskLevel, 'HIGH');
  });

  it('riskLevel is NONE for clean repo with zero changes', () => {
    const contract = buildAdvisoryContract(makeResult({
      verdict: 'GREEN',
      changedFileCount: 0,
      changedFiles: [],
      trackedModifiedFiles: [],
      stagedFiles: [],
      validationConfigured: true,
      validationPassed: true,
    }));
    assert.strictEqual(contract.riskLevel, 'NONE');
  });

  it('counts tracked, staged, and untracked separately', () => {
    const contract = buildAdvisoryContract(makeResult({
      trackedModifiedFiles: ['src/a.ts', 'src/b.ts'],
      stagedFiles: ['src/c.ts'],
      untrackedFiles: ['new.ts', 'temp.log'],
      changedFileCount: 5,
    }));
    assert.strictEqual(contract.trackedModifiedCount, 2);
    assert.strictEqual(contract.stagedCount, 1);
    assert.strictEqual(contract.untrackedCount, 2);
    assert.strictEqual(contract.changedFileCount, 5);
  });

  it('counts severe and moderate risks separately', () => {
    const contract = buildAdvisoryContract(makeResult({
      risks: [
        { severity: 'severe', category: 'BLOCKED_PATH', message: 'env', evidence: '.env', file: '.env' },
        { severity: 'severe', category: 'BLOCKED_PATH', message: 'key', evidence: 'key.pem', file: 'key.pem' },
        { severity: 'moderate', category: 'BLOCKED_PATH', message: 'lock', evidence: 'lock', file: 'pkg-lock.json' },
      ],
    }));
    assert.strictEqual(contract.severeRiskCount, 2);
    assert.strictEqual(contract.moderateRiskCount, 1);
  });

  it('includes validation summary in contract', () => {
    const contract = buildAdvisoryContract(makeResult({
      validationConfigured: true,
      validationPassed: false,
      validationResults: [
        { command: 'npm test', passed: true, exitCode: 0, stdout: '', stderr: '', durationMs: 100, status: 'PASS' },
        { command: 'npm run build', passed: false, exitCode: 1, stdout: '', stderr: 'error', durationMs: 200, status: 'FAIL' },
      ],
    }));
    assert.strictEqual(contract.validationConfigured, true);
    assert.strictEqual(contract.validationPassed, false);
    assert.strictEqual(contract.validationSummary.length, 2);
    assert.strictEqual(contract.validationSummary[0].command, 'npm test');
    assert.strictEqual(contract.validationSummary[0].status, 'PASS');
    assert.strictEqual(contract.validationSummary[1].status, 'FAIL');
  });

  it('caps top blockers and warnings at 5', () => {
    const contract = buildAdvisoryContract(makeResult({
      blockers: ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7'],
      warnings: ['w1', 'w2', 'w3', 'w4', 'w5', 'w6'],
    }));
    assert.strictEqual(contract.blockerCount, 7);
    assert.strictEqual(contract.topBlockers.length, 5);
    assert.strictEqual(contract.warningCount, 6);
    assert.strictEqual(contract.topWarnings.length, 5);
  });

  it('includes diffCheckPassed and blockedPathCount', () => {
    const contract = buildAdvisoryContract(makeResult({
      diffCheckPassed: false,
      blockedPaths: [
        { path: '.env', reason: 'env', severity: 'severe' },
        { path: 'dist/bundle.js', reason: 'generated', severity: 'moderate' },
      ],
    }));
    assert.strictEqual(contract.diffCheckPassed, false);
    assert.strictEqual(contract.blockedPathCount, 2);
  });

  it('includes recommended next action', () => {
    const contract = buildAdvisoryContract(makeResult({
      recommendedNextAction: 'Do not commit. Fix blockers.',
    }));
    assert.strictEqual(contract.recommendedNextAction, 'Do not commit. Fix blockers.');
  });

  it('contract is JSON-serializable without loss', () => {
    const result = makeResult({
      verdict: 'RED',
      blockers: ['critical blocker'],
      risks: [{ severity: 'severe', category: 'SECRET', message: 'env', evidence: '.env' }],
    });
    const contract = buildAdvisoryContract(result);
    const json = JSON.stringify(contract);
    const parsed = JSON.parse(json) as AdvisoryContract;

    assert.strictEqual(parsed.schema, 'safecommit-advisory/v1');
    assert.strictEqual(parsed.mode, 'ADVISORY_ONLY');
    assert.strictEqual(parsed.verdict, 'RED');
    assert.strictEqual(parsed.commitApproval, 'NOT_GRANTED');
    assert.strictEqual(parsed.isCommitGate, false);
    assert.strictEqual(parsed.riskLevel, 'HIGH');
  });
});
