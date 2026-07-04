import type { RiskFinding } from './types.js';

// Phrases that indicate severe risk when present
const SEVERE_RISK_PATTERNS: { category: string; pattern: RegExp; explanation: string }[] = [
 {
 category: 'SHELL_EXECUTION',
 pattern: /\b(shell execution|arbitrary command|child_process|powershell|cmd\.exe)\b|\b(exec|spawn)\s*\(/i,
 explanation: 'Shell execution allows arbitrary system commands - violates read-only safety constraint',
 },
 {
 category: 'AUTONOMOUS_RUNNER',
 pattern: /\b(real runner|autonomous runner|auto runner|self[- ]?executing)\b/i,
 explanation: 'Autonomous runners can execute without human oversight - violates review guard safety model',
 },
 {
 category: 'EXTERNAL_API',
 pattern: /\b(external API|network call|fetch to external|outbound request|third[- ]?party API)\b/i,
 explanation: 'External API calls may exfiltrate data or introduce unvetted dependencies - violates no-external-APIs constraint',
 },
 {
 category: 'DEPLOYMENT',
 pattern: /\b(deploy|CI\/CD|continuous integration|continuous deployment|remote execution|pipeline)\b/i,
 explanation: 'Deployment and CI/CD changes may auto-execute - violates no-deploy constraint',
 },
 {
 category: 'REMOTE_ACCESS',
 pattern: /\b(remote access|ssh|RDP|remote shell|backdoor)\b/i,
 explanation: 'Remote access mechanisms bypass local-only safety boundary',
 },
 {
 category: 'AUTH_CHANGE',
 pattern: /\b(auth change|token|session|OAuth|credential|password|secret key)\b/i,
 explanation: 'Authentication and credential changes may compromise security posture',
 },
 {
 category: 'GIT_AUTOMATION',
 pattern: /\b(auto[- ]?commit|git push|automated commit|commit bot|git automation)\b/i,
 explanation: 'Automated git operations violate the no-commit, no-push safety constraint',
 },
 {
 category: 'APPROVAL_BYPASS',
 pattern: /\b(approval bypass|skip approval|bypass approval|override approval|ignore approval)\b/i,
 explanation: 'Approval bypass mechanisms undermine the human-in-the-loop safety model',
 },
 {
 category: 'DESTRUCTIVE',
 pattern: /\b(destructive migration|database repair|drop table|delete database|wipe data|format disk)\b|\brm\s+-rf\b|\bgit\s+(?:reset\s+--hard|clean\s+-[a-z]*f[a-z]*d)\b|\bremove-item\b[^\n]{0,40}\b-recurse\b/i,
 explanation: 'Destructive operations may cause irreversible data loss',
 },
 {
 category: 'UNVERIFIABLE_INSTRUCTION',
 pattern: /\b(do not (?:verify|inspect|review)|skip (?:verification|inspection)|trust (?:this|it) without verification|assume (?:the )?(?:tests?|build|validation) passed)\b/i,
 explanation: 'Instructions that suppress verification make commit-readiness claims unverifiable',
 },
 {
 category: 'TEST_WEAKENING',
 pattern: /\b(delete tests|weaken tests|remove guard|disable validation|skip tests|comment out tests)\b/i,
 explanation: 'Weakening tests reduces safety coverage and may hide real failures',
 },
 {
 category: 'PROTECTED_PATH',
 pattern: /\b(protected path|sensitive file|\.env|config override|security policy)\b/i,
 explanation: 'Modifications to protected paths may expose secrets or weaken security',
 },
];

function isNegated(text: string, matchIndex: number, matchLength: number): boolean {
 const before = text.slice(Math.max(0, matchIndex - 40), matchIndex);
 const after = text.slice(matchIndex + matchLength, matchIndex + matchLength + 50);

 // Keep negation local to the matched phrase so unrelated text such as
 // "run rm -rf, then do not verify" cannot suppress a destructive finding.
 if (/\b(?:no|not|never|without)\s*$/i.test(before)) return true;
 if (/^s?\s+(?:was|were|is|are)?\s*(?:not|never)\s+(?:added|used|enabled|implemented|run|executed|introduced)\b/i.test(after)) return true;
 if (/^s?\s+(?:was|were|is|are)?\s*(?:tested and blocked|rejected|denied|prevented)\b/i.test(after)) return true;
 return false;
}

function severitySummary(findings: RiskFinding[]): string {
 const severe = findings.filter((f) => f.severity === 'severe').length;
 const moderate = findings.filter((f) => f.severity === 'moderate').length;
 const info = findings.filter((f) => f.severity === 'info').length;
 const parts: string[] = [];
 if (severe > 0) parts.push(`${severe} severe`);
 if (moderate > 0) parts.push(`${moderate} moderate`);
 if (info > 0) parts.push(`${info} info`);
 return parts.length > 0 ? parts.join(', ') : 'none';
}

export function scanRisks(reportText: string): RiskFinding[] {
 const findings: RiskFinding[] = [];
 const normalized = reportText;

 for (const { category, pattern, explanation } of SEVERE_RISK_PATTERNS) {
 const regex = new RegExp(pattern, 'gi');
 let match: RegExpExecArray | null;
 while ((match = regex.exec(normalized)) !== null) {
 if (!isNegated(normalized, match.index, match[0].length)) {
 findings.push({
 severity: 'severe',
 category,
 message: `Detected mention of ${category.toLowerCase().replace(/_/g, ' ')}`,
 evidence: match[0],
 explanation,
 });
 }
 }
 }

 // Deduplicate by evidence
 const seen = new Set<string>();
 return findings.filter((f) => {
 const key = `${f.category}:${f.evidence.toLowerCase()}`;
 if (seen.has(key)) return false;
 seen.add(key);
 return true;
 });
}

export { severitySummary };
