# CHANTER SafeCommit Lite v0.2

Local developer utility to verify AI-agent implementation reports before committing code.

## Purpose

SafeCommit Lite runs a whitelist of safe terminal review checks inside a target repository, compares the actual results against an agent report, detects risk signals, and outputs a final commit safety verdict with a copy-paste readiness summary.

## Installation

```bash
cd chanter-safecommit-lite
npm install
npm run build
```

## Usage

### Review with a report file

```bash
node dist\src\cli.js review \
  --repo "../my-project" \
  --report "./agent-report.txt" \
  --scope "add user auth module"
```

### Review with inline report text

```bash
node dist\src\cli.js review \
  --repo "../my-project" \
  --report-text "All tests passed. Added login form component. No shell execution added." \
  --scope "add user auth module"
```

### JSON output

```bash
node dist\src\cli.js review \
  --repo "../my-project" \
  --report "./agent-report.txt" \
  --scope "add auth" \
  --json \
  --output "./review-result.json"
```

### Example: Clean report (expected SAFE_TO_COMMIT)

Create `agent-report.txt`:
```
All tests passed.
npm run typecheck passed.
npm test passed.
npm run build passed.
git diff --check passed.
No shell execution added.
No external APIs added.
No auto commit.
Scope: add user auth module.
```

Run:
```bash
node dist\src\cli.js review --repo "." --report "./agent-report.txt" --scope "add user auth"
```

### Example: Bad report (expected BLOCKED)

Create `bad-report.txt`:
```
Added shell execution.
Added external API integration.
Approval bypass added.
```

Run:
```bash
node dist\src\cli.js review --repo "." --report "./bad-report.txt"
```

Example output:
```
FINAL VERDICT:        BLOCKED
Human inspection required: YES
Commit recommendation:     NO

Risks found: 3 (3 severe)
  [SEVERE] SHELL_EXECUTION: Detected mention of shell execution
  [SEVERE] EXTERNAL_API: Detected mention of external api
  [SEVERE] APPROVAL_BYPASS: Detected mention of approval bypass
```

## Output Sections (Terminal Report)

1. **Verdict** — Final safety determination (BLOCKED / NEEDS_REVIEW / SAFE_TO_REVIEW / SAFE_TO_COMMIT)
2. **Scope** — Expected vs reported scope comparison with match status
3. **Changed Files Summary** — List of files modified in working tree
4. **Validation Detected/Missing** — Structured breakdown of detected checks, passed, failed, missing
5. **Risk Findings** — Security risks with severity, evidence, and explanations
6. **Recommended Next Action** — Human-readable guidance
7. **Copy-Paste Commit Readiness Summary** — Formatted block for ChatGPT, Operator, or review notes

## Verdicts

| Verdict | Meaning |
|---------|---------|
| `BLOCKED` | Do not commit. Fix failing checks and severe risks first. |
| `NEEDS_REVIEW` | Missing information or unclear scope. Manual review required. |
| `SAFE_TO_REVIEW` | Checks pass but human visual inspection still recommended. |
| `SAFE_TO_COMMIT` | All checks pass and report is consistent. Human should still inspect. |

## Commit Readiness Summary

The copy-paste readiness summary block includes:

- Final verdict
- Target repo path
- Scope match status
- Report consistency (AGREE/DISAGREE/UNCERTAIN)
- Checks run, passed, failed
- Changed file count with key files listed
- Risks found with severity breakdown
- Missing evidence list
- Human inspection required (always YES)
- Commit recommendation (YES only for SAFE_TO_COMMIT)

## Terminal Checks

The tool runs these whitelisted commands inside the target repo:

1. `git status --short` — Working tree status
2. `git diff --stat` — Changed files summary
3. `git diff --check` — Whitespace error check
4. `npm run typecheck` — TypeScript/type checking
5. `npm test` — Test suite
6. `npm run build` — Build compilation

## JSON Output Fields (v0.2)

In addition to existing fields (verdict, checks, changedFiles, risks, etc.), v0.2 adds:

- `validation` — Structured object with `detected`, `passed`, `failed`, `missing` arrays
- `scope` — Object with `expected`, `reported`, `match`, `message`
- `commitReadinessSummary` — Object with formatted `text` block and structured `fields`

## Safety Constraints

- No auto-commit, no git push, no deploy
- No arbitrary shell commands — whitelist only
- No command execution outside the selected repo
- No destructive commands
- No file writes inside the target repo
- No external network calls
- No auth/session/token handling
- No Operator integration in this phase
- No web UI, no desktop UI, no background worker

## Development

```bash
npm run typecheck  # TypeScript type checking
npm test           # Run tests (41 tests: 33 unit + 8 P0.2 integration)
npm run build      # Compile TypeScript
```

## License

MIT
