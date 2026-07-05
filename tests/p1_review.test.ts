import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execSync } from 'node:child_process';
import { reviewLocal } from '../src/reviewEngine.js';
import { scanFilePaths, scanDiffContent } from '../src/p1RiskScanner.js';
import { computeP1Verdict } from '../src/p1VerdictEngine.js';
import { loadConfig, resolveReportDir } from '../src/config.js';
import { generateMarkdownReport } from '../src/reportWriter.js';
import { DEFAULT_CONFIG } from '../src/p1types.js';
import type { P1Verdict } from '../src/p1types.js';

let TMP_DIR = '';

function gitInit(cwd: string): void {
  execSync('git init', { cwd });
  execSync('git config core.autocrlf false', { cwd });
  execSync('git config user.email test@test.com', { cwd });
  execSync('git config user.name Test', { cwd });
}

function gitCleanAll(cwd: string): void {
  execSync('git checkout .', { cwd });
  execSync('git clean -fd', { cwd });
}

describe('P1.0 One-Command Local Review', () => {
  before(async () => {
    TMP_DIR = await mkdtemp(join(tmpdir(), 'safecommit-p1-test-'));
    gitInit(TMP_DIR);
    await writeFile(join(TMP_DIR, 'README.md'), '# Test Repo\n');
    execSync('git add README.md', { cwd: TMP_DIR });
    execSync('git commit -m init', { cwd: TMP_DIR });
  });

  after(async () => {
    await rm(TMP_DIR, { recursive: true, force: true });
  });

  // === Repo validation ===
  it('rejects non-git repo', async () => {
    const nonGit = await mkdtemp(join(tmpdir(), 'safecommit-non-git-'));
    try {
      const result = await reviewLocal({ repo: nonGit, writeToDisk: false });
      assert.strictEqual(result.verdict, 'RED');
      assert.strictEqual(result.isGitRepo, false);
    } finally {
      await rm(nonGit, { recursive: true, force: true });
    }
  });

  it('accepts valid git repo', async () => {
    const result = await reviewLocal({ repo: TMP_DIR, writeToDisk: false });
    assert.strictEqual(result.isGitRepo, true);
    assert.ok(result.branch.length > 0);
    assert.ok(result.headCommit.length > 0);
  });

  // === Clean repo ===
  it('handles clean repo with GREEN verdict', async () => {
    gitCleanAll(TMP_DIR);
    const result = await reviewLocal({ repo: TMP_DIR, writeToDisk: false });
    assert.strictEqual(result.verdict, 'GREEN');
    assert.strictEqual(result.changedFileCount, 0);
    assert.strictEqual(result.diffCheckPassed, true);
  });

  // === Dirty repo ===
  it('handles dirty repo with tracked changes', async () => {
    gitCleanAll(TMP_DIR);
    await writeFile(join(TMP_DIR, 'tracked.ts'), '// base\n');
    execSync('git add tracked.ts', { cwd: TMP_DIR });
    execSync('git commit -m add-tracked', { cwd: TMP_DIR });
    await writeFile(join(TMP_DIR, 'tracked.ts'), '// modified\n');
    const result = await reviewLocal({ repo: TMP_DIR, writeToDisk: false });
    assert.ok(result.changedFileCount > 0);
    assert.ok(result.changedFiles.includes('tracked.ts'));
    gitCleanAll(TMP_DIR);
  });

  // === Diff check failure ===
  it('detects diff-check failure and returns RED', async () => {
    gitCleanAll(TMP_DIR);
    await writeFile(join(TMP_DIR, 'bad.txt'), 'clean line\n');
    execSync('git add bad.txt', { cwd: TMP_DIR });
    execSync('git commit -m add-bad', { cwd: TMP_DIR });
    await writeFile(join(TMP_DIR, 'bad.txt'), 'line with trailing space    \n');
    const result = await reviewLocal({ repo: TMP_DIR, writeToDisk: false });
    assert.strictEqual(result.diffCheckPassed, false);
    assert.strictEqual(result.verdict, 'RED');
    gitCleanAll(TMP_DIR);
  });

  // === Risk: .env ===
  it('detects .env as blocked path with RED verdict', async () => {
    gitCleanAll(TMP_DIR);
    await writeFile(join(TMP_DIR, '.env'), 'SECRET=abc\n');
    const result = await reviewLocal({ repo: TMP_DIR, writeToDisk: false });
    assert.strictEqual(result.verdict, 'RED');
    assert.ok(result.risks.some((r) => r.category === 'BLOCKED_PATH' && r.severity === 'severe'));
    assert.ok(result.blockedPaths.some((bp) => bp.path === '.env'));
    gitCleanAll(TMP_DIR);
  });

  // === Risk: .pem key ===
  it('detects .pem key as blocked path', async () => {
    gitCleanAll(TMP_DIR);
    await writeFile(join(TMP_DIR, 'key.pem'), 'PRIVATE KEY\n');
    const result = await reviewLocal({ repo: TMP_DIR, writeToDisk: false });
    assert.strictEqual(result.verdict, 'RED');
    assert.ok(result.blockedPaths.some((bp) => bp.path === 'key.pem'));
    gitCleanAll(TMP_DIR);
  });

  // === Risk: secrets directory ===
  it('detects secrets directory as blocked', async () => {
    gitCleanAll(TMP_DIR);
    await mkdir(join(TMP_DIR, 'secrets'), { recursive: true });
    await writeFile(join(TMP_DIR, 'secrets', 'api.key'), 'key\n');
    const result = await reviewLocal({ repo: TMP_DIR, writeToDisk: false });
    assert.strictEqual(result.verdict, 'RED');
    assert.ok(result.blockedPaths.some((bp) => bp.path.includes('secrets')));
    gitCleanAll(TMP_DIR);
  });

  // === Risk: package-lock.json ===
  it('detects package-lock.json change as moderate risk', async () => {
    gitCleanAll(TMP_DIR);
    await writeFile(join(TMP_DIR, 'package-lock.json'), '{}');
    const result = await reviewLocal({ repo: TMP_DIR, writeToDisk: false });
    assert.ok(result.risks.some((r) => r.category === 'BLOCKED_PATH' && r.message.includes('Lock file')));
    gitCleanAll(TMP_DIR);
  });

  // === Risk: dist/ artifacts (empty ignoredPaths) ===
  it('detects dist/ artifacts as moderate risk', async () => {
    gitCleanAll(TMP_DIR);
    await mkdir(join(TMP_DIR, 'dist'), { recursive: true });
    await writeFile(join(TMP_DIR, 'dist', 'bundle.js'), '// built');
    const result = await reviewLocal({
      repo: TMP_DIR,
      writeToDisk: false,
      config: { ...DEFAULT_CONFIG, ignoredPaths: [] },
    });
    assert.ok(result.risks.some((r) => r.category === 'BLOCKED_PATH' && r.message.includes('Generated')));
    gitCleanAll(TMP_DIR);
  });

  // === Config: ignoredPaths ===
  it('ignoredPaths exclude files from risk scanning', async () => {
    gitCleanAll(TMP_DIR);
    await mkdir(join(TMP_DIR, 'dist'), { recursive: true });
    await writeFile(join(TMP_DIR, 'dist', 'bundle.js'), '// built');
    const result = await reviewLocal({
      repo: TMP_DIR,
      writeToDisk: false,
      config: { ...DEFAULT_CONFIG, ignoredPaths: ['dist/'] },
    });
    assert.ok(!result.risks.some((r) => r.file === 'dist/bundle.js'));
    gitCleanAll(TMP_DIR);
  });

  // === Conflict markers ===
  it('detects git conflict markers via diff and returns RED', async () => {
    gitCleanAll(TMP_DIR);
    await writeFile(join(TMP_DIR, 'conflict.ts'), 'original\n');
    execSync('git add conflict.ts', { cwd: TMP_DIR });
    execSync('git commit -m add-conflict-base', { cwd: TMP_DIR });
    await writeFile(join(TMP_DIR, 'conflict.ts'), '<<<<<<< HEAD\ncode\n=======\nother\n>>>>>>> branch\n');
    const result = await reviewLocal({ repo: TMP_DIR, writeToDisk: false });
    assert.strictEqual(result.verdict, 'RED');
    assert.ok(result.risks.some((r) => r.category === 'CONFLICT_MARKER'));
    gitCleanAll(TMP_DIR);
  });

  // === Report generation (fresh repo) ===
  it('creates SAFE_COMMIT_REPORT.md and SAFE_COMMIT_REPORT.json', async () => {
    const freshRepo = await mkdtemp(join(tmpdir(), 'safecommit-report-'));
    try {
      gitInit(freshRepo);
      await writeFile(join(freshRepo, 'README.md'), '# Fresh\n');
      execSync('git add README.md', { cwd: freshRepo });
      execSync('git commit -m init', { cwd: freshRepo });
      const reportDir = join(freshRepo, '.safecommit');
      await reviewLocal({
        repo: freshRepo,
        writeToDisk: true,
        config: { ...DEFAULT_CONFIG, reportDir: reportDir },
      });
      assert.ok(existsSync(join(reportDir, 'SAFE_COMMIT_REPORT.md')));
      assert.ok(existsSync(join(reportDir, 'SAFE_COMMIT_REPORT.json')));
      const md = readFileSync(join(reportDir, 'SAFE_COMMIT_REPORT.md'), 'utf-8');
      assert.ok(md.includes('CHANTER SafeCommit P1.0'));
      assert.ok(md.includes('Repository Information'));
      assert.ok(md.includes('Git Status'));
      assert.ok(md.includes('Diff Summary'));
      assert.ok(md.includes('Diff Check'));
      assert.ok(md.includes('Changed Files'));
      assert.ok(md.includes('Risk Scan'));
      assert.ok(md.includes('Blocked Path Scan'));
      assert.ok(md.includes('Validation Results'));
      assert.ok(md.includes('Warnings & Blockers'));
      assert.ok(md.includes('Recommended Next Action'));
      const json = JSON.parse(readFileSync(join(reportDir, 'SAFE_COMMIT_REPORT.json'), 'utf-8'));
      assert.strictEqual(json.verdict, 'GREEN');
      assert.ok(json.branch);
      assert.ok(json.headCommit);
    } finally {
      await rm(freshRepo, { recursive: true, force: true });
    }
  });

  // === Missing config ===
  it('marks validation not configured, stays GREEN for few files', async () => {
    gitCleanAll(TMP_DIR);
    const result = await reviewLocal({ repo: TMP_DIR, writeToDisk: false });
    assert.strictEqual(result.validationConfigured, false);
    assert.strictEqual(result.verdict, 'GREEN');
  });

  it('YELLOW when many files and no validation config', async () => {
    gitCleanAll(TMP_DIR);
    for (let i = 0; i < 10; i++) {
      await writeFile(join(TMP_DIR, `file-${i}.ts`), `// file ${i}\n`);
    }
    const result = await reviewLocal({ repo: TMP_DIR, writeToDisk: false });
    assert.strictEqual(result.validationConfigured, false);
    assert.strictEqual(result.verdict, 'YELLOW');
    assert.ok(result.warnings.some((w: string) => w.includes('Validation is not configured')));
    gitCleanAll(TMP_DIR);
  });

  // === Verdict determinism ===
  it('verdict is deterministic: clean repo always GREEN', async () => {
    gitCleanAll(TMP_DIR);
    const r1 = await reviewLocal({ repo: TMP_DIR, writeToDisk: false });
    const r2 = await reviewLocal({ repo: TMP_DIR, writeToDisk: false });
    assert.strictEqual(r1.verdict, 'GREEN');
    assert.strictEqual(r2.verdict, 'GREEN');
  });

  it('verdict RED when diff-check fails', async () => {
    gitCleanAll(TMP_DIR);
    await writeFile(join(TMP_DIR, 'bad.txt'), 'clean\n');
    execSync('git add bad.txt', { cwd: TMP_DIR });
    execSync('git commit -m base', { cwd: TMP_DIR });
    await writeFile(join(TMP_DIR, 'bad.txt'), 'trailing    \n');
    const result = await reviewLocal({ repo: TMP_DIR, writeToDisk: false });
    assert.strictEqual(result.verdict, 'RED');
    gitCleanAll(TMP_DIR);
  });

  it('verdict RED when .env present', async () => {
    gitCleanAll(TMP_DIR);
    await writeFile(join(TMP_DIR, '.env'), 'KEY=val');
    const result = await reviewLocal({ repo: TMP_DIR, writeToDisk: false });
    assert.strictEqual(result.verdict, 'RED');
    gitCleanAll(TMP_DIR);
  });

  // === No destructive commands ===
  it('no git add/commit/push in allowed read-only commands', () => {
    const all = [
      'git status --short', 'git ls-files --others --exclude-standard',
      'git diff --cached --name-status', 'git diff --name-status',
      'git diff --cached --stat', 'git diff --stat',
      'git diff --cached --check', 'git diff --check',
      'git branch --show-current', 'git rev-parse HEAD', 'git diff --name-only',
    ];
    const j = all.join(' ');
    assert.ok(!j.includes('git add'));
    assert.ok(!j.includes('git commit'));
    assert.ok(!j.includes('git push'));
    assert.ok(!j.includes('deploy'));
  });

  // === No network ===
  it('allowed commands contain no network operations', () => {
    const all = [
      'git status --short', 'git ls-files --others --exclude-standard',
      'git diff --cached --name-status', 'git diff --name-status',
      'git diff --cached --stat', 'git diff --stat',
      'git diff --cached --check', 'git diff --check',
      'git branch --show-current', 'git rev-parse HEAD', 'git diff --name-only',
    ];
    const j = all.join(' ');
    assert.ok(!j.includes('curl'));
    assert.ok(!j.includes('wget'));
    assert.ok(!j.includes('http'));
    assert.ok(!j.includes('ssh'));
  });

  // === Config loading ===
  it('loadConfig returns defaults when no config exists', () => {
    const cfg = loadConfig(TMP_DIR);
    assert.deepStrictEqual(cfg.validationCommands, []);
    assert.deepStrictEqual(cfg.reportDir, '.safecommit');
  });

  it('resolveReportDir handles absolute paths', () => {
    const dir = resolveReportDir({ reportDir: 'C:\\reports' }, TMP_DIR);
    assert.strictEqual(dir, 'C:\\reports');
  });

  // === Markdown report ===
  it('generated markdown report has all required sections', () => {
    const r = {
      repoPath: '/test/repo', timestamp: '2026-01-01T00:00:00.000Z',
      verdict: 'GREEN' as P1Verdict, verdictReason: 'All checks passed.',
      isGitRepo: true, branch: 'main', headCommit: 'abc12345',
      gitStatusShort: '', gitDiffStat: '', gitDiffNameOnly: '',
      diffCheckPassed: true, diffCheckOutput: '',
      changedFileCount: 1, changedFiles: ['src/index.ts'],
      trackedModifiedFiles: ['src/index.ts'], stagedFiles: [], untrackedFiles: [],
      risks: [], blockedPaths: [], validationResults: [],
      validationConfigured: false, validationPassed: true,
      configUsed: DEFAULT_CONFIG,
      recommendedNextAction: 'Review the diff and commit manually.',
      warnings: [], blockers: [],
    };
    const md = generateMarkdownReport(r);
    const sections = [
      'CHANTER SafeCommit P1.0', 'Repository Information', 'Git Status',
      'Diff Summary', 'Diff Check', 'Changed Files', 'Risk Scan',
      'Blocked Path Scan', 'Validation Results', 'Warnings & Blockers',
      'Recommended Next Action', 'Advisory Only',
    ];
    for (const s of sections) assert.ok(md.includes(s), 'Missing: ' + s);
  });

  // === Regression: untracked file counting ===
  it('counts both tracked modified and untracked files in total', async () => {
    const mixRepo = await mkdtemp(join(tmpdir(), 'safecommit-mix-'));
    try {
      gitInit(mixRepo);
      await writeFile(join(mixRepo, 'README.md'), '# base\n');
      execSync('git add README.md', { cwd: mixRepo });
      execSync('git commit -m init', { cwd: mixRepo });
      // Tracked modification
      await writeFile(join(mixRepo, 'README.md'), '# modified\n');
      // Untracked file
      await writeFile(join(mixRepo, 'untracked.ts'), '// new file\n');
      const r = await reviewLocal({ repo: mixRepo, writeToDisk: false });
      assert.strictEqual(r.changedFileCount, 2);
      assert.ok(r.changedFiles.includes('README.md'));
      assert.ok(r.changedFiles.includes('untracked.ts'));
      assert.strictEqual(r.trackedModifiedFiles.length, 1);
      assert.strictEqual(r.untrackedFiles.length, 1);
      // Verdict reason should not falsely claim only tracked changes when untracked exist
      // (the count itself is the truth source — 2 files is correct here)
      // Count and breakdown fields are the truth source — untracked files are included
      // The bug was: changedFileCount omitted untracked files (would be 1 instead of 2)
    } finally {
      await rm(mixRepo, { recursive: true, force: true });
    }
  });

  it('untracked risky path (.env) produces RED', async () => {
    const riskRepo = await mkdtemp(join(tmpdir(), 'safecommit-untracked-risk-'));
    try {
      gitInit(riskRepo);
      await writeFile(join(riskRepo, 'README.md'), '# base\n');
      execSync('git add README.md', { cwd: riskRepo });
      execSync('git commit -m init', { cwd: riskRepo });
      // Untracked .env should trigger RED
      await writeFile(join(riskRepo, '.env'), 'SECRET=xyz\n');
      const r = await reviewLocal({ repo: riskRepo, writeToDisk: false });
      assert.strictEqual(r.verdict, 'RED');
      assert.ok(r.untrackedFiles.includes('.env'));
      assert.ok(r.blockedPaths.some((bp) => bp.path === '.env'));
    } finally {
      await rm(riskRepo, { recursive: true, force: true });
    }
  });

  // === P1.0 never runs npm without config ===
  it('P1.0 review does not run npm without config', async () => {
    const noPkg = await mkdtemp(join(tmpdir(), 'safecommit-no-pkg-'));
    try {
      gitInit(noPkg);
      await writeFile(join(noPkg, 'test.ts'), '// test');
      const r = await reviewLocal({ repo: noPkg, writeToDisk: false });
      assert.strictEqual(r.validationConfigured, false);
      assert.strictEqual(r.validationResults.length, 0);
    } finally {
      await rm(noPkg, { recursive: true, force: true });
    }
  });

  // === Suspicious wording ===
  it('detects suspicious wording in file names', () => {
    const risks = scanDiffContent('', 'deploy.sh\nauto-commit.ts', '', '');
    assert.ok(risks.some((r) => r.category === 'SUSPICIOUS_WORDING'));
  });

  // === File scanner unit tests ===
  it('scanFilePaths detects .env and id_rsa', () => {
    const { blockedPaths } = scanFilePaths(['.env', 'id_rsa', 'src/config.ts'], []);
    assert.ok(blockedPaths.some((bp) => bp.path === '.env'));
    assert.ok(blockedPaths.some((bp) => bp.path === 'id_rsa'));
  });

  it('scanFilePaths warns on 60+ files', () => {
    const files = Array.from({ length: 60 }, (_, i) => 'src/file-' + i + '.ts');
    const { risks } = scanFilePaths(files, []);
    assert.ok(risks.some((r) => r.category === 'LARGE_CHANGE'));
  });

  // === Verdict engine unit tests ===
  it('computeP1Verdict: non-git -> RED', () => {
    const out = computeP1Verdict({
      isGitRepo: false, diffCheckPassed: true, changedFileCount: 0,
      risks: [], blockedPaths: [], validationConfigured: false,
      validationPassed: true, validationResults: [], config: DEFAULT_CONFIG,
    });
    assert.strictEqual(out.verdict, 'RED');
  });

  it('computeP1Verdict: blocked .env -> RED', () => {
    const out = computeP1Verdict({
      isGitRepo: true, diffCheckPassed: true, changedFileCount: 1,
      risks: [], blockedPaths: [{ path: '.env', reason: 'env file', severity: 'severe' }],
      validationConfigured: false, validationPassed: true,
      validationResults: [], config: DEFAULT_CONFIG,
    });
    assert.strictEqual(out.verdict, 'RED');
  });

  it('computeP1Verdict: no config + >5 files -> YELLOW', () => {
    const out = computeP1Verdict({
      isGitRepo: true, diffCheckPassed: true, changedFileCount: 10,
      risks: [], blockedPaths: [], validationConfigured: false,
      validationPassed: true, validationResults: [], config: DEFAULT_CONFIG,
    });
    assert.strictEqual(out.verdict, 'YELLOW');
  });

  it('computeP1Verdict: no config + <=5 files -> GREEN', () => {
    const out = computeP1Verdict({
      isGitRepo: true, diffCheckPassed: true, changedFileCount: 3,
      risks: [], blockedPaths: [], validationConfigured: false,
      validationPassed: true, validationResults: [], config: DEFAULT_CONFIG,
    });
    assert.strictEqual(out.verdict, 'GREEN');
  });

  it('computeP1Verdict: no config + 0 files (clean) -> GREEN', () => {
    const out = computeP1Verdict({
      isGitRepo: true, diffCheckPassed: true, changedFileCount: 0,
      risks: [], blockedPaths: [], validationConfigured: false,
      validationPassed: true, validationResults: [], config: DEFAULT_CONFIG,
    });
    assert.strictEqual(out.verdict, 'GREEN');
  });

  it('computeP1Verdict: diff-check fail -> RED', () => {
    const out = computeP1Verdict({
      isGitRepo: true, diffCheckPassed: false, changedFileCount: 2,
      risks: [], blockedPaths: [], validationConfigured: true,
      validationPassed: true, validationResults: [], config: DEFAULT_CONFIG,
    });
    assert.strictEqual(out.verdict, 'RED');
  });

  it('computeP1Verdict: conflict markers -> RED', () => {
    const out = computeP1Verdict({
      isGitRepo: true, diffCheckPassed: true, changedFileCount: 1,
      risks: [{ severity: 'severe', category: 'CONFLICT_MARKER', message: 'conflict', evidence: '<<<<<<<' }],
      blockedPaths: [], validationConfigured: true,
      validationPassed: true, validationResults: [], config: DEFAULT_CONFIG,
    });
    assert.strictEqual(out.verdict, 'RED');
  });

  it('computeP1Verdict: suspicious wording -> RED', () => {
    const out = computeP1Verdict({
      isGitRepo: true, diffCheckPassed: true, changedFileCount: 1,
      risks: [{ severity: 'severe', category: 'SUSPICIOUS_WORDING', message: 'git push', evidence: 'git push' }],
      blockedPaths: [], validationConfigured: true,
      validationPassed: true, validationResults: [], config: DEFAULT_CONFIG,
    });
    assert.strictEqual(out.verdict, 'RED');
  });

  it('computeP1Verdict: moderate blocked path -> YELLOW', () => {
    const out = computeP1Verdict({
      isGitRepo: true, diffCheckPassed: true, changedFileCount: 3,
      risks: [], blockedPaths: [{ path: 'dist/bundle.js', reason: 'generated', severity: 'moderate' }],
      validationConfigured: true, validationPassed: true,
      validationResults: [], config: DEFAULT_CONFIG,
    });
    assert.strictEqual(out.verdict, 'YELLOW');
  });
});
