#!/usr/bin/env node
import { review } from './index.js';

function printUsage(): void {
  console.log(`
CHANTER SafeCommit Lite v0.1

Usage:
  safecommit review --repo "<path-to-target-repo>" --report "<path-to-agent-report.txt>" [--scope "<expected-scope>"] [--json] [--output "<path>"]
  safecommit review --repo "<path-to-target-repo>" --report-text "<pasted report text>" [--scope "<expected-scope>"] [--json] [--output "<path>"]

Options:
  --repo         Path to the target git repository (required)
  --report       Path to the agent report text file
  --report-text  Agent report text (alternative to --report)
  --scope        Optional expected scope description
  --json         Output JSON instead of formatted text
  --output       Write output to file path
  --help         Show this help message

Verdicts:
  BLOCKED         Do not commit — fix issues first
  NEEDS_REVIEW    Missing information or unclear — manual review required
  SAFE_TO_REVIEW  All checks pass but human inspection still recommended
  SAFE_TO_COMMIT  All checks pass and consistent — human should still inspect
`);
}

function parseArgs(args: string[]): {
  repo?: string;
  report?: string;
  reportText?: string;
  scope?: string;
  json?: boolean;
  output?: string;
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
  const { projectPath, timestamp, verdict, checks, reportConsistency, changedFiles, risks, missingEvidence, recommendedNextAction, suggestedCommitMessage } = result;

  const boxWidth = 70;
  const line = '─'.repeat(boxWidth);
  const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
  const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
  const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
  const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
  const cyan = (s: string) => `\x1b[36m${s}\x1b[0m`;

  const verdictColor = verdict === 'BLOCKED' ? red : verdict === 'SAFE_TO_COMMIT' ? green : verdict === 'NEEDS_REVIEW' ? yellow : cyan;

  console.log(`
${bold('┌' + line + '┐')}
${bold('│')}  CHANTER SafeCommit Lite v0.1${' '.repeat(boxWidth - 31)}${bold('│')}
${bold('├' + line + '┤')}
${bold('│')}  Repo:    ${projectPath}${' '.repeat(Math.max(0, boxWidth - 10 - projectPath.length))}${bold('│')}
${bold('│')}  Time:    ${timestamp}${' '.repeat(Math.max(0, boxWidth - 10 - timestamp.length))}${bold('│')}
${bold('│')}  Verdict: ${verdictColor(verdict)}${' '.repeat(Math.max(0, boxWidth - 10 - verdict.length))}${bold('│')}
${bold('└' + line + '┘')}
`);

  console.log(bold('COMMAND RESULTS TABLE'));
  console.log('─'.repeat(60));
  for (const check of checks) {
    const statusColor = check.status === 'PASS' ? green : check.status === 'FAIL' ? red : check.status === 'MISSING' ? yellow : red;
    console.log(`${check.command.padEnd(30)} ${statusColor(check.status.padEnd(8))} ${check.success ? green('OK') : red('FAIL')}`);
    // Print error details inline for failed/errored commands
    if (!check.success && check.details) {
      const errPart = check.details.match(/error=([^;]+)/);
      const stderrPart = check.details.match(/stderr=([^;]+)/);
      if (errPart) {
        console.log(`  ${red('spawn error:')} ${errPart[1].trim()}`);
      }
      if (stderrPart) {
        const errText = stderrPart[1].trim();
        if (errText && !errPart) {
          console.log(`  ${red('stderr:')} ${errText}`);
        }
      }
    }
  }
  console.log('');

  console.log(bold('REPORT VS TERMINAL CONSISTENCY'));
  console.log('─'.repeat(60));
  const consistencyColor = reportConsistency === 'AGREE' ? green : reportConsistency === 'DISAGREE' ? red : yellow;
  console.log(`Consistency: ${consistencyColor(reportConsistency)}`);
  console.log('');

  console.log(bold('CHANGED FILES SUMMARY'));
  console.log('─'.repeat(60));
  if (changedFiles.length === 0) {
    console.log(yellow('No changed files detected'));
  } else {
    for (const f of changedFiles) {
      console.log(`  • ${f}`);
    }
  }
  console.log('');

  console.log(bold('RISK FINDINGS'));
  console.log('─'.repeat(60));
  if (risks.length === 0) {
    console.log(green('No risks detected'));
  } else {
    for (const risk of risks) {
      const sevColor = risk.severity === 'severe' ? red : risk.severity === 'moderate' ? yellow : cyan;
      console.log(`  [${sevColor(risk.severity.toUpperCase())}] ${risk.category}: ${risk.message}`);
      console.log(`    Evidence: "${risk.evidence}"`);
    }
  }
  console.log('');

  console.log(bold('MISSING EVIDENCE'));
  console.log('─'.repeat(60));
  if (missingEvidence.length === 0) {
    console.log(green('None'));
  } else {
    for (const me of missingEvidence) {
      console.log(`  • ${me}`);
    }
  }
  console.log('');

  console.log(bold('RECOMMENDED NEXT ACTION'));
  console.log('─'.repeat(60));
  console.log(recommendedNextAction);
  console.log('');

  if (suggestedCommitMessage) {
    console.log(bold('SUGGESTED COMMIT MESSAGE'));
    console.log('─'.repeat(60));
    console.log(`  ${suggestedCommitMessage}`);
    console.log('');
  }

  console.log(bold('COMMIT PACKET SUMMARY'));
  console.log('─'.repeat(60));
  console.log(`  Human inspection required: ${yellow('YES')}`);
  console.log(`  Commit recommendation: ${result.commitPacket.commitRecommendation === 'YES' ? green('YES') : red('NO')}`);
  console.log(`  Changed files: ${result.commitPacket.changedFiles.length}`);
  console.log(`  Checks run: ${result.commitPacket.checks.length}`);
  console.log(`  Risks found: ${result.commitPacket.risks.length}`);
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
    });

    if (parsed.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      printTerminalReport(result);
    }

    process.exit(result.verdict === 'BLOCKED' ? 1 : 0);
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

main();
