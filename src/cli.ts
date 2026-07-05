#!/usr/bin/env node
import { review } from './index.js';
import { reviewLocal } from './reviewEngine.js';
import { resolveReportDir, loadConfig } from './config.js';
import { resolve } from 'node:path';

function printUsage(): void {
 console.log(`
CHANTER SafeCommit P1.0 — One-Command Local Review Bundle

Usage:
  safecommit review --repo "<path-to-repo>"
      Run local review (P1.0: self-contained, no external report needed)
      Outputs: SAFE_COMMIT_REPORT.md + SAFE_COMMIT_REPORT.json

  safecommit review --repo "<path-to-repo>" --report "<path-to-agent-report.txt>" [--scope "<expected-scope>"] [--json] [--run-validation]
      Legacy mode: verify an agent-generated report against git state
      (v0.2 compatible)

Options:
  --repo          Path to the target git repository (required)
  --report        Path to the agent report text file (legacy mode)
  --report-text   Agent report text (legacy mode)
  --scope         Optional expected scope description (legacy mode)
  --json          Output JSON instead of formatted text
  --run-validation Explicitly run target npm validation scripts (advisory; may mutate)
  --output        Output file path (legacy mode, disabled by default)
  --help, -h      Show this help message

Advisory verdicts (P1.0):
  GREEN   All checks pass. Low risk. Ready for human review.
  YELLOW  Warnings present. Human review required.
  RED     Blocked. Do not commit until issues are resolved.

Legacy verdicts (v0.2):
  BLOCKED_UNSAFE_CHANGE  Unsafe evidence requires resolution
  INSUFFICIENT_EVIDENCE  Missing or unverifiable evidence
  VALIDATION_PASSED_REVIEW_REQUIRED  Validation passed; approval NOT_GRANTED
  NO_CHANGES_TO_REVIEW   No changes detected
`);
}

interface ParsedArgs {
 repo?: string;
 report?: string;
 reportText?: string;
 scope?: string;
 json?: boolean;
 output?: string;
 runValidation?: boolean;
 help?: boolean;
 command?: string;
}

function parseArgs(args: string[]): ParsedArgs {
 const result: ParsedArgs = {};

 for (let i = 0; i < args.length; i++) {
 const arg = args[i];
 switch (arg) {
 case '--repo':
 result.repo = args[++i];
 break;
 case '--report':
 result.report = args[++i];
 break;
 case '--report-text':
 result.reportText = args[++i];
 break;
 case '--scope':
 result.scope = args[++i];
 break;
 case '--json':
 result.json = true;
 break;
 case '--output':
 result.output = args[++i];
 break;
 case '--run-validation':
 result.runValidation = true;
 break;
 case '--help':
 case '-h':
 result.help = true;
 break;
 default:
 if (!arg.startsWith('--') && !result.command) {
 result.command = arg;
 }
 break;
 }
 }

 return result;
}

function isLegacyMode(parsed: ParsedArgs): boolean {
  return !!(parsed.report || parsed.reportText);
}

async function runLegacyReview(parsed: ParsedArgs): Promise<void> {
 if (!parsed.report && !parsed.reportText) {
 console.error('Error: Either --report or --report-text is required for legacy review mode');
 process.exit(1);
 }

 const result = await review({
 repo: parsed.repo!,
 report: parsed.report,
 reportText: parsed.reportText,
 scope: parsed.scope,
 json: parsed.json,
 output: parsed.output,
 runValidation: parsed.runValidation,
 });

 if (parsed.json) {
 console.log(JSON.stringify(result, null, 2));
 } else {
 printLegacyTerminalReport(result);
 }

 process.exit(
 result.verdict === 'BLOCKED_UNSAFE_CHANGE' || result.verdict === 'INSUFFICIENT_EVIDENCE'
 ? 1
 : 0
 );
}

async function runP1Review(parsed: ParsedArgs): Promise<void> {
 const repoPath = resolve(parsed.repo!);
 const config = loadConfig(repoPath);

 console.log(`\n🔍 CHANTER SafeCommit P1.0 — Reviewing ${repoPath}...\n`);

 const result = await reviewLocal({ repo: parsed.repo! });

 // Terminal output
 printP1TerminalReport(result);

 // Show report file paths
 const reportDir = resolveReportDir(config, repoPath);
 console.log(`\n📄 Reports written to: ${reportDir}`);
 console.log(`   SAFE_COMMIT_REPORT.md`);
 console.log(`   SAFE_COMMIT_REPORT.json\n`);

 if (parsed.json) {
 console.log(JSON.stringify(result, null, 2));
 }

 process.exit(result.verdict === 'RED' ? 1 : 0);
}

