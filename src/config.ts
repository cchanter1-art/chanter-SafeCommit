import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { SafeCommitConfig } from './p1types.js';
import { DEFAULT_CONFIG } from './p1types.js';

/**
 * Load safecommit.config.json from the target repo root.
 * Returns null if the config file does not exist.
 * Returns the default config merged with user overrides if it does.
 */
export function loadConfig(repoPath: string): SafeCommitConfig {
  const configPath = join(repoPath, 'safecommit.config.json');

  if (!existsSync(configPath)) {
    return { ...DEFAULT_CONFIG };
  }

  try {
    const raw = readFileSync(configPath, 'utf-8');
    const userConfig = JSON.parse(raw) as Partial<SafeCommitConfig>;

    return {
      validationCommands: userConfig.validationCommands ?? DEFAULT_CONFIG.validationCommands,
      ignoredPaths: userConfig.ignoredPaths ?? DEFAULT_CONFIG.ignoredPaths,
      reportDir: userConfig.reportDir ?? DEFAULT_CONFIG.reportDir,
    };
  } catch (err) {
    // Invalid JSON → fall back to defaults
    console.error(`Warning: Failed to parse safecommit.config.json: ${err instanceof Error ? err.message : String(err)}`);
    return { ...DEFAULT_CONFIG };
  }
}

/**
 * Check whether a config file exists in the repo (vs using defaults).
 */
export function configExists(repoPath: string): boolean {
  return existsSync(join(repoPath, 'safecommit.config.json'));
}

/**
 * Resolve the report output directory.
 * If relative, resolves against repoPath.
 */
export function resolveReportDir(config: SafeCommitConfig, repoPath: string): string {
  const dir = config.reportDir ?? DEFAULT_CONFIG.reportDir!;
  if (dir.startsWith('/') || /^[A-Za-z]:\\/.test(dir)) {
    return dir;
  }
  return resolve(repoPath, dir);
}
