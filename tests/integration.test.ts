import { describe, it } from 'node:test';
import assert from 'node:assert';
import { buildCommitPacket, buildReviewResult } from '../src/commitPacket.js';
import { scanRisks } from '../src/riskScanner.js';
import { computeVerdict } from '../src/verdictEngine.js';
import { parseReport } from '../src/reportParser.js';
import type { CheckResult, RiskFinding, ValidationSection, ScopeInfo } from '../src/types.js';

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

function makeValidation(): ValidationSection {
  return {
    detected: ['git status --short', 'git diff --stat', 'git diff --check', 'npm run typecheck', 'npm test', 'npm run build'],
    missing: [],
    passed: ['git status --short', 'git diff --stat', 'git diff --check', 'npm run typecheck', 'npm test', 'npm run build'],
    failed: [],
  };
}

function makeScope(): ScopeInfo {
  return {
    expected: 'add auth',
    reported: 'add auth',
    match: true,
    message: 'Expected scope "add auth" matches reported "add auth"',
  };
}

describe('P0.2 Integration Tests', () => {
  describe('Commit Readiness Summary', () => {
    it('1. output includes all required sections: verdict, scope, changed files, validation, risks, next action, readiness summary', () => {
      const checks = allPassChecks();
      const validation = makeValidation();
      const scope = makeScope();
      const risks: RiskFinding[] = [];
      const missingEvidence: string[] = [];
      const changedFiles = ['src/index.ts', 'src/auth.ts'];
      const verdict = 'VALIDATION_PASSED_REVIEW_REQUIRED' as const;

      const packet = buildCommitPacket(
        '/test/repo', verdict, checks, risks, missingEvidence,
        'AGREE', changedFiles, validation, scope
      );

      // The commitReadinessSummary should exist
      assert.ok(packet.commitReadinessSummary, 'commitReadinessSummary should exist');
      assert.ok(typeof packet.commitReadinessSummary.text === 'string', 'should have text field');
      assert.ok(packet.commitReadinessSummary.text.length > 0, 'text should not be empty');

      // Check all required sections in the text
      const text = packet.commitReadinessSummary.text;
      assert.ok(text.includes('FINAL VERDICT'), 'should include FINAL VERDICT');
      assert.ok(text.includes('VALIDATION_PASSED_REVIEW_REQUIRED'), 'should include the verdict value');
      assert.ok(text.includes('REPO'), 'should include REPO');
      assert.ok(text.includes('SCOPE'), 'should include SCOPE');
      assert.ok(text.includes('VALIDATION'), 'should include VALIDATION section');
      assert.ok(text.includes('Checks run'), 'should include checks run');
      assert.ok(text.includes('Checks passed'), 'should include checks passed');
      assert.ok(text.includes('RISKS'), 'should include RISKS section');
      assert.ok(text.includes('MISSING EVIDENCE'), 'should include MISSING EVIDENCE section');
      assert.ok(text.includes('DECISION'), 'should include DECISION section');
      assert.ok(text.includes('Human inspection required'), 'should include human inspection');
      assert.ok(text.includes('Commit recommendation'), 'should include commit recommendation');

      // Check fields object
      assert.ok(packet.commitReadinessSummary.fields, 'should have fields');
      assert.strictEqual(packet.commitReadinessSummary.fields.verdict, 'VALIDATION_PASSED_REVIEW_REQUIRED');
      assert.strictEqual(packet.commitReadinessSummary.fields.commitRecommendation, 'NO');
      assert.strictEqual(packet.commitReadinessSummary.fields.commitApproval, 'NOT_GRANTED');
      assert.strictEqual(packet.commitReadinessSummary.fields.humanInspectionRequired, true);
    });

    it('2. copy-paste commit readiness summary is generated and contains expected data', () => {
      const checks = allPassChecks();
      const validation = makeValidation();
      const scope = makeScope();
      const risks: RiskFinding[] = [];
      const missingEvidence: string[] = [];
      const changedFiles = ['src/index.ts'];

      const packet = buildCommitPacket(
        '/test/repo', 'VALIDATION_PASSED_REVIEW_REQUIRED', checks, risks, missingEvidence,
        'AGREE', changedFiles, validation, scope
      );

      const text = packet.commitReadinessSummary.text;
      assert.ok(text.includes('VALIDATION_PASSED_REVIEW_REQUIRED'), 'should include verdict');
      assert.ok(text.includes('/test/repo'), 'should include repo path');
      assert.ok(text.includes('src/index.ts'), 'should include changed file');
      assert.ok(text.includes('6 / 6'), 'should show checks passed count'); // 6 pass / 6 total

      // Fields should match
      const fields = packet.commitReadinessSummary.fields;
      assert.strictEqual(fields.verdict, 'VALIDATION_PASSED_REVIEW_REQUIRED');
      assert.strictEqual(fields.repoPath, '/test/repo');
      assert.strictEqual(fields.checksPassed, 6);
      assert.strictEqual(fields.checksFailed, 0);
      assert.strictEqual(fields.changedFileCount, 1);
      assert.strictEqual(fields.risksFound, 0);
    });

    it('3. passing validation never grants commit approval', () => {
      const checks = allPassChecks();
      const validation = makeValidation();
      const scope = makeScope();

      const packet = buildCommitPacket(
        '/test/repo', 'VALIDATION_PASSED_REVIEW_REQUIRED', checks, [], [], 'AGREE', ['src/a.ts'], validation, scope
      );

      assert.strictEqual(packet.humanInspectionRequired, true, 'human inspection must always be required');
      assert.strictEqual(packet.commitRecommendation, 'NO');
      assert.strictEqual(packet.commitApproval, 'NOT_GRANTED');
    });

    it('4. blocked changes give commit recommendation NO', () => {
      const checks = allPassChecks();
      const validation = makeValidation();
      const scope = makeScope();

      const packet = buildCommitPacket(
        '/test/repo', 'BLOCKED_UNSAFE_CHANGE', checks, [], ['fix this'], 'DISAGREE', [], validation, scope
      );

      assert.strictEqual(packet.commitRecommendation, 'NO', 'blocked changes should recommend NO');
      assert.strictEqual(packet.humanInspectionRequired, true);
      assert.ok(packet.commitReadinessSummary.text.includes('NO'), 'summary should say NO');
      assert.ok(!packet.suggestedCommitMessage, 'no suggested commit message in advisory mode');
    });

    it('5. missing validation evidence is clearly listed', () => {
      const checks = allPassChecks();
      checks[3] = makeCheck({ command: 'npm run typecheck', status: 'MISSING', success: false, details: 'Missing script' });
      const report = parseReport('All tests passed. Build passed.');
      const risks: RiskFinding[] = [];

      const result = computeVerdict(checks, report, risks, 'add auth');

      assert.ok(result.missingEvidence.length > 0, 'should have missing evidence');
      const hasMissingScript = result.missingEvidence.some((e) => e.includes('Missing npm script'));
      assert.ok(hasMissingScript, 'should mention missing npm script');

      // Validation section should track it
      assert.ok(result.validation.missing.includes('npm run typecheck'), 'validation.missing should include typecheck');
      assert.strictEqual(result.validation.passed.length, 5, '5 checks should pass');
    });

    it('6. risk findings include severity and evidence', () => {
      const reportText = 'Added shell execution for running commands.';
      const risks = scanRisks(reportText);

      assert.ok(risks.length > 0, 'should detect risks');
      const risk = risks[0];
      assert.ok(risk.severity, 'should have severity');
      assert.ok(risk.evidence, 'should have evidence');
      assert.ok(risk.explanation, 'should have explanation in P0.2');
      assert.strictEqual(risk.severity, 'severe');
      assert.strictEqual(risk.category, 'SHELL_EXECUTION');

      // Verify explanation is meaningful
      assert.ok(risk.explanation!.length > 20, 'explanation should be descriptive');
    });

    it('7. ReviewResult JSON output includes the new P0.2 fields', () => {
      const checks = allPassChecks();
      const validation = makeValidation();
      const scope = makeScope();
      const risks: RiskFinding[] = [];
      const missingEvidence: string[] = [];

      const packet = buildCommitPacket(
        '/test/repo', 'VALIDATION_PASSED_REVIEW_REQUIRED', checks, risks, missingEvidence,
        'AGREE', ['src/index.ts'], validation, scope
      );

      const result = buildReviewResult(
        '/test/repo', 'VALIDATION_PASSED_REVIEW_REQUIRED', checks, 'AGREE',
        ['src/index.ts'], risks, missingEvidence, packet
      );

      // New P0.2 top-level fields
      assert.ok(result.validation, 'should have validation field');
      assert.ok(result.scope, 'should have scope field');
      assert.ok(result.commitReadinessSummary, 'should have commitReadinessSummary field');

      // Validation structure
      assert.ok(Array.isArray(result.validation.detected));
      assert.ok(Array.isArray(result.validation.passed));
      assert.ok(Array.isArray(result.validation.failed));
      assert.ok(Array.isArray(result.validation.missing));

      // Scope structure
      assert.ok(typeof result.scope.message === 'string');
      assert.ok(typeof result.scope.match === 'boolean');

      // Commit readiness summary structure
      assert.ok(typeof result.commitReadinessSummary.text === 'string');
      assert.ok(result.commitReadinessSummary.fields);

      // Existing fields still present (backward compatibility)
      assert.ok(result.verdict);
      assert.ok(result.checks);
      assert.ok(result.changedFiles);
      assert.ok(result.risks);
      assert.ok(result.commitPacket);
    });

    it('8. verdict engine returns advisory-only verdict types', () => {
      const checks = allPassChecks();
      const report = parseReport('All tests passed. npm run build passed. npm run typecheck passed.');
      const risks: RiskFinding[] = [];

      const result = computeVerdict(checks, report, risks, 'add auth');

      // Verdict type must still be valid
      const validVerdicts = [
        'BLOCKED_UNSAFE_CHANGE',
        'INSUFFICIENT_EVIDENCE',
        'VALIDATION_PASSED_REVIEW_REQUIRED',
        'NO_CHANGES_TO_REVIEW',
      ];
      assert.ok(validVerdicts.includes(result.verdict), 'verdict must be a known type');
      assert.ok(!result.verdict.includes('SAFE_TO_COMMIT'));

      // NEW: should now also return validation and scope
      assert.ok(result.validation, 'should have validation in P0.2');
      assert.ok(result.scope, 'should have scope in P0.2');
    });
  });
});
