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

/**
 * Resolve npm CLI script path so we can spawn it via `node <script>`
 * instead of `npm.cmd` (avoids EINVAL on Windows Node 20+ with shell:false).
 */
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

function parseCommand(cmd: AllowedCommand): { program: string; args: string[] } {
  // On Windows, npm must be spawned as "node <npm-cli.js>" (not "npm.cmd")
  // to avoid EINVAL with shell:false on Node 20+.
  if (cmd.startsWith('npm ')) {
    const npmCli = getNpmCliPath();
    const rest = cmd.slice(4); // after "npm "

    // Handle "npm test" specially - it's a direct npm subcommand, not "npm run test"
    if (rest === 'test') {
      return npmCli
        ? { program: process.execPath, args: [npmCli, 'test'] }
        : { program: isWin ? 'npm.cmd' : 'npm', args: ['test'] };
    }

    // "npm run typecheck" => node <npm-cli> run typecheck
    // "npm run build"     => node <npm-cli> run build
    return npmCli
      ? { program: process.execPath, args: [npmCli, ...rest.split(' ')] }
      : { program: isWin ? 'npm.cmd' : 'npm', args: rest.split(' ') };
  }

  // Git commands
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
  command: AllowedCommand,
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
      // Force kill after grace period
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

function determineStatus(cmd: AllowedCommand, result: CommandResult): CheckResult['status'] {
  if (result.error) return 'ERROR';

  switch (cmd) {
    case 'git status --short':
    case 'git ls-files --others --exclude-standard':
    case 'git diff --cached --name-status':
    case 'git diff --name-status':
    case 'git diff --cached --stat':
    case 'git diff --stat':
      return result.exitCode === 0 ? 'INFO' : 'FAIL';
    case 'git diff --cached --check':
    case 'git diff --check':
      // git diff --check exits 0 if no whitespace errors, non-zero if errors found
      return result.exitCode === 0 ? 'PASS' : 'FAIL';
    case 'npm run typecheck':
      if (result.exitCode !== 0) {
        const combined = (result.stdout + result.stderr).toLowerCase();
        if (combined.includes('missing script')) return 'MISSING';
        return 'FAIL';
      }
      return 'PASS';
    case 'npm test':
      if (result.exitCode !== 0) {
        const combined = (result.stdout + result.stderr).toLowerCase();
        if (combined.includes('missing script')) return 'MISSING';
        return 'FAIL';
      }
      return 'PASS';
    case 'npm run build':
      if (result.exitCode !== 0) {
        const combined = (result.stdout + result.stderr).toLowerCase();
        if (combined.includes('missing script')) return 'MISSING';
        return 'FAIL';
      }
      return 'PASS';
    default:
      return 'UNKNOWN';
  }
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
