import { spawn } from 'node:child_process';
import type { P1ValidationResult } from './p1types.js';

const MAX_OUTPUT_LENGTH = 2000;

function cap(s: string): string {
  if (s.length <= MAX_OUTPUT_LENGTH) return s;
  return s.slice(0, MAX_OUTPUT_LENGTH) + `\n... [truncated, ${s.length - MAX_OUTPUT_LENGTH} more bytes]`;
}

/**
 * Run a single npm script command (e.g. "npm test") in the target repo.
 * Timeout: 120s. Output capped at 2000 chars.
 */
function runValidationCommand(command: string, repoPath: string, timeoutMs = 120000): Promise<P1ValidationResult> {
  const isWin = process.platform === 'win32';
  const npmCmd = command.startsWith('npm ') ? command.slice(4) : command;

  return new Promise((resolve) => {
    const start = Date.now();
    const args = npmCmd.split(' ');
    const program = isWin ? 'npm.cmd' : 'npm';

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
        passed: false,
        exitCode: -1,
        stdout: cap(stdout),
        stderr: cap(stderr),
        durationMs: Date.now() - start,
        error: err.message,
        status: 'ERROR',
      });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      const exitCode = code ?? -1;
      const durationMs = Date.now() - start;

      if (killed && code === null) {
        resolve({
          command,
          passed: false,
          exitCode: -1,
          stdout: cap(stdout),
          stderr: cap(stderr),
          durationMs,
          error: `Command timed out after ${timeoutMs}ms`,
          status: 'ERROR',
        });
        return;
      }

      // Check for missing script
      const combined = (stdout + stderr).toLowerCase();
      if (combined.includes('missing script')) {
        resolve({
          command,
          passed: false,
          exitCode,
          stdout: cap(stdout),
          stderr: cap(stderr),
          durationMs,
          status: 'MISSING',
        });
        return;
      }

      const passed = exitCode === 0;
      resolve({
        command,
        passed,
        exitCode,
        stdout: cap(stdout),
        stderr: cap(stderr),
        durationMs,
        status: passed ? 'PASS' : 'FAIL',
      });
    });
  });
}

/**
 * Run configured validation commands from safecommit.config.json.
 */
export async function runValidation(
  commands: string[],
  repoPath: string
): Promise<{
  results: P1ValidationResult[];
  allPassed: boolean;
  hasMissing: boolean;
}> {
  if (commands.length === 0) {
    return { results: [], allPassed: true, hasMissing: false };
  }

  const results: P1ValidationResult[] = [];
  for (const cmd of commands) {
    // Only allow npm run scripts
    if (!cmd.startsWith('npm ') && !cmd.startsWith('npx ')) {
      results.push({
        command: cmd,
        passed: false,
        exitCode: -1,
        stdout: '',
        stderr: `Command not allowed: ${cmd}. Only npm/npx commands are permitted.`,
        durationMs: 0,
        status: 'ERROR',
      });
      continue;
    }

    const result = await runValidationCommand(cmd, repoPath);
    results.push(result);
  }

  const allPassed = results.every((r) => r.status === 'PASS');
  const hasMissing = results.some((r) => r.status === 'MISSING');

  return { results, allPassed, hasMissing };
}
