import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { P1ReviewResult, P1Verdict } from './p1types.js';
import { buildAdvisoryContract } from './advisoryContract.js';

function verdictEmoji(v: P1Verdict): string {
  switch (v) { case 'GREEN': return '🟢'; case 'YELLOW': return '🟡'; case 'RED': return '🔴'; }
}

function verdictBox(v: P1Verdict): string {
  const e = verdictEmoji(v);
  const n = v.padEnd(6);
  return `${e} ${n} ${e}`;
}

function separator(char = '─', width = 70): string {
  return char.repeat(width);
}

/**
 * Generate a SAFE_COMMIT_REPORT.md markdown string.
 */
export function generateMarkdownReport(result: P1ReviewResult): string {
  const lines: string[] = [];

  lines.push(`# CHANTER SafeCommit P1.0 — Advisory Review Report`);
  lines.push('');
  lines.push(`## Verdict: ${verdictBox(result.verdict)}`);
  lines.push('');
  lines.push(`**Reason:** ${result.verdictReason}`);
  lines.push('');
  lines.push(separator());
  lines.push('');

  // 1. Repository Info
  lines.push('## 1. Repository Information');
  lines.push('');
  lines.push(`| Field | Value |`);
  lines.push(`|-------|-------|`);
  lines.push(`| **Target Repo** | \`${result.repoPath}\` |`);
  lines.push(`| **Timestamp** | ${result.timestamp} |`);
  lines.push(`| **Is Git Repo** | ${result.isGitRepo ? '✅ Yes' : '❌ No'} |`);
  lines.push(`| **Current Branch** | \`${result.branch}\` |`);
  lines.push(`| **HEAD Commit** | \`${result.headCommit}\` |`);
  lines.push('');

  // 2. Git Status
  lines.push('## 2. Git Status');
  lines.push('');
  lines.push('```');
  lines.push(result.gitStatusShort || '(clean — no changes)');
  lines.push('```');
  lines.push('');

  // 3. Diff Summary
  lines.push('## 3. Diff Summary');
  lines.push('');
  lines.push('**git diff --stat:**');
  lines.push('');
  lines.push('```');
  lines.push(result.gitDiffStat || '(no diff)');
  lines.push('```');
  lines.push('');
  lines.push('**git diff --name-only:**');
  lines.push('');
  lines.push('```');
  if (result.gitDiffNameOnly.trim()) {
    lines.push(result.gitDiffNameOnly.trim());
  } else {
    lines.push('(no changed files)');
  }
  lines.push('```');
  lines.push('');

  // 4. Diff Check
  lines.push('## 4. Diff Check');
  lines.push('');
  lines.push(`**Result:** ${result.diffCheckPassed ? '✅ PASS' : '❌ FAIL'}`);
  if (result.diffCheckOutput.trim()) {
    lines.push('');
    lines.push('```');
    lines.push(result.diffCheckOutput.trim());
    lines.push('```');
  }
  lines.push('');

  // 5. Changed Files (full working-tree breakdown)
    lines.push('## 5. Changed Files (Working Tree)');
    lines.push('');
    lines.push("**Total changed paths:** " + String(result.changedFileCount));
    lines.push('');
    if (result.trackedModifiedFiles && result.trackedModifiedFiles.length > 0) {
      lines.push("**Tracked modified (unstaged):** " + String(result.trackedModifiedFiles.length));
      for (const f of result.trackedModifiedFiles) lines.push("- " + "`" + f + "`");
      lines.push('');
    }
    if (result.stagedFiles && result.stagedFiles.length > 0) {
      lines.push("**Staged:** " + String(result.stagedFiles.length));
      for (const f of result.stagedFiles) lines.push("- " + "`" + f + "`");
      lines.push('');
    }
    if (result.untrackedFiles && result.untrackedFiles.length > 0) {
      lines.push("**Untracked:** " + String(result.untrackedFiles.length));
      for (const f of result.untrackedFiles) lines.push("- " + "`" + f + "`");
      lines.push('');
    }
    if (result.changedFileCount === 0) {
      lines.push('_(no changed files in working tree)_');
      lines.push('');
    }
  // 6. Risk Scan
  lines.push('## 6. Risk Scan');
  lines.push('');
  if (result.risks.length === 0) {
    lines.push('✅ No risks detected.');
  } else {
    lines.push(`⚠️ **${result.risks.length} risk(s) found:**`);
    lines.push('');
    for (const risk of result.risks) {
      const sevIcon = risk.severity === 'severe' ? '🔴' : risk.severity === 'moderate' ? '🟡' : 'ℹ️';
      lines.push(`### ${sevIcon} [${risk.severity.toUpperCase()}] ${risk.category}`);
      lines.push(`- **Message:** ${risk.message}`);
      if (risk.file) lines.push(`- **File:** \`${risk.file}\``);
      lines.push(`- **Evidence:** ${risk.evidence}`);
      lines.push('');
    }
  }

  // 7. Blocked Paths
  lines.push('## 7. Blocked Path Scan');
  lines.push('');
  if (result.blockedPaths.length === 0) {
    lines.push('✅ No blocked paths detected.');
  } else {
    lines.push('| Severity | Path | Reason |');
    lines.push('|----------|------|--------|');
    for (const bp of result.blockedPaths) {
      lines.push(`| ${bp.severity === 'severe' ? '🔴 SEVERE' : '🟡 MODERATE'} | \`${bp.path}\` | ${bp.reason} |`);
    }
  }
  lines.push('');

  // 8. Validation
  lines.push('## 8. Validation Results');
  lines.push('');
  if (result.validationConfigured) {
    lines.push(`**Configured:** Yes (${result.configUsed.validationCommands?.length ?? 0} command(s))`);
    lines.push('');
    for (const vr of result.validationResults) {
      const icon = vr.status === 'PASS' ? '✅' : vr.status === 'FAIL' ? '❌' : vr.status === 'MISSING' ? '⚠️' : '💥';
      lines.push(`### ${icon} ${vr.command}`);
      lines.push(`- **Status:** ${vr.status}`);
      lines.push(`- **Exit Code:** ${vr.exitCode}`);
      lines.push(`- **Duration:** ${vr.durationMs}ms`);
      if (vr.error) lines.push(`- **Error:** ${vr.error}`);
      if (vr.stdout.trim()) {
        lines.push('');
        lines.push('<details>');
        lines.push('<summary>stdout</summary>');
        lines.push('');
        lines.push('```');
        lines.push(vr.stdout.trim());
        lines.push('```');
        lines.push('');
        lines.push('</details>');
      }
      if (vr.stderr.trim()) {
        lines.push('');
        lines.push('<details>');
        lines.push('<summary>stderr</summary>');
        lines.push('');
        lines.push('```');
        lines.push(vr.stderr.trim());
        lines.push('```');
        lines.push('');
        lines.push('</details>');
      }
      lines.push('');
    }
  } else {
    lines.push('⚠️ **Validation is not configured.**');
    lines.push('');
    lines.push('Add a `safecommit.config.json` to the repo root:');
    lines.push('');
    lines.push('```json');
    lines.push('{');
    lines.push('  "validationCommands": ["npm test", "npm run typecheck", "npm run build"],');
    lines.push('  "ignoredPaths": ["dist/", "node_modules/", ".cache/"],');
    lines.push('  "reportDir": ".safecommit"');
    lines.push('}');
    lines.push('```');
  }
  lines.push('');

  // 9. Warnings & Blockers
  lines.push('## 9. Warnings & Blockers');
  lines.push('');
  if (result.blockers.length === 0 && result.warnings.length === 0) {
    lines.push('✅ No warnings or blockers.');
  } else {
    if (result.blockers.length > 0) {
      lines.push('### 🔴 Blockers');
      for (const b of result.blockers) lines.push(`- ${b}`);
      lines.push('');
    }
    if (result.warnings.length > 0) {
      lines.push('### 🟡 Warnings');
      for (const w of result.warnings) lines.push(`- ${w}`);
    }
  }
  lines.push('');

  // 9a. Advisory Contract (P1.1)
  lines.push('## 10. Advisory Contract (P1.1)');
  lines.push('');
  lines.push('> **MODE:** ADVISORY_ONLY — SafeCommit is a review assistant, not a gatekeeper.');
  lines.push('> **COMMIT APPROVAL:** NOT_GRANTED — human review is always required.');
  lines.push('> **IS COMMIT GATE:** false — this tool never blocks, approves, or automates commits.');
  lines.push('');
  lines.push('| Field | Value |');
  lines.push('|-------|-------|');
  const contract = buildAdvisoryContract(result);
  lines.push('| Schema | ' + '' + contract.schema + ' |');
  lines.push('| Mode | **' + contract.mode + '** |');
  lines.push('| Verdict | ' + verdictBox(result.verdict) + ' |');
  lines.push('| Risk Level | ' + contract.riskLevel + ' |');
  lines.push('| Changed Files | ' + String(contract.changedFileCount) + ' (tracked: ' + String(contract.trackedModifiedCount) + ', staged: ' + String(contract.stagedCount) + ', untracked: ' + String(contract.untrackedCount) + ') |');
  lines.push('| Diff Check | ' + (contract.diffCheckPassed ? 'PASS' : 'FAIL') + ' |');
  lines.push('| Validation | ' + (contract.validationConfigured ? (contract.validationPassed ? 'PASS' : 'FAIL') : 'NOT CONFIGURED') + ' |');
  lines.push('| Severe Risks | ' + String(contract.severeRiskCount) + ' |');
  lines.push('| Moderate Risks | ' + String(contract.moderateRiskCount) + ' |');
  lines.push('| Blocked Paths | ' + String(contract.blockedPathCount) + ' |');
  lines.push('| Blockers | ' + String(contract.blockerCount) + ' |');
  lines.push('| Warnings | ' + String(contract.warningCount) + ' |');
  lines.push('| Commit Approval | **' + contract.commitApproval + '** |');
  lines.push('| Recommendation | **' + contract.commitRecommendation + '** |');
  lines.push('');

  // 10a. Recommended Next Action
  lines.push('## 11. Recommended Next Action');
  lines.push('');
  lines.push(`> ${result.recommendedNextAction}`);
  lines.push('');
  lines.push(separator());
  lines.push('');
  lines.push('*SafeCommit P1.0 — Advisory Only. Never auto-commits, never auto-pushes, never deploys.*');

  return lines.join('\n');
}

/**
 * Write SAFE_COMMIT_REPORT.md and SAFE_COMMIT_REPORT.json to the report directory.
 */
export function writeReports(result: P1ReviewResult, reportDir: string): { mdPath: string; jsonPath: string; contractPath: string } {
  mkdirSync(reportDir, { recursive: true });

  const mdContent = generateMarkdownReport(result);
  const mdPath = join(reportDir, 'SAFE_COMMIT_REPORT.md');
  writeFileSync(mdPath, mdContent, 'utf-8');

  const jsonContent = JSON.stringify(result, null, 2);
  const jsonPath = join(reportDir, 'SAFE_COMMIT_REPORT.json');
  writeFileSync(jsonPath, jsonContent, 'utf-8');

  // P1.1: Write the Advisory Contract (stable, machine-readable)
  const contract = buildAdvisoryContract(result);
  const contractJson = JSON.stringify(contract, null, 2);
  const contractPath = join(reportDir, 'ADVISORY_CONTRACT.json');
  writeFileSync(contractPath, contractJson, 'utf-8');

  return { mdPath, jsonPath, contractPath };
}
