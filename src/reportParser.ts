import type { ReportClaim } from './types.js';

export interface ParsedReport {
  rawText: string;
  claims: ReportClaim[];
  mentionsTestsPassed: boolean;
  mentionsBuildPassed: boolean;
  mentionsTypecheckPassed: boolean;
  mentionsScope: boolean;
  scopeDescription?: string;
  isVague: boolean;
}

const TEST_PASS_PATTERNS = [
  /test[s]?\s+passed/i,
  /all\s+test[s]?\s+passed/i,
  /test[s]?\s+pass/i,
  /npm\s+test\s+passed/i,
  /test[s]?\s+green/i,
  /test[s]?\s+succeeded/i,
  /test[s]?\s+successfully/i,
  /test[s]?\s+completed\s+successfully/i,
];

const TEST_FAIL_PATTERNS = [
  /test[s]?\s+failed/i,
  /test[s]?\s+failing/i,
  /npm\s+test\s+failed/i,
];

const BUILD_PASS_PATTERNS = [
  /build\s+passed/i,
  /build\s+succeed/i,
  /build\s+complete/i,
  /npm\s+run\s+build\s+passed/i,
  /build\s+green/i,
  /build\s+successfully/i,
  /build\s+completed\s+successfully/i,
];

const BUILD_FAIL_PATTERNS = [
  /build\s+failed/i,
  /build\s+error/i,
];

const TYPECHECK_PASS_PATTERNS = [
  /typecheck\s+passed/i,
  /typecheck\s+pass/i,
  /type[-\s]?check\s+passed/i,
  /type[-\s]?check\s+pass/i,
  /no\s+type\s+errors/i,
  /type[s]?\s+clean/i,
  /typecheck\s+successfully/i,
];

const TYPECHECK_FAIL_PATTERNS = [
  /typecheck\s+failed/i,
  /type\s+errors?\s+found/i,
  /type[-\s]?check\s+failed/i,
];

const SCOPE_PATTERNS = [
  /scope:\s*(.+)/i,
  /expected\s+scope:\s*(.+)/i,
  /changes\s+are\s+within\s+scope\s+of\s*(.+)/i,
  /implement(?:ed|ing)\s*(?:the\s+)?(.+?)(?:\s*$|\s*\n)/i,
  /added\s*(?:the\s+)?(.+?)(?:\s*$|\s*\n)/i,
  /modified\s*(?:the\s+)?(.+?)(?:\s*$|\s*\n)/i,
  /feature:\s*(.+)/i,
  /what\s+was\s+done:\s*(.+)/i,
];

function extractClaims(text: string): ReportClaim[] {
  const claims: ReportClaim[] = [];
  const sentences = text.split(/[.!?\n]+/).map((s) => s.trim()).filter(Boolean);

  for (const sentence of sentences) {
    let type: ReportClaim['type'] = 'other';
    let confidence: ReportClaim['confidence'] = 'low';

    if (TEST_PASS_PATTERNS.some((p) => p.test(sentence))) {
      type = 'test';
      confidence = 'high';
    } else if (TEST_FAIL_PATTERNS.some((p) => p.test(sentence))) {
      type = 'test';
      confidence = 'high';
    } else if (BUILD_PASS_PATTERNS.some((p) => p.test(sentence))) {
      type = 'build';
      confidence = 'high';
    } else if (BUILD_FAIL_PATTERNS.some((p) => p.test(sentence))) {
      type = 'build';
      confidence = 'high';
    } else if (TYPECHECK_PASS_PATTERNS.some((p) => p.test(sentence))) {
      type = 'typecheck';
      confidence = 'high';
    } else if (TYPECHECK_FAIL_PATTERNS.some((p) => p.test(sentence))) {
      type = 'typecheck';
      confidence = 'high';
    } else if (SCOPE_PATTERNS.some((p) => p.test(sentence))) {
      type = 'scope';
      confidence = 'medium';
    }

    // Reduce confidence for vague language
    const vagueWords = ['seems', 'appears', 'probably', 'maybe', 'likely', 'should be', 'might'];
    if (vagueWords.some((w) => sentence.toLowerCase().includes(w))) {
      confidence = confidence === 'high' ? 'medium' : 'low';
    }

    if (type !== 'other' || sentence.length > 10) {
      claims.push({ type, text: sentence, confidence });
    }
  }

  return claims;
}

function isReportVague(text: string, claims: ReportClaim[]): boolean {
  const hasSpecificClaims = claims.some((c) => c.confidence === 'high');
  const wordCount = text.split(/\s+/).length;
  const hasFileList = /\.[a-z]{2,4}\b/.test(text);
  const hasCommandOutput = /(exitCode|stdout|stderr|PASS|FAIL)/i.test(text);

  if (!hasSpecificClaims && wordCount < 30) return true;
  if (!hasFileList && !hasCommandOutput && wordCount < 50) return true;
  return false;
}

export function parseReport(text: string): ParsedReport {
  const claims = extractClaims(text);

  const mentionsTestsPassed =
    TEST_PASS_PATTERNS.some((p) => p.test(text)) &&
    !TEST_FAIL_PATTERNS.some((p) => p.test(text));

  const mentionsBuildPassed =
    BUILD_PASS_PATTERNS.some((p) => p.test(text)) &&
    !BUILD_FAIL_PATTERNS.some((p) => p.test(text));

  const mentionsTypecheckPassed =
    TYPECHECK_PASS_PATTERNS.some((p) => p.test(text)) &&
    !TYPECHECK_FAIL_PATTERNS.some((p) => p.test(text));

  let mentionsScope = false;
  let scopeDescription: string | undefined;

  for (const pattern of SCOPE_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      mentionsScope = true;
      const captured = (match[1] ?? match[2])?.trim();
      if (captured && captured.length > 1) {
        scopeDescription = captured;
        break;
      }
    }
  }

  return {
    rawText: text,
    claims,
    mentionsTestsPassed,
    mentionsBuildPassed,
    mentionsTypecheckPassed,
    mentionsScope,
    scopeDescription,
    isVague: isReportVague(text, claims),
  };
}
