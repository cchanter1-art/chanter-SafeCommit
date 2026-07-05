import type { P1RiskFinding, P1BlockedPath } from './p1types.js';

/** Severity weights for risk categories */
const BLOCKED_PATH_RULES: Array<{
  test: (normalized: string, filename: string) => boolean;
  reason: string;
  severity: P1BlockedPath['severity'];
}> = [
  // Secrets and credentials
  {
    test: (_n, f) => f === '.env' || f.startsWith('.env.'),
    reason: 'Environment file — may contain secrets, tokens, or credentials',
    severity: 'severe',
  },
  {
    test: (n) => /(^|\/)(secrets?|credentials?)(\/|$)/.test(n) || /(^|\/)\.secrets?(\/|$)/.test(n),
    reason: 'Secrets/credentials directory or file',
    severity: 'severe',
  },
  {
    test: (_n, f) => /\.(pem|key|p12|pfx|cer|crt)$/i.test(f),
    reason: 'Private key or certificate file',
    severity: 'severe',
  },
  {
    test: (n) => /(^|\/)id_rsa($|\/)/.test(n) || /(^|\/)\.ssh(\/|$)/.test(n),
    reason: 'SSH private key or .ssh directory',
    severity: 'severe',
  },
  {
    test: (n) => /(^|\/)\.aws(\/|$)/.test(n),
    reason: 'AWS configuration — may contain credentials',
    severity: 'severe',
  },
  {
    test: (_n, f) => /\b(token|secret|credential|password|api[_-]?key)s?\.(json|yml|yaml|env|txt|conf|config)/i.test(f),
    reason: 'File name suggests secrets or credentials',
    severity: 'severe',
  },
  // Git internals
  {
    test: (n) => n.startsWith('.git/') || n === '.git',
    reason: 'Git internal file — should not be manually modified',
    severity: 'severe',
  },
  // Lock files
  {
    test: (_n, f) => f === 'package-lock.json' || f === 'yarn.lock' || f === 'pnpm-lock.yaml',
    reason: 'Lock file changed — dependency changes need human review',
    severity: 'moderate',
  },
  // Generated / dist / cache
  {
    test: (n) => /(^|\/)(dist|build|out|\.next|coverage|\.cache|tmp|temp)(\/|$)/.test(n),
    reason: 'Generated or cached artifact — should not be committed without review',
    severity: 'moderate',
  },
  {
    test: (_n, f) => /\.(log|cache|tmp)$/i.test(f),
    reason: 'Log/cache/temp file',
    severity: 'moderate',
  },
  // Binary files (detectable by extension)
  {
    test: (_n, f) => /\.(exe|dll|so|dylib|bin|dat|db|sqlite|sqlite3|zip|tar|gz|7z|rar|jpg|jpeg|png|gif|mp4|mp3|wav|ttf|woff|woff2|eot|ico|pdf|docx?|xlsx?|pptx?)$/i.test(f),
    reason: 'Binary file detected — cannot be reviewed as text diff',
    severity: 'moderate',
  },
];

/** Git conflict marker patterns to scan in diff output */
const CONFLICT_MARKER_PATTERNS = [
  /^[+]?<<<<<<< /m,
  /^[+]?=======$/m,
  /^[+]?>>>>>>> /m,
];

/** Suspicious wording patterns that should never appear in changed content */
const SUSPICIOUS_WORDING = [
  /\bgit\s+(add|commit|push)\b/i,
  /\brm\s+-rf\b/i,
  /\bgit\s+reset\s+--hard\b/i,
  /\bdeploy\b/i,
  /\bdestructive\b/i,
  /\bbypass\s+(approval|review|check)\b/i,
  /\bauto[-\s]?commit\b/i,
  /\bdrop\s+table\b/i,
  /\bdelete\s+(database|all\s+files)\b/i,
];

/**
 * Scan a list of changed file paths for risks.
 */
export function scanFilePaths(files: string[], ignoredPaths: string[]): {
  risks: P1RiskFinding[];
  blockedPaths: P1BlockedPath[];
} {
  const risks: P1RiskFinding[] = [];
  const blockedPaths: P1BlockedPath[] = [];
  const normalizedIgnored = ignoredPaths.map((p) =>
    p.replace(/\\/g, '/').toLowerCase().replace(/\/$/, '')
  );

  for (const file of files) {
    const normalized = file.replace(/\\/g, '/').toLowerCase();
    const filename = normalized.split('/').pop() ?? normalized;

    // Skip ignored paths
    if (normalizedIgnored.some((ignored) => normalized.startsWith(ignored + '/') || normalized === ignored)) {
      continue;
    }

    for (const rule of BLOCKED_PATH_RULES) {
      if (rule.test(normalized, filename)) {
        const finding: P1RiskFinding = {
          severity: rule.severity,
          category: 'BLOCKED_PATH',
          message: rule.reason,
          file,
          evidence: file,
        };
        risks.push(finding);

        blockedPaths.push({
          path: file,
          reason: rule.reason,
          severity: rule.severity,
        });

        break; // One rule per file
      }
    }
  }

  // Large file count warning
  if (files.length > 50) {
    risks.push({
      severity: 'moderate',
      category: 'LARGE_CHANGE',
      message: `Large change detected: ${files.length} files changed. Requires human review.`,
      evidence: `${files.length} files`,
    });
  }

  return { risks, blockedPaths };
}

/**
 * Scan diff output text for conflict markers and suspicious wording.
 */
export function scanDiffContent(
  diffStat: string,
  diffNameOnly: string,
  diffCheckOutput: string,
  statusOutput: string,
  fullDiff = ''
): P1RiskFinding[] {
  const risks: P1RiskFinding[] = [];
  const combined = [diffStat, diffNameOnly, diffCheckOutput, statusOutput, fullDiff].join('\n');

  // Conflict markers
  for (const pattern of CONFLICT_MARKER_PATTERNS) {
    if (pattern.test(combined)) {
      risks.push({
        severity: 'severe',
        category: 'CONFLICT_MARKER',
        message: 'Git conflict markers detected in changed files — resolve conflicts before committing.',
        evidence: 'Conflict markers found in diff output',
      });
      break; // One conflict marker finding is enough
    }
  }

  // Suspicious wording
  for (const pattern of SUSPICIOUS_WORDING) {
    const match = combined.match(pattern);
    if (match) {
      risks.push({
        severity: 'severe',
        category: 'SUSPICIOUS_WORDING',
        message: `Suspicious wording detected: "${match[0]}" — may indicate destructive or unsafe operation.`,
        evidence: match[0],
      });
    }
  }

  return risks;
}

/**
 * Full P1.0 scan: file paths + diff content.
 */
export function scanAll(
  files: string[],
  ignoredPaths: string[],
  diffStat: string,
  diffNameOnly: string,
  diffCheckOutput: string,
  statusOutput: string,
  fullDiff = ''
): {
  risks: P1RiskFinding[];
  blockedPaths: P1BlockedPath[];
} {
  const fileScan = scanFilePaths(files, ignoredPaths);
  const diffScan = scanDiffContent(diffStat, diffNameOnly, diffCheckOutput, statusOutput, fullDiff);

  // Deduplicate by category + evidence
  const seen = new Set<string>();
  const allRisks = [...fileScan.risks, ...diffScan];

  return {
    risks: allRisks.filter((r) => {
      const key = `${r.category}:${r.evidence.toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
    blockedPaths: fileScan.blockedPaths,
  };
}
