import type { ChangeSummary, CheckResult } from './types.js';

function checkStdout(check: CheckResult | undefined): string {
  if (!check) return '';
  if (check.stdout !== undefined) return check.stdout;

  // Backward-compatible fallback for older fixtures and callers.
  const start = check.details.indexOf('stdout=');
  if (start < 0) return '';
  const valueStart = start + 'stdout='.length;
  const stderrStart = check.details.indexOf('; stderr=', valueStart);
  return check.details.slice(valueStart, stderrStart >= 0 ? stderrStart : undefined).replace(/\r?\n$/, '');
}

function normalizePath(path: string): string {
  return path
    .trim()
    .replace(/^"|"$/g, '')
    .replace(/^\.\//, '')
    .replace(/\\/g, '/');
}

function filesFromNameStatus(check: CheckResult | undefined): string[] {
  const files: string[] = [];

  for (const line of checkStdout(check).split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    if (parts.length < 2) continue;
    for (const rawPath of parts.slice(1)) {
      const path = normalizePath(rawPath);
      if (path) files.push(path);
    }
  }

  return files;
}

function filesFromPlainList(check: CheckResult | undefined): string[] {
  return checkStdout(check)
    .split(/\r?\n/)
    .map(normalizePath)
    .filter(Boolean);
}

function filesFromStatus(check: CheckResult | undefined, column: 'staged' | 'unstaged' | 'untracked'): string[] {
  const files: string[] = [];

  for (const line of checkStdout(check).split(/\r?\n/)) {
    if (line.length < 4) continue;
    const code = line.slice(0, 2);
    if (column === 'untracked' && code !== '??') continue;
    if (column === 'staged' && (code === '??' || code[0] === ' ')) continue;
    if (column === 'unstaged' && (code === '??' || code[1] === ' ')) continue;

    let path = line.slice(3).trim();
    if (path.includes(' -> ')) path = path.split(' -> ').pop() ?? path;
    path = normalizePath(path);
    if (path) files.push(path);
  }

  return files;
}

function unique(files: string[]): string[] {
  return [...new Set(files)];
}

function isProtectedPath(path: string): boolean {
  const normalized = path.toLowerCase();
  const name = normalized.split('/').pop() ?? normalized;
  return (
    name === '.env' ||
    name.startsWith('.env.') ||
    normalized.startsWith('.git/') ||
    /(^|\/)(secrets?|credentials?)(\/|$)/.test(normalized) ||
    /\.(?:pem|key|p12|pfx)$/.test(normalized)
  );
}

function isGeneratedPath(path: string): boolean {
  const normalized = path.toLowerCase();
  return (
    /(^|\/)(?:node_modules|dist|build|coverage|out|\.next|\.cache|tmp|temp)(\/|$)/.test(normalized) ||
    /\.(?:log|tmp|cache)$/.test(normalized)
  );
}

/** Build complete staged, unstaged, and untracked path evidence from raw command output. */
export function extractChangeSummary(checks: CheckResult[]): ChangeSummary {
  const status = checks.find((check) => check.command === 'git status --short');
  const untrackedList = checks.find((check) => check.command === 'git ls-files --others --exclude-standard');
  const cachedNameStatus = checks.find((check) => check.command === 'git diff --cached --name-status');
  const unstagedNameStatus = checks.find((check) => check.command === 'git diff --name-status');

  const staged = unique([
    ...filesFromNameStatus(cachedNameStatus),
    ...(cachedNameStatus ? [] : filesFromStatus(status, 'staged')),
  ]);
  const unstaged = unique([
    ...filesFromNameStatus(unstagedNameStatus),
    ...(unstagedNameStatus ? [] : filesFromStatus(status, 'unstaged')),
  ]);
  const untracked = unique(
    untrackedList ? filesFromPlainList(untrackedList) : filesFromStatus(status, 'untracked')
  );
  const all = unique([...staged, ...unstaged, ...untracked]);

  return {
    staged,
    unstaged,
    untracked,
    all,
    protected: all.filter(isProtectedPath),
    generated: all.filter(isGeneratedPath),
  };
}

export function extractChangedFiles(checks: CheckResult[]): string[] {
  return extractChangeSummary(checks).all;
}
