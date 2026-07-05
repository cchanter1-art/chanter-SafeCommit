import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import type { CommandResult, CheckResult } from './types.js';

export const REVIEW_COMMANDS = [
  'git status --short',
  'git ls-files --others --exclude-standard',
  'git diff --cached --name-status',
  'git diff --name-status',
  'git diff --cached --stat',
  'git diff --stat',
  'git diff --cached --check',
  'git diff --check',
] as const;

/** P1.0: additional metadata commands for one-command review */
export const P1_META_COMMANDS = [
  'git branch --show-current',
  'git rev-parse HEAD',
  'git diff --name-only',
  'git diff',
  'git diff --cached',
] as const;

/** All read-only git commands (review + meta) */
export const ALL_READONLY_COMMANDS = [
  ...REVIEW_COMMANDS,
  ...P1_META_COMMANDS,
] as const;

export type ReadOnlyCommand = (typeof ALL_READONLY_COMMANDS)[number];

export const ADVISORY_VALIDATION_COMMANDS = [
  'npm run typecheck',
  'npm test',
  'npm run build',
] as const;

export const ALLOWED_COMMANDS = [
  ...REVIEW_COMMANDS,
  ...ADVISORY_VALIDATION_COMMANDS,
] as const;

export type AllowedCommand = (typeof ALLOWED_COMMANDS)[number];

const isWin = process.platform === 'win32';

function resolveNpmCliPath(): string | undefined {
  try {
    const npmCli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (existsSync(npmCli)) {
      return npmCli;
    }
  } catch {
    // ignore
  }
  return undefined;
}

let _npmCliPath: string | undefined | null = null;
function getNpmCliPath(): string | undefined {
  if (_npmCliPath === null) {
    _npmCliPath = resolveNpmCliPath();
  }
  return _npmCliPath;
}

function parseCommand(cmd: AllowedCommand | ReadOnlyCommand): { program: string; args: string[] } {
  if (cmd.startsWith('npm ')) {
    const npmCli = getNpmCliPath();
    const rest = cmd.slice(4);

    if (rest === 'test') {
      return npmCli
        ? { program: process.execPath, args: [npmCli, 'test'] }
        : { program: isWin ? 'npm.cmd' : 'npm', args: ['test'] };
    }

    return npmCli
      ? { program: process.execPath, args: [npmCli, ...rest.split(' ')] }
      : { program: isWin ? 'npm.cmd' : 'npm', args: rest.split(' ') };
  }

  const parts = cmd.split(' ');
  return { program: parts[0], args: parts.slice(1) };
}

export async function validateRepo(repoPath: string): Promise<{ valid: boolean; error?: string }> {
  try {
    const stats = await fs.stat(repoPath);
    if (!stats.isDirectory()) {
      return { valid: false, error: `Path is not a directory: ${repoPath}` };
    }
  } catch {
    return { valid: false, error: `Path does not exist: ${repoPath}` };
  }

  try {
    const gitDir = join(repoPath, '.git');
    const gitStats = await fs.stat(gitDir);
    if (!gitStats.isDirectory()) {
      return { valid: false, error: `No .git directory found in: ${repoPath}` };
    }
  } catch {
    return { valid: false, error: `No .git directory found in: ${repoPath}` };
  }

  return { valid: true };
}

export async function runCommand(
  command: AllowedCommand | ReadOnlyCommand,
  repoPath: string,
  timeoutMs = 120000
): Promise<CommandResult> {
  const { program, args } = parseCommand(command);
  const start = Date.now();

  return new Promise((resolve) => {
    const child = spawn(program, args, {
      cwd: repoPath,
      shell: false,
      env: { ...process.env, CI: 'true', NODE_ENV: 'test' },
    });

    let stdout = '';
    let stderr = '';
    let killed = false;

    const timer = setTimeout(() => {
      killed = true;
      child.kill('SIGTERM');
      setTimeout(() => {
        if (!child.killed) child.kill('SIGKILL');
      }, 5000);
    }, timeoutMs);

    child.stdout?.on('data', (data: Buffer) => {
      stdout += data.toString('utf-8');
    });

    child.stderr?.on('data', (data: Buffer) => {
      stderr += data.toString('utf-8');
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({
        command,
        stdout,
        stderr,
        exitCode: -1,
        durationMs: Date.now() - start,
        error: err.message,
      });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      const durationMs = Date.now() - start;
      if (killed && code === null) {
        resolve({
          command,
          stdout,
          stderr,
          exitCode: -1,
          durationMs,
          error: `Command timed out after ${timeoutMs}ms`,
        });
      } else {
        resolve({
          command,
          stdout,
          stderr,
          exitCode: code ?? -1,
          durationMs,
        });
      }
    });
  });
}

