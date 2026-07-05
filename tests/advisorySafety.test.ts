import { describe, it } from 'node:test';
import assert from 'node:assert';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { review } from '../src/index.js';
import { buildCommitPacket } from '../src/commitPacket.js';
import { extractChangeSummary } from '../src/changedFiles.js';
import { parseReport } from '../src/reportParser.js';
import { computeVerdict } from '../src/verdictEngine.js';
import type { CheckResult } from '../src/types.js';

function check(
  command: string,
  status: CheckResult['status'],
  stdout = ''
): CheckResult {
  return {
    command,
    status,
    success: status === 'PASS' || status === 'INFO',
    details: `exitCode=0; stdout=${stdout.slice(0, 20)}`,
    stdout,
    stderr: '',
  };
}

function checksFor(input: {
  status?: string;
  staged?: string;
  unstaged?: string;
  validation?: boolean;
} = {}): CheckResult[] {
  const checks: CheckResult[] = [
    check('git status --short', 'INFO', input.status ?? ' M src/index.ts'),
    check('git diff --cached --name-status', 'INFO', input.staged ?? ''),
    check('git diff --name-status', 'INFO', input.unstaged ?? 'M\tsrc/index.ts'),
    check('git diff --cached --stat', 'INFO'),
    check('git diff --stat', 'INFO'),
    check('git diff --cached --check', 'PASS'),
    check('git diff --check', 'PASS'),
  ];

  if (input.validation !== false) {
    checks.push(
      check('npm run typecheck', 'PASS'),
      check('npm test', 'PASS'),
      check('npm run build', 'PASS')
    );
  }

  return checks;
}

const report = parseReport(`
Scope: advisory hardening
Validation evidence:
- npm run typecheck passed with exit code 0
- npm test passed with exit code 0
- npm run build passed with exit code 0
Human inspection: reviewed the diff and output.
`);

function evaluate(checks: CheckResult[]) {
  return computeVerdict(checks, report, [], 'advisory hardening');
}

describe('P0 advisory-only safety', () => {
  it('.env and protected paths never produce commit approval', () => {
    for (const path of ['.env', 'config/credentials/api.pem']) {
      const checks = checksFor({ status: ` M ${path}`, unstaged: `M\t${path}` });
      const evaluation = evaluate(checks);
      const packet = buildCommitPacket(
        '/test/repo', evaluation.verdict, checks, [], evaluation.missingEvidence,
        evaluation.reportConsistency, [path], evaluation.validation, evaluation.scope,
        evaluation.evidenceConfidence, evaluation.blockers, evaluation.warnings
      );

      assert.strictEqual(evaluation.verdict, 'BLOCKED_UNSAFE_CHANGE');
      assert.strictEqual(packet.commitApproval, 'NOT_GRANTED');
      assert.strictEqual(packet.commitRecommendation, 'NO');
    }
  });

  it('generated artifacts are blocked using complete raw file evidence', () => {
    const filler = Array.from({ length: 80 }, (_, index) => `?? src/file-${index}.ts`).join('\n');
    const status = `${filler}\n?? dist/output.js`;
    const checks = checksFor({ status, unstaged: '' });
    const evaluation = evaluate(checks);

    assert.strictEqual(evaluation.verdict, 'BLOCKED_UNSAFE_CHANGE');
    assert.ok(evaluation.blockers.some((blocker) => blocker.includes('dist/output.js')));
  });

  it('keeps staged-only and unstaged changes separate', () => {
    const changes = extractChangeSummary(checksFor({
      status: 'M  src/staged.ts\n M src/unstaged.ts',
      staged: 'M\tsrc/staged.ts',
      unstaged: 'M\tsrc/unstaged.ts',
    }));

    assert.deepStrictEqual(changes.staged, ['src/staged.ts']);
    assert.deepStrictEqual(changes.unstaged, ['src/unstaged.ts']);
    assert.deepStrictEqual(changes.all, ['src/staged.ts', 'src/unstaged.ts']);
  });

  it('dirty tracked changes with passing validation still require review', () => {
    const checks = checksFor();
    const evaluation = evaluate(checks);
    const packet = buildCommitPacket(
      '/test/repo', evaluation.verdict, checks, [], evaluation.missingEvidence,
      evaluation.reportConsistency, ['src/index.ts'], evaluation.validation, evaluation.scope,
      evaluation.evidenceConfidence, evaluation.blockers, evaluation.warnings
    );

    assert.strictEqual(evaluation.verdict, 'VALIDATION_PASSED_REVIEW_REQUIRED');
    assert.strictEqual(packet.humanInspectionRequired, true);
    assert.strictEqual(packet.commitApproval, 'NOT_GRANTED');
    assert.strictEqual(packet.commitRecommendation, 'NO');
  });

  it('empty diff returns NO_CHANGES_TO_REVIEW and never approval', () => {
    const checks = checksFor({ status: '', staged: '', unstaged: '' });
    const evaluation = evaluate(checks);
    const packet = buildCommitPacket(
      '/test/repo', evaluation.verdict, checks, [], evaluation.missingEvidence,
      evaluation.reportConsistency, [], evaluation.validation, evaluation.scope,
      evaluation.evidenceConfidence, evaluation.blockers, evaluation.warnings
    );

    assert.strictEqual(evaluation.verdict, 'NO_CHANGES_TO_REVIEW');
    assert.strictEqual(packet.commitApproval, 'NOT_GRANTED');
  });

  it('default review does not mutate workspace files or run package scripts', async () => {
    const repo = await mkdtemp(join(tmpdir(), 'safecommit-advisory-'));
    try {
      execFileSync('git', ['init'], { cwd: repo });
      const target = join(repo, 'example.txt');
      await writeFile(target, 'unchanged\n');
      const beforeNames = (await readdir(repo)).filter((name) => name !== '.git').sort();
      const beforeContent = await readFile(target, 'utf8');
      const beforeStatus = execFileSync('git', ['status', '--short'], { cwd: repo, encoding: 'utf8' });

      const result = await review({ repo, reportText: 'Scope: advisory hardening' });

      const afterNames = (await readdir(repo)).filter((name) => name !== '.git').sort();
      const afterContent = await readFile(target, 'utf8');
      const afterStatus = execFileSync('git', ['status', '--short'], { cwd: repo, encoding: 'utf8' });
      assert.deepStrictEqual(afterNames, beforeNames);
      assert.strictEqual(afterContent, beforeContent);
      assert.strictEqual(afterStatus, beforeStatus);
      assert.ok(!result.checks.some((resultCheck) => resultCheck.command.startsWith('npm ')));
      assert.strictEqual(result.commitApproval, 'NOT_GRANTED');

      const outputPath = join(repo, 'review-result.json');
      await assert.rejects(
        review({ repo, reportText: 'Scope: advisory hardening', output: outputPath }),
        /File output is disabled/
      );
      await assert.rejects(readFile(outputPath, 'utf8'));
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });
});
