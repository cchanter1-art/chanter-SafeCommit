# How CHANTER Repos Should Use SafeCommit

SafeCommit P1.1 is an **advisory review assistant** — it is NOT a commit gate.

## Workflow

### 1. Manual validation first
Run your project's own tests, type checks, and builds:
```bash
npm test
npm run typecheck
npm run build
```
Fix any failures before proceeding.

### 2. SafeCommit advisory review second
```bash
safecommit review --repo .
```
SafeCommit runs read-only git checks, scans for risky paths, and produces an advisory report. It never modifies your repo, never commits, and never grants approval.

### 3. Human review before commit
Read the SAFE_COMMIT_REPORT.md. Review every changed file. The verdict is advisory only — GREEN does not mean "safe to auto-commit". It means "low automated risk detected, still needs human eyes".

### 4. Commit manually
```bash
git add <files>
git commit -m "your message"
```
SafeCommit never performs git add, git commit, or git push.

## Advisory Contract

SafeCommit writes `ADVISORY_CONTRACT.json` alongside the review reports. This is a stable, machine-readable summary designed for CHANTER Operator and Loop Governor integration.

Key fields:
| Field | Always |
|-------|--------|
| `mode` | `ADVISORY_ONLY` |
| `isCommitGate` | `false` |
| `commitApproval` | `NOT_GRANTED` |
| `commitRecommendation` | `REVIEW_RECOMMENDED` |

These fields are **contractually guaranteed** to never change to a permissive value. Operator can rely on them for safety decisions.

## What SafeCommit Is NOT

- ❌ A commit gatekeeper
- ❌ An autonomous commit authority
- ❌ A replacement for code review
- ❌ A CI/CD pipeline step that blocks merges
- ❌ A deployment validator

## What SafeCommit IS

- ✅ A local, read-only advisory review tool
- ✅ A risk scanner for secrets, credentials, and dangerous patterns
- ✅ Evidence collection for human decision-making
- ✅ A contract provider for downstream automation (Operator, Loop Governor)
