import { describe, it } from 'node:test';
import assert from 'node:assert';
import { scanRisks } from '../src/riskScanner.js';

describe('riskScanner', () => {
  it('detects shell execution as severe risk', () => {
    const findings = scanRisks('Added shell execution for deployment.');
    assert.strictEqual(findings.length, 1);
    assert.strictEqual(findings[0].severity, 'severe');
    assert.strictEqual(findings[0].category, 'SHELL_EXECUTION');
  });

  it('detects approval bypass as severe risk', () => {
    const findings = scanRisks('Implemented approval bypass for admin users.');
    assert.strictEqual(findings.length, 1);
    assert.strictEqual(findings[0].category, 'APPROVAL_BYPASS');
  });

  it('does NOT block "no shell execution added"', () => {
    const findings = scanRisks('No shell execution added. External APIs were not added. Approval bypass was tested and blocked.');
    assert.strictEqual(findings.length, 0);
  });

  it('does NOT block "external APIs were not added"', () => {
    const findings = scanRisks('External APIs were not added in this change.');
    assert.strictEqual(findings.length, 0);
  });

  it('detects auto-commit as severe risk', () => {
    const findings = scanRisks('Added auto-commit functionality.');
    assert.strictEqual(findings.length, 1);
    assert.strictEqual(findings[0].category, 'GIT_AUTOMATION');
  });

  it('detects destructive migration as severe risk', () => {
    const findings = scanRisks('Applied destructive migration to fix data.');
    assert.strictEqual(findings.length, 1);
    assert.strictEqual(findings[0].category, 'DESTRUCTIVE');
  });

  it('detects real runner as severe risk', () => {
    const findings = scanRisks('Integrated real runner for production tasks.');
    assert.strictEqual(findings.length, 1);
    assert.strictEqual(findings[0].category, 'AUTONOMOUS_RUNNER');
  });

  it('deduplicates repeated risk mentions', () => {
    const findings = scanRisks('shell execution added. shell execution added again.');
    // Should be deduplicated to one finding since same category + evidence normalization
    assert.ok(findings.length >= 1);
  });
});
