import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execSync } from 'node:child_process';
import {
  validateRepo,
  runCommand,
  runAllCommands,
  ALLOWED_COMMANDS,
  REVIEW_COMMANDS,
} from '../src/commandRunner.js';

let TMP_DIR = '';

describe('commandRunner', () => {
  before(async () => {
    TMP_DIR = await mkdtemp(join(tmpdir(), 'safecommit-test-'));
    execSync('git init', { cwd: TMP_DIR });
    await writeFile(join(TMP_DIR, 'README.md'), '# Test\n');
  });

  after(async () => {
    await rm(TMP_DIR, { recursive: true, force: true });
  });

  it('validates existing git repo', async () => {
    const result = await validateRepo(TMP_DIR);
    assert.strictEqual(result.valid, true);
  });

  it('rejects non-existent path', async () => {
    const result = await validateRepo('/nonexistent/path/12345');
    assert.strictEqual(result.valid, false);
    assert.ok(result.error?.includes('does not exist'));
  });

  it('rejects path without .git', async () => {
    const noGitDir = join(process.cwd(), 'tmp-no-git');
    await mkdir(noGitDir, { recursive: true });
    const result = await validateRepo(noGitDir);
    assert.strictEqual(result.valid, false);
    assert.ok(result.error?.includes('.git'));
    await rm(noGitDir, { recursive: true, force: true });
  });

  it('runs git status --short successfully', async () => {
    const result = await runCommand('git status --short', TMP_DIR);
    assert.strictEqual(result.exitCode, 0);
    assert.ok(typeof result.durationMs === 'number');
  });

  it('runs git diff --stat successfully', async () => {
    const result = await runCommand('git diff --stat', TMP_DIR);
    assert.strictEqual(result.exitCode, 0);
  });

  it('runs git diff --check successfully', async () => {
    const result = await runCommand('git diff --check', TMP_DIR);
    assert.strictEqual(result.exitCode, 0);
  });

  it('whitelist contains only allowed commands', () => {
    assert.deepStrictEqual(ALLOWED_COMMANDS, [
      'git status --short',
      'git ls-files --others --exclude-standard',
      'git diff --cached --name-status',
      'git diff --name-status',
      'git diff --cached --stat',
      'git diff --stat',
      'git diff --cached --check',
      'git diff --check',
      'npm run typecheck',
      'npm test',
      'npm run build',
    ]);
  });

  it('runCommand captures stdout and stderr', async () => {
    const result = await runCommand('git status --short', TMP_DIR);
    assert.ok(typeof result.stdout === 'string');
    assert.ok(typeof result.stderr === 'string');
  });

  it('default review inspects staged and unstaged evidence without package scripts', async () => {
    execSync('git add README.md', { cwd: TMP_DIR });
    await writeFile(join(TMP_DIR, 'README.md'), '# Test\nChanged after staging\n');

    const results = await runAllCommands(TMP_DIR);
    assert.deepStrictEqual(results.map((result) => result.command), [...REVIEW_COMMANDS]);
    assert.ok(results.find((result) => result.command === 'git diff --cached --name-status')?.stdout?.includes('README.md'));
    assert.ok(results.find((result) => result.command === 'git diff --name-status')?.stdout?.includes('README.md'));
    assert.ok(!results.some((result) => result.command.startsWith('npm ')));
  });
});
