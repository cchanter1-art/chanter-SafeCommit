import { promises as fs } from 'node:fs';
import type { ReviewResult, ReviewOptions, CheckResult } from './types.js';
import { validateRepo, runAllCommands } from './commandRunner.js';
import { parseReport, type ParsedReport } from './reportParser.js';
import { scanRisks } from './riskScanner.js';
import { computeVerdict } from './verdictEngine.js';
import { buildCommitPacket, buildReviewResult } from './commitPacket.js';
import { extractChangedFiles } from './changedFiles.js';

export async function review(options: ReviewOptions): Promise<ReviewResult> {
  const { repo, report: reportPath, reportText, scope, json: _json, output, runValidation } = options;

  if (output) {
    throw new Error('File output is disabled in advisory review mode. Use stdout redirection outside SafeCommit if needed.');
  }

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
  const checks = await runAllCommands(repo, { runValidation });

  // Parse report
  const parsedReport = parseReport(reportContent);

  // Scan risks
  const risks = scanRisks(reportContent);

  // Compute verdict
  const {
    verdict,
    missingEvidence,
    reportConsistency,
    validation,
    scope: scopeInfo,
    evidenceConfidence,
    blockers,
    warnings,
  } =
    computeVerdict(checks, parsedReport, risks, scope);

  // Extract changed files
  const changedFiles = extractChangedFiles(checks);

  // Build commit packet
  const commitPacket = buildCommitPacket(
    repo, verdict, checks, risks, missingEvidence,
    reportConsistency, changedFiles, validation, scopeInfo,
    evidenceConfidence, blockers, warnings
  );

  // Build final result
  const result = buildReviewResult(
    repo, verdict, checks, reportConsistency, changedFiles,
    risks, missingEvidence, commitPacket
  );

  return result;
}

// P1.0 exports
export { reviewLocal } from './reviewEngine.js';
export type { P1ReviewResult, P1Verdict, P1RiskFinding, P1BlockedPath, P1ValidationResult, SafeCommitConfig } from './p1types.js';
export { loadConfig, configExists, resolveReportDir } from './config.js';
export { writeReports, generateMarkdownReport } from './reportWriter.js';
export { computeP1Verdict } from './p1VerdictEngine.js';
export { buildAdvisoryContract } from './advisoryContract.js';
export type { AdvisoryContract } from './advisoryContract.js';
export { scanFilePaths, scanDiffContent, scanAll } from './p1RiskScanner.js';
export { runValidation } from './p1ValidationRunner.js';

export { parseReport, scanRisks, computeVerdict, buildCommitPacket, buildReviewResult };
export type { ReviewResult, ReviewOptions, CheckResult, ParsedReport };
