#!/usr/bin/env node
import { review } from './index.js';

function printUsage(): void {
 console.log(`
CHANTER SafeCommit Lite v0.2

Usage:
 safecommit review --repo "<path-to-target-repo>" --report "<path-to-agent-report.txt>" [--scope "<expected-scope>"] [--json] [--run-validation]
 safecommit review --repo "<path-to-target-repo>" --report-text "<pasted report text>" [--scope "<expected-scope>"] [--json] [--run-validation]

Options:
 --repo Path to the target git repository (required)
 --report Path to the agent report text file
 --report-text Agent report text (alternative to --report)
 --scope Optional expected scope description
 --json Output JSON instead of formatted text
 --run-validation Explicitly run target npm validation scripts (advisory; may mutate)
 --output Disabled in advisory mode; SafeCommit does not write review files
 --help Show this help message

Advisory verdicts:
 BLOCKED_UNSAFE_CHANGE Unsafe evidence requires resolution and human review
 INSUFFICIENT_EVIDENCE Missing or unverifiable evidence requires human review
 VALIDATION_PASSED_REVIEW_REQUIRED Validation passed; commit approval is NOT_GRANTED
 NO_CHANGES_TO_REVIEW No changes were detected
`);
}

function parseArgs(args: string[]): {
 repo?: string;
 report?: string;
 reportText?: string;
 scope?: string;
 json?: boolean;
 output?: string;
 runValidation?: boolean;
 help?: boolean;
 command?: string;
} {
 const result: ReturnType<typeof parseArgs> = {};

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

function printTerminalReport(result: Awaited<ReturnType<typeof review>>): void {
 const {
 projectPath, timestamp, verdict, checks, reportConsistency, changedFiles, risks,
 recommendedNextAction, suggestedCommitMessage, validation, scope,
 evidenceConfidence, blockers, warnings, changes, commitApproval,
 } = result;

 const boxWidth = 70;
 const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
 const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
 const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
 const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
 const cyan = (s: string) => `\x1b[36m${s}\x1b[0m`;
 const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;

 const verdictColor = verdict === 'BLOCKED_UNSAFE_CHANGE'
 ? red
 : verdict === 'INSUFFICIENT_EVIDENCE' || verdict === 'NO_CHANGES_TO_REVIEW'
 ? yellow
 : cyan;

 // -- HEADER --
 console.log(`\n${bold('\u250C' + '\u2500'.repeat(boxWidth) + '\u2510')}`);
 console.log(`${bold('\u2502')} CHANTER SafeCommit Lite v0.2${' '.repeat(boxWidth - 31)}${bold('\u2502')}`);
 console.log(`${bold('\u251C' + '\u2500'.repeat(boxWidth) + '\u2524')}`);
 console.log(`${bold('\u2502')} Repo: ${projectPath}${' '.repeat(Math.max(0, boxWidth - 12 - projectPath.length))}${bold('\u2502')}`);
 console.log(`${bold('\u2502')} Time: ${timestamp}${' '.repeat(Math.max(0, boxWidth - 12 - timestamp.length))}${bold('\u2502')}`);
 console.log(`${bold('\u2502')} Verdict: ${verdictColor(verdict)}${' '.repeat(Math.max(0, boxWidth - 12 - verdict.length))}${bold('\u2502')}`);
 console.log(`${bold('\u2514' + '\u2500'.repeat(boxWidth) + '\u2518')}\n`);

 // -- 1. VERDICT --
 console.log(bold('1. VERDICT'));
 console.log(dim('\u2500'.repeat(60)));
 console.log(` Verdict: ${verdictColor(verdict)}`);
 console.log(` Report consistency: ${reportConsistency === 'AGREE' ? green(reportConsistency) : reportConsistency === 'DISAGREE' ? red(reportConsistency) : yellow(reportConsistency)}`);
 const confidenceColor = evidenceConfidence.level === 'HIGH' ? green : evidenceConfidence.level === 'LOW' ? red : yellow;
 console.log(` Evidence confidence: ${confidenceColor(`${evidenceConfidence.level} (${evidenceConfidence.score}/100)`)}`);
 console.log(` ${dim(evidenceConfidence.summary)}`);
 console.log('');

 // -- 2. SCOPE --
 console.log(bold('2. SCOPE'));
 console.log(dim('\u2500'.repeat(60)));
 console.log(` ${scope.message}`);
 if (scope.expected) console.log(` Expected: "${scope.expected}"`);
 if (scope.reported) console.log(` Reported: "${scope.reported}"`);
 console.log(` Match: ${scope.match ? green('YES') : red('NO')}`);
 console.log('');

 // -- 3. CHANGED FILES SUMMARY --
 console.log(bold('3. CHANGED FILES SUMMARY'));
 console.log(dim('\u2500'.repeat(60)));
 if (changedFiles.length === 0) {
 console.log(` ${yellow('No changed files detected')}`);
 } else {
 console.log(` ${changedFiles.length} file(s) changed:`);
 console.log(` Staged: ${changes.staged.length}; unstaged: ${changes.unstaged.length}; untracked: ${changes.untracked.length}`);
 for (const f of changedFiles) {
 console.log(` \u2022 ${f}`);
 }
 }
 console.log('');

 // -- 4. VALIDATION DETECTED / MISSING --
 console.log(bold('4. VALIDATION - DETECTED vs MISSING'));
 console.log(dim('\u2500'.repeat(60)));

 const passedCount = validation.passed.length;
 const failedCount = validation.failed.length;
 const missingCount = validation.missing.length;
 const total = validation.detected.length;

 console.log(` Detected: ${total} check(s) configured`);
 console.log(` Passed: ${green(String(passedCount))}/${total}`);
 console.log(` Failed: ${failedCount > 0 ? red(String(failedCount)) : '0'}/${total}`);
 console.log(` Missing: ${missingCount > 0 ? yellow(String(missingCount)) : '0'}/${total}`);
 console.log('');

 // Command results table
 const maxCmdLen = Math.max(...validation.detected.map((c) => c.length), 10);
 for (const check of checks) {
 const statusColor = check.status === 'PASS' ? green : check.status === 'INFO' ? cyan : check.status === 'FAIL' ? red : check.status === 'MISSING' ? yellow : red;
 const statusIcon = check.status === 'PASS' ? '\u2713' : check.status === 'INFO' ? '\u2022' : check.status === 'FAIL' ? '\u2717' : '\u003F';
 console.log(` ${check.command.padEnd(maxCmdLen + 2)} ${statusColor(statusIcon + ' ' + check.status.padEnd(7))}`);
 if (!check.success && check.details) {
 const errPart = check.details.match(/error=([^;]+)/);
 const stderrPart = check.details.match(/stderr=([^;]+)/);
 if (errPart) {
 console.log(` ${red('\u2192 spawn error:')} ${errPart[1].trim()}`);
 }
 if (stderrPart && !errPart) {
 const errText = stderrPart[1].trim();
 if (errText) {
 console.log(` ${red('\u2192 stderr:')} ${errText}`);
 }
 }
 }
 }
 console.log('');

 // -- 5. BLOCKERS, WARNINGS & RISK FINDINGS --
 console.log(bold('5. BLOCKERS, WARNINGS & RISK FINDINGS'));
 console.log(dim('\u2500'.repeat(60)));
 console.log(` Blockers: ${blockers.length > 0 ? red(String(blockers.length)) : green('0')}`);
 for (const blocker of blockers) console.log(` ${red('\u2022')} ${blocker}`);
 console.log(` Warnings: ${warnings.length > 0 ? yellow(String(warnings.length)) : green('0')}`);
 for (const warning of warnings) console.log(` ${yellow('\u2022')} ${warning}`);
 console.log('');
 if (risks.length === 0) {
 console.log(` ${green('No risks detected')}`);
 } else {
 const severeCount = risks.filter((r) => r.severity === 'severe').length;
 const moderateCount = risks.filter((r) => r.severity === 'moderate').length;
 console.log(` Total: ${risks.length} (${red(String(severeCount) + ' severe')}, ${yellow(String(moderateCount) + ' moderate')})`);
 console.log('');
 for (const risk of risks) {
 const sevColor = risk.severity === 'severe' ? red : risk.severity === 'moderate' ? yellow : cyan;
 console.log(` [${sevColor(risk.severity.toUpperCase())}] ${risk.category}`);
 console.log(` Message: ${risk.message}`);
 console.log(` Evidence: "${risk.evidence}"`);
 if (risk.explanation) {
 console.log(` Why risk: ${dim(risk.explanation)}`);
 }
 console.log('');
 }
 }

 // -- 6. RECOMMENDED NEXT ACTION --
 console.log(bold('6. RECOMMENDED NEXT ACTION'));
 console.log(dim('\u2500'.repeat(60)));
 console.log(` ${recommendedNextAction}`);
 if (suggestedCommitMessage) {
 console.log(`\n Suggested commit: ${dim(suggestedCommitMessage)}`);
 }
 console.log('');

 // -- 7. COPY-PASTE COMMIT READINESS SUMMARY --
 console.log(bold('7. COPY-PASTE COMMIT READINESS SUMMARY'));
 console.log(dim('\u2500'.repeat(60)));
 console.log(dim(' (Copy the block below to share with ChatGPT, Operator, or review notes)'));
 console.log('');
 console.log(result.commitReadinessSummary.text);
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

 if (!parsed.report && !parsed.reportText) {
 console.error('Error: Either --report or --report-text is required');
 process.exit(1);
 }

 try {
 const result = await review({
 repo: parsed.repo,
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
 printTerminalReport(result);
 }

 process.exit(
 result.verdict === 'BLOCKED_UNSAFE_CHANGE' || result.verdict === 'INSUFFICIENT_EVIDENCE'
 ? 1
 : 0
 );
 } catch (err) {
 console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
 process.exit(1);
 }
}

main();