export async function runAllCommands(
  repoPath: string,
  options: { runValidation?: boolean } = {}
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const commands: readonly AllowedCommand[] = options.runValidation
    ? ALLOWED_COMMANDS
    : REVIEW_COMMANDS;

  for (const cmd of commands) {
    const result = await runCommand(cmd, repoPath);
    const status = determineStatus(cmd, result);
    results.push({
      command: cmd,
      success: status === 'PASS' || status === 'INFO',
      status,
      details: formatDetails(result),
      stdout: result.stdout,
      stderr: result.stderr,
    });
  }

  return results;
}

/**
 * P1.0: Run the full read-only review command set (git review + metadata).
 * Does NOT run npm validation commands.
 */
export async function runP1ReadOnlyCommands(repoPath: string): Promise<{
  statusShort: CommandResult;
  untracked: CommandResult;
  cachedNameStatus: CommandResult;
  nameStatus: CommandResult;
  cachedStat: CommandResult;
  stat: CommandResult;
  cachedCheck: CommandResult;
  diffCheck: CommandResult;
  branch: CommandResult;
  head: CommandResult;
  nameOnly: CommandResult;
  fullDiff: CommandResult;
  fullDiffCached: CommandResult;
}> {
  const [
    statusShort, untracked, cachedNameStatus, nameStatus,
    cachedStat, stat, cachedCheck, diffCheck,
    branch, head, nameOnly,
    fullDiff, fullDiffCached,
  ] = await Promise.all([
    runCommand('git status --short', repoPath),
    runCommand('git ls-files --others --exclude-standard', repoPath),
    runCommand('git diff --cached --name-status', repoPath),
    runCommand('git diff --name-status', repoPath),
    runCommand('git diff --cached --stat', repoPath),
    runCommand('git diff --stat', repoPath),
    runCommand('git diff --cached --check', repoPath),
    runCommand('git diff --check', repoPath),
    runCommand('git branch --show-current', repoPath),
    runCommand('git rev-parse HEAD', repoPath),
    runCommand('git diff --name-only', repoPath),
    runCommand('git diff', repoPath),
    runCommand('git diff --cached', repoPath),
  ]);

  return {
    statusShort, untracked, cachedNameStatus, nameStatus,
    cachedStat, stat, cachedCheck, diffCheck,
    branch, head, nameOnly,
    fullDiff, fullDiffCached,
  };
}

function determineStatus(cmd: AllowedCommand | ReadOnlyCommand, result: CommandResult): CheckResult['status'] {
  if (result.error) return 'ERROR';

  // Git read-only info commands
  if (cmd === 'git status --short' ||
      cmd === 'git ls-files --others --exclude-standard' ||
      cmd === 'git diff --cached --name-status' ||
      cmd === 'git diff --name-status' ||
      cmd === 'git diff --cached --stat' ||
      cmd === 'git diff --stat' ||
      cmd === 'git diff --name-only' ||
      cmd === 'git branch --show-current' ||
      cmd === 'git rev-parse HEAD') {
    return result.exitCode === 0 ? 'INFO' : 'FAIL';
  }

  // Git check commands
  if (cmd === 'git diff --cached --check' || cmd === 'git diff --check') {
    return result.exitCode === 0 ? 'PASS' : 'FAIL';
  }

  // npm commands
  if (cmd === 'npm run typecheck' || cmd === 'npm test' || cmd === 'npm run build') {
    if (result.exitCode !== 0) {
      const combined = (result.stdout + result.stderr).toLowerCase();
      if (combined.includes('missing script')) return 'MISSING';
      return 'FAIL';
    }
    return 'PASS';
  }

  return 'UNKNOWN';
}

function formatDetails(result: CommandResult): string {
  const parts: string[] = [];
  parts.push(`exitCode=${result.exitCode}`);
  parts.push(`duration=${result.durationMs}ms`);
  if (result.error) parts.push(`error=${result.error}`);
  const out = result.stdout.trim();
  const err = result.stderr.trim();
  if (out) parts.push(`stdout=${out.slice(0, 500)}${out.length > 500 ? '...' : ''}`);
  if (err) parts.push(`stderr=${err.slice(0, 500)}${err.length > 500 ? '...' : ''}`);
  return parts.join('; ');
}

/**
 * Check if a command string is in the allowed read-only list.
 */
export function isAllowedReadOnly(command: string): boolean {
  return ALL_READONLY_COMMANDS.includes(command as ReadOnlyCommand);
}
