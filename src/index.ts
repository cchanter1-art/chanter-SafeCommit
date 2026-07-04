import { promises as fs } from 'node:fs';
import type { ReviewResult, ReviewOptions, CheckResult } from './types.js';
import { validateRepo, runAllCommands } from './commandRunner.js';
import { parseReport, type ParsedReport } from './reportParser.js';
import { scanRisks } from './riskScanner.js';
import { computeVerdict } from './verdictEngine.js';
import { buildCommitPacket, buildReviewResult } from './commitPacket.js';

export async function review(options: ReviewOptions): Promise<ReviewResult> {
  const { repo, report: reportPath, reportText, scope, json: _json, output } = options;

  // Validate repo
  const repoValidation = await validateRepo(repo);
  if (!repoValidation.valid) {
    throw new Error(repoValidation.error);
  }

  // Read report
  let reportContent: string;
  if (reportPath) {
    try {
      reportContent = await fs.readFile(reportPath, 'utf-8');
    } catch (err) {
      throw new Error(`Failed to read report file: ${err instanceof Error ? err.message : String(err)}`);
    }
  } else if (reportText) {
    reportContent = reportText;
  } else {
    throw new Error('Either --report or --report-text must be provided');
  }

  // Run terminal checks
  const checks = await runAllCommands(repo);

  // Parse report
  const parsedReport = parseReport(reportContent);

  // Scan risks
  const risks = scanRisks(reportContent);

  // Compute verdict (now returns validation and scope too)
  const { verdict, missingEvidence, reportConsistency, validation, scope: scopeInfo } =
    computeVerdict(checks, parsedReport, risks, scope);

  // Extract changed files
  const changedFiles = extractChangedFiles(checks);

  // Build commit packet (passes validation and scope through)
  const commitPacket = buildCommitPacket(
    repo, verdict, checks, risks, missingEvidence,
    reportConsistency, changedFiles, validation, scopeInfo
  );

  // Build final result
  const result = buildReviewResult(
    repo, verdict, checks, reportConsistency, changedFiles,
    risks, missingEvidence, commitPacket
  );

  // Write output if requested
  if (output) {
    await fs.writeFile(output, JSON.stringify(result, null, 2), 'utf-8');
  }

  return result;
}

function extractChangedFiles(checks: CheckResult[]): string[] {
  const diffStat = checks.find((c) => c.command === 'git diff --stat');
  if (!diffStat || !diffStat.details.includes('stdout=')) return [];

  const stdoutMatch = diffStat.details.match(/stdout=([^;]*)/);
  if (!stdoutMatch) return [];

  const stdout = stdoutMatch[1];
  const files: string[] = [];

  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // git diff --stat lines look like: " src/file.ts | 10 +++++-----"
    const fileMatch = trimmed.match(/^\s*([^|]+)\s*\|/);
    if (fileMatch) {
      const file = fileMatch[1].trim();
      if (file && !file.includes('...')) {
        files.push(file);
      }
    }
  }

  return files;
}

export { parseReport, scanRisks, computeVerdict, buildCommitPacket, buildReviewResult };
export type { ReviewResult, ReviewOptions, CheckResult, ParsedReport };
