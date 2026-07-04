import type {
 CommitPacket,
 ReviewResult,
 Verdict,
 CheckResult,
 RiskFinding,
 ValidationSection,
 ScopeInfo,
 CommitReadinessSummary,
 EvidenceConfidence,
} from './types.js';

export function buildCommitPacket(
 repoPath: string,
 verdict: Verdict,
 checks: CheckResult[],
 risks: RiskFinding[],
 missingEvidence: string[],
 reportConsistency: 'AGREE' | 'DISAGREE' | 'UNCERTAIN',
 changedFiles: string[],
 validation: ValidationSection,
 scope: ScopeInfo,
 evidenceConfidence: EvidenceConfidence = legacyEvidenceConfidence(),
 blockers: string[] = [],
 warnings: string[] = []
): CommitPacket {
 const timestamp = new Date().toISOString();
 const suggestedCommitMessage = generateCommitMessage(verdict, checks, changedFiles);

 const commitReadinessSummary = buildCommitReadinessSummary(
 repoPath, verdict, checks, risks, missingEvidence,
 reportConsistency, changedFiles, scope, evidenceConfidence, blockers, warnings
 );

 return {
 repoPath,
 timestamp,
 verdict,
 changedFiles,
 checks,
 risks,
 missingEvidence,
 suggestedCommitMessage,
 reportConsistency,
 humanInspectionRequired: true,
 commitRecommendation: verdict === 'SAFE_TO_COMMIT' ? 'YES' : 'NO',
 validation,
 scope,
 commitReadinessSummary,
 evidenceConfidence,
 blockers,
 warnings,
 };
}

function buildCommitReadinessSummary(
 repoPath: string,
 verdict: Verdict,
 checks: CheckResult[],
 risks: RiskFinding[],
 missingEvidence: string[],
 reportConsistency: 'AGREE' | 'DISAGREE' | 'UNCERTAIN',
 changedFiles: string[],
 scope: ScopeInfo,
 evidenceConfidence: EvidenceConfidence,
 blockers: string[],
 warnings: string[]
): CommitReadinessSummary {
 const checksPassed = checks.filter((c) => c.status === 'PASS').length;
 const checksFailed = checks.filter((c) => c.status === 'FAIL' || c.status === 'ERROR').length;
 const checksRun = checks.map((c) => c.command);
 const keyChangedFiles = changedFiles.slice(0, 10);

 const riskSeverity = (() => {
 const sev = risks.filter((r) => r.severity === 'severe').length;
 const mod = risks.filter((r) => r.severity === 'moderate').length;
 if (sev > 0) return `${sev} severe`;
 if (mod > 0) return `${mod} moderate`;
 if (risks.length > 0) return 'info only';
 return 'none';
 })();

 const fields = {
 verdict,
 repoPath,
 scope: scope.message,
 checksRun,
 checksPassed,
 checksFailed,
 changedFileCount: changedFiles.length,
 keyChangedFiles,
 risksFound: risks.length,
 riskSeverity,
 missingEvidence,
 humanInspectionRequired: true,
 commitRecommendation: verdict === 'SAFE_TO_COMMIT' ? ('YES' as const) : ('NO' as const),
 reportConsistency,
 evidenceConfidence,
 blockers,
 warnings,
 };

 // Build copy-paste text block
 const lines: string[] = [];
 const sep = '-'.repeat(60);

 lines.push(sep);
 lines.push('CHANTER SafeCommit Lite - COMMIT READINESS SUMMARY');
 lines.push(sep);
 lines.push('');
 lines.push(`FINAL VERDICT: ${verdict}`);
 lines.push(`REPO: ${repoPath}`);
 lines.push(`SCOPE: ${scope.message}`);
 lines.push(`REPORT CONSISTENCY: ${reportConsistency}`);
 lines.push('');
 lines.push('--- EVIDENCE CONFIDENCE ---');
 lines.push(`${evidenceConfidence.level} (${evidenceConfidence.score}/100)`);
 lines.push(evidenceConfidence.summary);
 lines.push('');
 lines.push('--- VALIDATION ---');
 lines.push(`Checks run: ${checksRun.join(', ')}`);
 lines.push(`Checks passed: ${checksPassed} / ${checksPassed + checksFailed}`);
 lines.push(`Checks failed: ${checksFailed}`);
 if (changedFiles.length > 0) {
 lines.push(`Changed files: ${changedFiles.length}`);
 for (const f of keyChangedFiles) {
 lines.push(` - ${f}`);
 }
 } else {
 lines.push(`Changed files: 0 (none detected)`);
 }
 lines.push('');
 lines.push('--- RISKS ---');
 if (risks.length === 0) {
 lines.push('No risks detected.');
 } else {
 lines.push(`Risks found: ${risks.length} (${riskSeverity})`);
 for (const r of risks) {
 lines.push(` [${r.severity.toUpperCase()}] ${r.category}: ${r.message}`);
 lines.push(` Evidence: "${r.evidence}"`);
 }
 }
 lines.push('');
 lines.push('--- BLOCKERS / WARNINGS ---');
 if (blockers.length === 0 && warnings.length === 0) {
 lines.push('None.');
 } else {
 for (const blocker of blockers) lines.push(` BLOCKER: ${blocker}`);
 for (const warning of warnings) lines.push(` WARNING: ${warning}`);
 }
 lines.push('');
 lines.push('--- MISSING EVIDENCE ---');
 if (missingEvidence.length === 0) {
 lines.push('None - all expected evidence is present.');
 } else {
 for (const me of missingEvidence) {
 lines.push(` - ${me}`);
 }
 }
 lines.push('');
 lines.push('--- DECISION ---');
 lines.push(`Human inspection required: YES`);
 lines.push(`Commit recommendation: ${verdict === 'SAFE_TO_COMMIT' ? 'YES' : 'NO'}`);
 lines.push('');
 lines.push(sep);

 return { text: lines.join('\n'), fields };
}

