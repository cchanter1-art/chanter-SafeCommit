import { describe, it } from 'node:test';
import assert from 'node:assert';
import { parseReport } from '../src/reportParser.js';

describe('reportParser', () => {
  it('detects tests passed claim', () => {
    const report = parseReport('All tests passed successfully.');
    assert.strictEqual(report.mentionsTestsPassed, true);
    assert.strictEqual(report.mentionsBuildPassed, false);
  });

  it('detects build passed claim', () => {
    const report = parseReport('npm run build completed with no errors.');
    assert.strictEqual(report.mentionsBuildPassed, true);
  });

  it('detects typecheck passed claim', () => {
    const report = parseReport('Typecheck passed cleanly.');
    assert.strictEqual(report.mentionsTypecheckPassed, true);
  });

  it('marks report as vague when short and non-specific', () => {
    const report = parseReport('Done some stuff.');
    assert.strictEqual(report.isVague, true);
  });

  it('does not mark detailed report as vague', () => {
    const report = parseReport('All tests passed. Build succeeded. src/index.ts was modified. Added user login feature.');
    assert.strictEqual(report.isVague, false);
  });

  it('extracts scope description', () => {
    const report = parseReport('Scope: add user authentication module');
    assert.strictEqual(report.mentionsScope, true);
    assert.strictEqual(report.scopeDescription, 'add user authentication module');
  });

  it('handles test failure mention', () => {
    const report = parseReport('Tests failed on login component.');
    assert.strictEqual(report.mentionsTestsPassed, false);
  });

  it('extracts P0.3 validation, file scope, human inspection, and commit claims', () => {
    const report = parseReport(`
Scope: evidence hardening
Files changed:
- src/index.ts
npm test passed with exit code 0.
Human inspection: reviewed the diff.
Safe to commit.
`);

    assert.deepStrictEqual(report.reportedFiles, ['src/index.ts']);
    assert.strictEqual(report.hasExplicitFileScope, true);
    assert.strictEqual(report.hasValidationEvidence, true);
    assert.strictEqual(report.hasSpecificValidationEvidence, true);
    assert.strictEqual(report.hasCompleteValidationEvidence, false);
    assert.strictEqual(report.mentionsHumanInspection, true);
    assert.strictEqual(report.commitRecommendationClaim, 'YES');
  });
});
