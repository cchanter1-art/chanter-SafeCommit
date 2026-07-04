import type { CheckResult } from './types.js';

function detailStdout(check: CheckResult | undefined): string {
  if (!check) return '';
  const start = check.details.indexOf('stdout=');
  if (start < 0) return '';

  const valueStart = start + 'stdout='.length;
  const stderrStart = check.details.indexOf('; stderr=', valueStart);
  return check.details.slice(valueStart, stderrStart >= 0 ? stderrStart : undefined).trim();
}

function normalizePath(path: string): string {
  return path
    .trim()
    .replace(/^"|"$/g, '')
    .replace(/^\.\//, '')
    .replace(/\\/g, '/');
}

function filesFromStatus(check: CheckResult | undefined): string[] {
  const files: string[] = [];

  for (const line of detailStdout(check).split(/\r?\n/)) {
    const match = line.trim().match(/^(?:[MADRCU?!]{2}|[MADRCU?!])\s+(.+)$/);
    if (!match) continue;
    let path = match[1].trim();
    if (path.includes(' -> ')) path = path.split(' -> ').pop() ?? path;
    path = normalizePath(path);
    if (path) files.push(path);
  }

  return files;
}

function filesFromDiffStat(check: CheckResult | undefined): string[] {
  const files: string[] = [];

  for (const line of detailStdout(check).split(/\r?\n/)) {
    const match = line.trim().match(/^([^|]+)\s*\|/);
    if (!match) continue;
    const path = normalizePath(match[1]);
    if (path && !path.includes('...')) files.push(path);
  }

  return files;
}

/** Return every visible changed path, preferring git status because it includes untracked files. */
export function extractChangedFiles(checks: CheckResult[]): string[] {
  const statusFiles = filesFromStatus(checks.find((check) => check.command === 'git status --short'));
  const diffFiles = filesFromDiffStat(checks.find((check) => check.command === 'git diff --stat'));
  return [...new Set([...statusFiles, ...diffFiles])];
}
