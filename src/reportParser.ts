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
  /** P0.3 fields are optional so callers constructing P0.2 ParsedReport fixtures remain compatible. */
  reportedFiles?: string[];
  hasExplicitFileScope?: boolean;
  hasValidationEvidence?: boolean;
  hasSpecificValidationEvidence?: boolean;
  hasCompleteValidationEvidence?: boolean;
  mentionsHumanInspection?: boolean;
  commitRecommendationClaim?: 'YES' | 'NO' | 'NONE';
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

const HUMAN_INSPECTION_PATTERN =
  /\b(human (?:inspection|review)|manual(?:ly)? (?:inspect|inspection|review)|reviewed? (?:the )?(?:diff|changes)|visual inspection)\b/i;

const COMMIT_YES_PATTERN =
  /\b(safe to commit|ready (?:for|to) commit|commit recommendation\s*:\s*yes|can be committed)\b/i;

const COMMIT_NO_PATTERN =
  /\b(do not commit|not safe to commit|commit recommendation\s*:\s*no|commit is blocked)\b/i;

const EXPLICIT_FILE_SCOPE_PATTERN =
  /^\s*(?:#{1,6}\s*)?(?:files? changed|changed files?|files? modified|modified files?|file scope)\s*:?\s*$/im;

const FILE_PATH_PATTERN =
  /(?:^|[\s`"'(])((?:[A-Za-z]:)?(?:[\w.-]+[\\/])*[\w.-]+\.[A-Za-z0-9]+)(?=$|[\s`"'),:;])/g;

function extractReportedFiles(text: string): string[] {
  const files: string[] = [];
  let match: RegExpExecArray | null;

  while ((match = FILE_PATH_PATTERN.exec(text)) !== null) {
    const file = match[1].replace(/^\.\//, '').replace(/\\/g, '/');
    if (!files.includes(file)) files.push(file);
  }

  return files;
}

function hasSpecificValidationEvidence(text: string, validationClaimCount: number): boolean {
  const exactCommandWithResult =
    /\b(?:npm (?:run )?(?:typecheck|build|test)|git diff --check)\b[^\n.]{0,80}\b(?:pass(?:ed)?|fail(?:ed)?|exit(?:ed)?\s*(?:code)?\s*[=:]?\s*\d+|success(?:ful(?:ly)?)?)\b/i;
  const inspectableResult =
    /\b(?:exit\s*code|tests?\s*:\s*\d+|checks?\s*:\s*\d+|\d+\s+(?:tests?|checks?)\s+passed)\b/i;

  return exactCommandWithResult.test(text) || inspectableResult.test(text) || validationClaimCount >= 3;
}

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

  const validationClaimCount = [
    mentionsTestsPassed,
    mentionsBuildPassed,
    mentionsTypecheckPassed,
  ].filter(Boolean).length;
  const hasValidationEvidence =
    validationClaimCount > 0 || /\bvalidation\s*(?:results?|evidence)?\s*:/i.test(text);
  const hasCompleteValidationEvidence =
    validationClaimCount >= 3 ||
    /\b(?:all|required)\s+(?:validation\s+)?checks?\s+(?:passed|completed successfully)\b/i.test(text) ||
    /\b(?:[3-9]|\d{2,})\s*\/\s*(?:[3-9]|\d{2,})\s+(?:validation\s+)?checks?\s+passed\b/i.test(text);
  const reportedFiles = extractReportedFiles(text);
  const commitRecommendationClaim = COMMIT_NO_PATTERN.test(text)
    ? 'NO'
    : COMMIT_YES_PATTERN.test(text)
      ? 'YES'
      : 'NONE';

  return {
    rawText: text,
    claims,
    mentionsTestsPassed,
    mentionsBuildPassed,
    mentionsTypecheckPassed,
    mentionsScope,
    scopeDescription,
    isVague: isReportVague(text, claims),
    reportedFiles,
    hasExplicitFileScope: EXPLICIT_FILE_SCOPE_PATTERN.test(text),
    hasValidationEvidence,
    hasSpecificValidationEvidence: hasSpecificValidationEvidence(text, validationClaimCount),
    hasCompleteValidationEvidence,
    mentionsHumanInspection: HUMAN_INSPECTION_PATTERN.test(text),
    commitRecommendationClaim,
  };
}
