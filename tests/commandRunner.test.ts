import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
import { validateRepo, runCommand, ALLOWED_COMMANDS } from '../src/commandRunner.js';

const TMP_DIR = join(process.cwd(), 'tmp-test-repo');

describe('commandRunner', () => {
  before(async () => {
    await rm(TMP_DIR, { recursive: true, force: true });
    await mkdir(TMP_DIR, { recursive: true });
    execSync('git init', { cwd: TMP_DIR });
    execSync('git config user.email "test@test.com"', { cwd: TMP_DIR });
    execSync('git config user.name "Test"', { cwd: TMP_DIR });
    await writeFile(join(TMP_DIR, 'README.md'), '# Test\n');
    execSync('git add .', { cwd: TMP_DIR });
    execSync('git commit -m "init"', { cwd: TMP_DIR });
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
      'git diff --stat',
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
});