function printP1TerminalReport(result: Awaited<ReturnType<typeof reviewLocal>>): void {
 const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
 const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
 const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
 const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
 const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;

 const verdictColor = result.verdict === 'GREEN' ? green : result.verdict === 'YELLOW' ? yellow : red;

 console.log(bold('═══════════════════════════════════════════════════'));
 console.log(bold('  CHANTER SafeCommit P1.0 — Review Report'));
 console.log(bold('═══════════════════════════════════════════════════'));
 console.log('');
 console.log(`  Repo:     ${result.repoPath}`);
 console.log(`  Branch:   ${result.branch}`);
 console.log(`  HEAD:     ${result.headCommit}`);
 console.log(`  Time:     ${result.timestamp}`);
 console.log('');
 console.log(`  VERDICT:  ${verdictColor(result.verdict)}`);
 console.log(`  Reason:   ${result.verdictReason}`);
 console.log('');
 console.log(bold('───────────────────────────────────────────────────'));
 console.log(`  Changed Files: ${result.changedFileCount}`);
 console.log(`  Diff Check:    ${result.diffCheckPassed ? green('PASS') : red('FAIL')}`);
 console.log(`  Risks:         ${result.risks.length}`);
 console.log(`  Blocked Paths: ${result.blockedPaths.length}`);
 console.log(`  Validation:    ${result.validationConfigured ? (result.validationPassed ? green('PASS') : red('FAIL')) : yellow('NOT CONFIGURED')}`);
 console.log('');
 if (result.blockers.length > 0) {
 console.log(bold('  BLOCKERS:'));
 for (const b of result.blockers) console.log(`    ${red('✖')} ${b}`);
 console.log('');
 }
 if (result.warnings.length > 0) {
 console.log(bold('  WARNINGS:'));
 for (const w of result.warnings) console.log(`    ${yellow('⚠')} ${w}`);
 console.log('');
 }
 console.log(bold('───────────────────────────────────────────────────'));
 console.log(`  ${dim(result.recommendedNextAction)}`);
 console.log('');
}

function printLegacyTerminalReport(result: Awaited<ReturnType<typeof review>>): void {
 const { projectPath, timestamp, verdict, reportConsistency, risks, recommendedNextAction, evidenceConfidence, commitApproval } = result;

 const boxWidth = 70;
 const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
 const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
 const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
 const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
 const cyan = (s: string) => `\x1b[36m${s}\x1b[0m`;
 const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;

 const verdictColor = verdict === 'BLOCKED_UNSAFE_CHANGE'
 ? red : verdict === 'INSUFFICIENT_EVIDENCE' || verdict === 'NO_CHANGES_TO_REVIEW'
 ? yellow : cyan;

 console.log(`\n${bold('\u250C' + '\u2500'.repeat(boxWidth) + '\u2510')}`);
 console.log(`${bold('\u2502')} CHANTER SafeCommit Lite v0.2${' '.repeat(boxWidth - 31)}${bold('\u2502')}`);
 console.log(`${bold('\u251C' + '\u2500'.repeat(boxWidth) + '\u2524')}`);
 console.log(`${bold('\u2502')} Repo: ${projectPath}${' '.repeat(Math.max(0, boxWidth - 12 - projectPath.length))}${bold('\u2502')}`);
 console.log(`${bold('\u2502')} Time: ${timestamp}${' '.repeat(Math.max(0, boxWidth - 12 - timestamp.length))}${bold('\u2502')}`);
 console.log(`${bold('\u2502')} Verdict: ${verdictColor(verdict)}${' '.repeat(Math.max(0, boxWidth - 12 - verdict.length))}${bold('\u2502')}`);
 console.log(`${bold('\u2514' + '\u2500'.repeat(boxWidth) + '\u2518')}\n`);

 console.log(bold('1. VERDICT'));
 console.log(dim('\u2500'.repeat(60)));
 console.log(` Verdict: ${verdictColor(verdict)}`);
 console.log(` Report consistency: ${reportConsistency === 'AGREE' ? green(reportConsistency) : reportConsistency === 'DISAGREE' ? red(reportConsistency) : yellow(reportConsistency)}`);
 const confidenceColor = evidenceConfidence.level === 'HIGH' ? green : evidenceConfidence.level === 'LOW' ? red : yellow;
 console.log(` Evidence confidence: ${confidenceColor(`${evidenceConfidence.level} (${evidenceConfidence.score}/100)`)}`);
 console.log(` ${dim(evidenceConfidence.summary)}`);
 console.log('');

 if (risks.length > 0) {
 for (const risk of risks) {
 const sevColor = risk.severity === 'severe' ? red : risk.severity === 'moderate' ? yellow : cyan;
 console.log(` [${sevColor(risk.severity.toUpperCase())}] ${risk.category}: ${risk.message}`);
 }
 }

 console.log(`\n ${recommendedNextAction}`);
 console.log(` Commit approval: ${yellow(commitApproval)}`);
 console.log('');
}

async function main(): Promise<void> {
 const args = process.argv.slice(2);

 if (args.length === 0) {
 printUsage();
 process.exit(0);
 }

 const parsed = parseArgs(args);

 if (parsed.help) {
 printUsage();
 process.exit(0);
 }

 if (parsed.command !== 'review') {
 console.error(`Unknown command: ${parsed.command || '(none)'}. Use "review".`);
 process.exit(1);
 }

 if (!parsed.repo) {
 console.error('Error: --repo is required');
 process.exit(1);
 }

 try {
 if (isLegacyMode(parsed)) {
 await runLegacyReview(parsed);
 } else {
 // P1.0: self-contained mode (no --report required)
 await runP1Review(parsed);
 }
 } catch (err) {
 console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
 process.exit(1);
 }
}

main();
