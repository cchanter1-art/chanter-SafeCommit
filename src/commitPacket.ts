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
import { extractChangeSummary } from './changedFiles.js';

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
 const changes = extractChangeSummary(checks);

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
 commitRecommendation: 'NO',
 commitApproval: 'NOT_GRANTED',
 changes,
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
 commitRecommendation: 'NO' as const,
 commitApproval: 'NOT_GRANTED' as const,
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
 lines.push('No report-text risks detected. The diff still requires human review.');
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
 lines.push('No automated evidence gaps detected. Human review remains required.');
 } else {
 for (const me of missingEvidence) {
 lines.push(` - ${me}`);
 }
 }
 lines.push('');
 lines.push('--- DECISION ---');
 lines.push(`Human inspection required: YES`);
 lines.push('Commit recommendation: NO');
 lines.push('COMMIT APPROVAL: NOT_GRANTED');
 lines.push('');
 lines.push(sep);

 return { text: lines.join('\n'), fields };
}

function generateCommitMessage(_verdict: Verdict, _checks: CheckResult[], _changedFiles: string[]): string | undefined {
 return undefined;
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
 case 'BLOCKED_UNSAFE_CHANGE':
 return commitPacket.blockers.length > 0
 ? `Do not commit. Resolve: ${commitPacket.blockers[0]}`
 : 'Do not commit. Fix failing checks and severe risks before proceeding.';
 case 'INSUFFICIENT_EVIDENCE':
 return commitPacket.warnings.length > 0
 ? `Clarify or verify: ${commitPacket.warnings[0]}`
 : 'Review missing evidence and scope mismatch before proceeding.';
 case 'VALIDATION_PASSED_REVIEW_REQUIRED':
 return 'Advisory validation passed. Human diff review and explicit approval are still required.';
 case 'NO_CHANGES_TO_REVIEW':
 return 'No changes were detected. There is nothing to approve or commit.';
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
 commitApproval: commitPacket.commitApproval,
 changes: commitPacket.changes,
 };
}
