# EnvArmor CLI 🛡️

[![npm version](https://img.shields.io/npm/v/envarmor-cli.svg?style=flat)](https://www.npmjs.com/package/envarmor-cli)
[![license](https://img.shields.io/npm/l/envarmor-cli.svg?style=flat)](LICENSE)
[![downloads](https://img.shields.io/npm/dm/envarmor-cli.svg?style=flat)](https://www.npmjs.com/package/envarmor-cli)

**EnvArmor CLI** is a professional, offline-first security scanner built to prevent API keys, database credentials, tokens, and high-entropy secrets from leaking into Git repositories or AI context windows.

* **GitHub Repository:** [github.com/AliRana30/EnvArmor](https://github.com/AliRana30/EnvArmor)
* **Web Dashboard:** [envarmor.vercel.app](https://envarmor.vercel.app)

---

## **Why EnvArmor?**

* **Zero-Configuration Git Hooks**: Automatically blocks commits locally containing sensitive keys.
* **Offline-First Security**: Scans are performed 100% locally on your machine. Your raw secrets never leave your filesystem.
* **Shannon Entropy Analysis**: Detects custom high-entropy credentials (like JWT tokens and custom hashes) in addition to static regex signatures.
* **Git History Scanner**: Scans previous commits and branches to find legacy secrets that might have been committed in the past.
* **Financial Exposure Projections**: Maps flagged findings to realistic per-incident abuse cost ranges to prioritize remediation.

---

## Install

```bash
npm install -g envarmor-cli
# or run without installing:
npx envarmor-cli scan
```

---

## Quick Start

```bash
# 1. Initialize pre-commit hook in your project
envarmor init

# 2. Scan your workspace
envarmor scan

# 3. Protect AI tools from reading secrets
envarmor protect
```

---

## Commands

### `envarmor scan [path]`
Scans files for hardcoded secrets and exposed credentials.

```bash
envarmor scan                    # Scan current directory
envarmor scan ./src              # Scan a subdirectory
envarmor scan --staged           # Scan only git-staged files (used by pre-commit hook)
envarmor scan --history          # Scan git history for leaked secrets
envarmor scan --history --since 2024-01-01
envarmor scan --fail-on-high     # Exit code 1 if HIGH/CRITICAL found (CI use)
envarmor scan --fail-on-detection # Exit code 1 if any finding
envarmor scan --json             # Write report to envarmor-report.json
envarmor scan --ci               # Force CI annotation output (GitHub Actions etc.)
```

**Detects:**
- Static patterns: AWS keys, Stripe keys, GitHub tokens, OpenAI keys, Anthropic keys, Supabase JWTs, SendGrid keys, Twilio tokens, database URLs
- Env key patterns: `DATABASE_URL`, `JWT_SECRET`, `NEXTAUTH_SECRET`, `OPENAI_API_KEY`, `STRIPE_SECRET_KEY`, `MONGO_URI`, and 60+ more
- High-entropy contextual secrets via Shannon entropy analysis
- Git history leaks across all commits

**Risk estimates** are realistic per-incident figures (not regulatory fines):

| Secret Type        | Risk Range  |
|--------------------|-------------|
| Database / Mongo   | $10 – $90   |
| Stripe / Payment   | $10 – $95   |
| AWS / Cloud        | $5 – $80    |
| Auth / JWT         | $5 – $70    |
| OpenAI / AI keys   | $5 – $75    |
| GitHub Token       | $0 – $25    |
| Email / SMTP       | $2 – $40    |

---

### `envarmor init`
Installs a git pre-commit hook that runs `envarmor scan --staged` before every commit. Works with both plain git hooks and Husky.

```bash
envarmor init
```

Creates:
- `.git/hooks/pre-commit` (or `.husky/pre-commit` if Husky is detected)
- `.envarmor` config file

---

### `envarmor protect`
Adds safety rules to AI coding tools so they never include secret values in suggestions.

```bash
envarmor protect
```

Updates:
- `.cursorignore` — Cursor AI
- `.claudeignore` — Claude Code / Antigravity
- `.aiexclude` — General AI CLI tools
- `.github/copilot-instructions.md` — GitHub Copilot
- `.gitignore` — adds `.env.local`, `.env.production`, `*.pem`, `*.key`, etc.

---

### `envarmor audit-ai`
Shows which AI tools are protected and which are not.

```bash
envarmor audit-ai
```

---

### `envarmor login --key <api-key>`
Links the CLI to the EnvArmor dashboard for syncing scan findings.

```bash
envarmor login --key ea_live_xxxxxxxxxxxx
```

API key is stored in `~/.envarmor/config.json`. Without a key the CLI works fully offline — scan findings are displayed locally only.

---

### `envarmor sanitize "<text>"`
Redacts any detected secrets in a string before sharing.

```bash
envarmor sanitize "my key is sk-abc123..."
# Output: my key is [REDACTED]
```

---

### `envarmor uninstall`
Removes the pre-commit hook.

---

### `envarmor pull` / `envarmor push`
Sync secrets with the EnvArmor cloud vault (requires login).

```bash
envarmor pull --env production --output file
envarmor push --env development
```

---

## Ignoring Lines

Add `// envarmor-ignore` to skip a specific line:

```js
const testKey = 'sk_test_abc123'; // envarmor-ignore
```

Add patterns to `.envarmorignore` to skip entire files or directories (same syntax as `.gitignore`).

---

## CI / CD Integration

### GitHub Actions

```yaml
- name: EnvArmor Secret Scan
  run: npx envarmor-cli scan --fail-on-high --ci
```

### Pre-commit (manual)

```bash
envarmor scan --staged --fail-on-detection
```

---

## Configuration

`.envarmor` file (created by `envarmor init`):

```json
{
  "version": 1,
  "ignore": ["node_modules", ".git", "dist", "build"]
}
```

**Environment variables:**

| Variable | Default | Description |
|---|---|---|
| `ENVARMOR_API_BASE_URL` | `https://envarmor.vercel.app/api/v1` | Override API endpoint |
| `ENVARMOR_SKIP` | — | Set to `1` to bypass the pre-commit hook |

---

## License

MIT © [Ali Rana](https://github.com/AliRana30)
