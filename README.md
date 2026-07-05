# CHANTER SafeCommit Lite v0.2

Local advisory utility for reviewing repository changes and validation evidence. It never grants commit approval.

## Purpose

SafeCommit Lite inspects staged, unstaged, and untracked file evidence, compares optional validation results with an agent report, and produces a human-review summary. Validation success is not commit approval, and SafeCommit does not execute commits.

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

### JSON output to stdout

```bash
node dist\src\cli.js review \
  --repo "../my-project" \
  --report "./agent-report.txt" \
  --scope "add auth" \
  --json
```

### Example: Advisory validation (expected VALIDATION_PASSED_REVIEW_REQUIRED)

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
node dist\src\cli.js review --repo "." --report "./agent-report.txt" --scope "add user auth" --run-validation
```

### Example: Bad report (expected BLOCKED_UNSAFE_CHANGE)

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
FINAL VERDICT:        BLOCKED_UNSAFE_CHANGE
Human inspection required: YES
Commit recommendation:     NO

Risks found: 3 (3 severe)
  [SEVERE] SHELL_EXECUTION: Detected mention of shell execution
  [SEVERE] EXTERNAL_API: Detected mention of external api
  [SEVERE] APPROVAL_BYPASS: Detected mention of approval bypass
```

## Output Sections (Terminal Report)

1. **Verdict** — Advisory review state; never commit approval
2. **Scope** — Expected vs reported scope comparison with match status
3. **Changed Files Summary** — List of files modified in working tree
4. **Validation Detected/Missing** — Structured breakdown of detected checks, passed, failed, missing
5. **Risk Findings** — Security risks with severity, evidence, and explanations
6. **Recommended Next Action** — Human-readable guidance
7. **Copy-Paste Commit Readiness Summary** — Formatted block for ChatGPT, Operator, or review notes

## Verdicts

| Verdict | Meaning |
|---------|---------|
| `BLOCKED_UNSAFE_CHANGE` | Unsafe evidence or failing validation requires resolution and human review. |
| `INSUFFICIENT_EVIDENCE` | Missing or unverifiable evidence requires human review. |
| `VALIDATION_PASSED_REVIEW_REQUIRED` | Advisory validation passed; human review is still mandatory. |
| `NO_CHANGES_TO_REVIEW` | No changes were detected; nothing is approved. |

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
- Commit recommendation (always `NO` in advisory mode)
- Commit approval (always `NOT_GRANTED`)

## Terminal Checks

By default the tool runs only read-only Git evidence commands inside the target repo:

1. `git status --short` — Working tree status
2. `git ls-files --others --exclude-standard` — Complete untracked file list
3. `git diff --cached --name-status` — Staged file list
4. `git diff --name-status` — Unstaged file list
5. `git diff --cached --stat` — Staged summary
6. `git diff --stat` — Unstaged summary
7. `git diff --cached --check` — Staged whitespace check
8. `git diff --check` — Unstaged whitespace check

`--run-validation` explicitly opts into `npm run typecheck`, `npm test`, and `npm run build`. These are arbitrary target-repository package scripts, may mutate the target workspace, and are advisory evidence only. They never grant commit approval.

## JSON Output Fields (v0.2)

In addition to existing fields (verdict, checks, changedFiles, risks, etc.), v0.2 adds:

- `validation` — Structured object with `detected`, `passed`, `failed`, `missing` arrays
- `scope` — Object with `expected`, `reported`, `match`, `message`
- `commitReadinessSummary` — Object with formatted `text` block and structured `fields`

## Safety Constraints

- No commit, push, deploy, clean, delete, or history-rewrite commands
- No package scripts by default
- No SafeCommit output-file writes; JSON is emitted to stdout
- Protected and generated paths are blocked for explicit human review
- Package scripts execute only with `--run-validation` and must be reviewed separately for side effects
- No external network calls
- No auth/session/token handling
- No Operator integration
- No web UI, no desktop UI, no background worker

## Development

```bash
npm run typecheck  # TypeScript type checking
npm test           # Run the compiled test suite after a deliberate build
npm run build      # Compile TypeScript
```

## License

MIT
