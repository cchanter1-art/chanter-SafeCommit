import type { P1Verdict, P1RiskFinding, P1BlockedPath, P1ValidationResult, SafeCommitConfig } from './p1types.js';

interface VerdictInput {
  isGitRepo: boolean;
  diffCheckPassed: boolean;
  changedFileCount: number;
  risks: P1RiskFinding[];
  blockedPaths: P1BlockedPath[];
  validationConfigured: boolean;
  validationPassed: boolean;
  validationResults: P1ValidationResult[];
  config: SafeCommitConfig;
}

interface VerdictOutput {
  verdict: P1Verdict;
  reason: string;
  warnings: string[];
  blockers: string[];
  recommendedNextAction: string;
}

export function computeP1Verdict(input: VerdictInput): VerdictOutput {
  const warnings: string[] = [];
  const blockers: string[] = [];

  // === RED conditions (blockers) ===

  if (!input.isGitRepo) {
    return red('Target path is not a valid git repository.', [], ['Not a git repository']);
  }

  // Blocked paths (secrets, keys, etc.)
  const severeBlocked = input.blockedPaths.filter((bp) => bp.severity === 'severe');
  if (severeBlocked.length > 0) {
    const paths = severeBlocked.map((bp) => bp.path).join(', ');
    blockers.push(`Blocked paths detected: ${paths}`);
  }

  // Conflict markers
  const hasConflictMarkers = input.risks.some((r) => r.category === 'CONFLICT_MARKER');
  if (hasConflictMarkers) {
    blockers.push('Git conflict markers detected — resolve before committing.');
  }

  // Suspicious wording
  const suspiciousWording = input.risks.filter((r) => r.category === 'SUSPICIOUS_WORDING');
  for (const sw of suspiciousWording) {
    blockers.push(sw.message);
  }

  // Diff check failure
  if (!input.diffCheckPassed) {
    blockers.push('git diff --check failed — whitespace or formatting issues detected.');
  }

  // Validation failure
  const failedValidation = input.validationResults.filter((v) => v.status === 'FAIL' || v.status === 'ERROR');
  if (failedValidation.length > 0) {
    const cmds = failedValidation.map((v) => v.command).join(', ');
    blockers.push(`Validation command(s) failed: ${cmds}`);
  }

  if (blockers.length > 0) {
    return red(
      `Review blocked: ${blockers[0]}${blockers.length > 1 ? ` (+${blockers.length - 1} more)` : ''}`,
      warnings,
      blockers
    );
  }

  // === YELLOW conditions (warnings that need human attention) ===

  // Validation not configured AND file count is significant
  if (!input.validationConfigured && input.changedFileCount > 5) {
    warnings.push(`Validation is not configured and ${input.changedFileCount} files changed — human review required.`);
  }

  // Moderate blocked paths (dist, cache, lock files, etc.)
  const moderateBlocked = input.blockedPaths.filter((bp) => bp.severity === 'moderate');
  if (moderateBlocked.length > 0) {
    const paths = moderateBlocked.map((bp) => bp.path).join(', ');
    warnings.push(`Files needing human review: ${paths}`);
  }

  // Large file count (with or without config)
  if (input.changedFileCount > 20) {
    warnings.push(`${input.changedFileCount} files changed — large change requires human review.`);
  }

  // Missing validation scripts (config present but scripts not found)
  const missingValidation = input.validationResults.filter((v) => v.status === 'MISSING');
  if (missingValidation.length > 0) {
    const cmds = missingValidation.map((v) => v.command).join(', ');
    warnings.push(`Validation scripts not found: ${cmds}`);
  }

  if (warnings.length > 0) {
    return yellow(
      `Warnings present: ${warnings[0]}${warnings.length > 1 ? ` (+${warnings.length - 1} more)` : ''}`,
      warnings,
      blockers
    );
  }

  // === GREEN conditions ===

  // Clean repo
  if (input.changedFileCount === 0) {
    return {
      verdict: 'GREEN',
      reason: 'No changes detected. Working tree is clean.',
      warnings: [],
      blockers: [],
      recommendedNextAction: 'Nothing to commit. Working directory is clean.',
    };
  }

  // Validation configured and passed
  if (input.validationConfigured && input.validationPassed) {
    return {
      verdict: 'GREEN',
      reason: `All checks passed. ${input.changedFileCount} file(s) changed. Advisory: review diff before manual commit.`,
      warnings: [],
      blockers: [],
      recommendedNextAction:
        'All automated checks passed. Review the diff and commit manually if satisfied. SafeCommit never auto-commits.',
    };
  }

  // Low risk: no config but few files, no blocked paths, diff-check passes
  return {
    verdict: 'GREEN',
    reason: `Low risk: no blocked paths, diff-check passes, only ${input.changedFileCount} file(s) changed. Validation not configured but risk profile is low.`,
    warnings: [],
    blockers: [],
    recommendedNextAction:
      'Low-risk change. Review the diff manually before committing. Consider adding safecommit.config.json for full trust.',
  };
}

function red(reason: string, warnings: string[], blockers: string[]): VerdictOutput {
  return {
    verdict: 'RED',
    reason,
    warnings,
    blockers,
    recommendedNextAction: `Do not commit. Resolve blockers before proceeding: ${blockers.join('; ')}`,
  };
}

function yellow(reason: string, warnings: string[], blockers: string[]): VerdictOutput {
  return {
    verdict: 'YELLOW',
    reason,
    warnings,
    blockers,
    recommendedNextAction:
      `Review warnings before committing: ${warnings[0]}${warnings.length > 1 ? ` (+${warnings.length - 1} more)` : ''}`,
  };
}