function generateCommitMessage(verdict: Verdict, _checks: CheckResult[], changedFiles: string[]): string | undefined {
 if (verdict === 'BLOCKED') return undefined;

 const fileCount = changedFiles.length;
 if (fileCount === 0) return undefined;

 const prefix = verdict === 'SAFE_TO_COMMIT' ? 'feat:' : 'wip:';
 const scope = inferScope(changedFiles);
 const summary = changedFiles.length === 1
 ? `update ${changedFiles[0].replace(/\//g, '-')}`
 : `update ${fileCount} files`;

 return `${prefix}${scope ? `(${scope})` : ''} ${summary}`;
}

function inferScope(files: string[]): string | undefined {
 const dirs = files
 .map((f) => f.split('/')[0])
 .filter((d) => d && !d.startsWith('.'));

 if (dirs.length === 0) return undefined;

 // Find most common directory
 const counts = new Map<string, number>();
 for (const d of dirs) {
 counts.set(d, (counts.get(d) || 0) + 1);
 }
 const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
 return sorted[0]?.[0];
}

function legacyEvidenceConfidence(): EvidenceConfidence {
 return {
 level: 'MEDIUM',
 score: 50,
 summary: 'MEDIUM confidence (50/100): legacy caller did not provide P0.3 evidence evaluation.',
 checks: [],
 };
}

export function buildReviewResult(
 repoPath: string,
 verdict: Verdict,
 checks: CheckResult[],
 reportConsistency: 'AGREE' | 'DISAGREE' | 'UNCERTAIN',
 changedFiles: string[],
 risks: RiskFinding[],
 missingEvidence: string[],
 commitPacket: CommitPacket
): ReviewResult {
 const timestamp = new Date().toISOString();

 const recommendedNextAction = (() => {
 switch (verdict) {
 case 'BLOCKED':
 return commitPacket.blockers.length > 0
 ? `Do not commit. Resolve: ${commitPacket.blockers[0]}`
 : 'Do not commit. Fix failing checks and severe risks before proceeding.';
 case 'NEEDS_REVIEW':
 return commitPacket.warnings.length > 0
 ? `Clarify or verify: ${commitPacket.warnings[0]}`
 : 'Review missing evidence and scope mismatch before proceeding.';
 case 'SAFE_TO_REVIEW':
 return 'All checks pass, but human visual inspection is still required before committing.';
 case 'SAFE_TO_COMMIT':
 return 'All checks pass and report is consistent. Human should still inspect before committing.';
 }
 })();

 return {
 projectPath: repoPath,
 timestamp,
 verdict,
 checks,
 reportConsistency,
 changedFiles,
 risks,
 missingEvidence,
 recommendedNextAction,
 suggestedCommitMessage: commitPacket.suggestedCommitMessage,
 commitPacket,
 validation: commitPacket.validation,
 scope: commitPacket.scope,
 commitReadinessSummary: commitPacket.commitReadinessSummary,
 evidenceConfidence: commitPacket.evidenceConfidence,
 blockers: commitPacket.blockers,
 warnings: commitPacket.warnings,
 };
}
