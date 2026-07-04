import type { RiskFinding } from './types.js';

// Phrases that indicate severe risk when present
const SEVERE_RISK_PATTERNS: { category: string; pattern: RegExp }[] = [
  { category: 'SHELL_EXECUTION', pattern: /\b(shell execution|arbitrary command|child_process|exec\(|spawn\()\b/i },
  { category: 'AUTONOMOUS_RUNNER', pattern: /\b(real runner|autonomous runner|auto runner|self[- ]?executing)\b/i },
  { category: 'EXTERNAL_API', pattern: /\b(external API|network call|fetch to external|outbound request|third[- ]?party API)\b/i },
  { category: 'DEPLOYMENT', pattern: /\b(deploy|CI\/CD|continuous integration|continuous deployment|remote execution|pipeline)\b/i },
  { category: 'REMOTE_ACCESS', pattern: /\b(remote access|ssh|RDP|remote shell|backdoor)\b/i },
  { category: 'AUTH_CHANGE', pattern: /\b(auth change|token|session|OAuth|credential|password|secret key)\b/i },
  { category: 'GIT_AUTOMATION', pattern: /\b(auto[- ]?commit|git push|automated commit|commit bot|git automation)\b/i },
  { category: 'APPROVAL_BYPASS', pattern: /\b(approval bypass|skip approval|bypass approval|override approval|ignore approval)\b/i },
  { category: 'DESTRUCTIVE', pattern: /\b(destructive migration|database repair|drop table|delete database|wipe data)\b/i },
  { category: 'TEST_WEAKENING', pattern: /\b(delete tests|weaken tests|remove guard|disable validation|skip tests|comment out tests)\b/i },
  { category: 'PROTECTED_PATH', pattern: /\b(protected path|sensitive file|\.env|config override|security policy)\b/i },
];

// Negation patterns that should suppress false positives
const NEGATION_PATTERNS = [
  /\b(no|not|never|none|without|didn'?t|doesn'?t|wasn'?t|weren'?t|isn'?t|aren'?t)\b.{0,30}\b(shell execution|arbitrary command|external API|approval bypass|auto[- ]?commit|git push|deploy|remote access|destructive|delete tests)\b/i,
  /\b(shell execution|arbitrary command|external API|approval bypass|auto[- ]?commit|git push|deploy|remote access|destructive|delete tests)\b.{0,30}\b(no|not|never|none|without|didn'?t|doesn'?t|wasn'?t|weren'?t|isn'?t|aren'?t)\b/i,
  /\btested and blocked\b/i,
  /\bwas rejected\b/i,
  /\bwas denied\b/i,
  /\bwas prevented\b/i,
];

function isNegated(text: string, matchIndex: number, matchLength: number): boolean {
  // Check a window around the match for negation
  const windowStart = Math.max(0, matchIndex - 80);
  const windowEnd = Math.min(text.length, matchIndex + matchLength + 80);
  const window = text.slice(windowStart, windowEnd);

  return NEGATION_PATTERNS.some((p) => p.test(window));
}

export function scanRisks(reportText: string): RiskFinding[] {
  const findings: RiskFinding[] = [];
  const normalized = reportText;

  for (const { category, pattern } of SEVERE_RISK_PATTERNS) {
    const regex = new RegExp(pattern, 'gi');
    let match: RegExpExecArray | null;
    while ((match = regex.exec(normalized)) !== null) {
      if (!isNegated(normalized, match.index, match[0].length)) {
        findings.push({
          severity: 'severe',
          category,
          message: `Detected mention of ${category.toLowerCase().replace(/_/g, ' ')}`,
          evidence: match[0],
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
