# CHANTER SafeCommit Lite v0.1

Local developer utility to verify AI-agent implementation reports before committing code.

## Purpose

SafeCommit Lite runs a whitelist of safe terminal review checks inside a target repository, compares the actual results against an agent report, detects risk signals, and outputs a final commit safety verdict.

## Installation

```bash
cd chanter-safecommit-lite
npm install
npm run build
```

## Usage

### Review with a report file

```bash
npx safecommit review \
  --repo "../my-project" \
  --report "./agent-report.txt" \
  --scope "add user auth module"
```

### Review with inline report text

```bash
npx safecommit review \
  --repo "../my-project" \
  --report-text "All tests passed. Added login form component. No shell execution added."
  --scope "add user auth module"
```

### JSON output

```bash
npx safecommit review \
  --repo "../my-project" \
  --report "./agent-report.txt" \
  --json \
  --output "./review-result.json"
```

## Verdicts

| Verdict | Meaning |
|---------|---------|
| `BLOCKED` | Do not commit. Fix failing checks and risks first. |
| `NEEDS_REVIEW` | Missing information or unclear scope. Manual review required. |
| `SAFE_TO_REVIEW` | Checks pass but human visual inspection still recommended. |
| `SAFE_TO_COMMIT` | All checks pass and report is consistent. Human should still inspect. |

## Terminal Checks

The tool runs these whitelisted commands inside the target repo:

1. `git status --short`
2. `git diff --stat`
3. `git diff --check`
4. `npm run typecheck`
5. `npm test`
6. `npm run build`

## Safety Constraints

- No auto-commit, no git push, no deploy
- No arbitrary shell commands — whitelist only
- No command execution outside the selected repo
- No destructive commands
- No file writes inside the target repo
- No external network calls
- No auth/session/token handling

## Development

```bash
npm run typecheck  # TypeScript type checking
npm test           # Run tests
npm run build      # Compile TypeScript
```

## License

MIT
