# Telegram Serverless — Agent Skill

Complete, production-grade **Agent Skill** for designing, building, debugging, migrating, and deploying Telegram bots and Mini Apps on **Telegram Serverless** (`core.telegram.org/bots/serverless`, `@tgcloud/cli` 0.3.0+, Bot API 9.4–10.5).

Follows the open [Agent Skills](https://agentskills.io) specification so it works out of the box with **Antigravity**, **OpenCode**, **Claude Code**, **Cursor**, **Codex**, **Gemini CLI**, **Windsurf**, **Cline**, **GitHub Copilot**, and 40+ other AI coding agents.

## Quick Install (`npx skills`)

### Install interactively (auto-detects your installed agents)
```bash
npx skills add valhalla803/telegram-serverless-skill
```

### Install globally for all projects
```bash
npx skills add valhalla803/telegram-serverless-skill -g
```

### Install for specific agents
```bash
# Antigravity
npx skills add valhalla803/telegram-serverless-skill -a antigravity

# OpenCode
npx skills add valhalla803/telegram-serverless-skill -a opencode

# Claude Code
npx skills add valhalla803/telegram-serverless-skill -a claude-code

# Cursor / Codex / Gemini CLI
npx skills add valhalla803/telegram-serverless-skill -a cursor -a codex -a gemini-cli
```

## Manual Installation (Copy Folder)

Clone or download `skills/telegram-serverless/` into your agent's skills directory:

| Agent | Project Path | Global Path |
| --- | --- | --- |
| **Universal / Antigravity / OpenCode / Cursor / Codex** | `.agents/skills/telegram-serverless/` | `~/.agents/skills/telegram-serverless/` |
| **Antigravity** | `.agents/skills/telegram-serverless/` | `~/.gemini/antigravity/skills/telegram-serverless/` |
| **OpenCode** | `.agents/skills/telegram-serverless/` | `~/.config/opencode/skills/telegram-serverless/` |
| **Claude Code** | `.claude/skills/telegram-serverless/` | `~/.claude/skills/telegram-serverless/` |
| **Gemini CLI** | `.agents/skills/telegram-serverless/` | `~/.gemini/skills/telegram-serverless/` |
| **Cursor** | `.agents/skills/telegram-serverless/` | `~/.cursor/skills/telegram-serverless/` |
| **Windsurf** | `.windsurf/skills/telegram-serverless/` | `~/.codeium/windsurf/skills/telegram-serverless/` |
| **GitHub Copilot** | `.agents/skills/telegram-serverless/` | `~/.copilot/skills/telegram-serverless/` |

Example manual install:
```bash
git clone https://github.com/valhalla803/telegram-serverless-skill.git /tmp/tg-skill
mkdir -p ~/.agents/skills ~/.gemini/antigravity/skills ~/.config/opencode/skills
cp -r /tmp/tg-skill/skills/telegram-serverless ~/.agents/skills/
cp -r /tmp/tg-skill/skills/telegram-serverless ~/.gemini/antigravity/skills/
cp -r /tmp/tg-skill/skills/telegram-serverless ~/.config/opencode/skills/
```

## What's Inside

```text
skills/telegram-serverless/
├── SKILL.md                                  # Core workflow, decision matrix, & gotchas
├── agents/
│   └── openai.yaml                           # Codex UI metadata
├── scripts/
│   └── lint-project.mjs                      # Credential-free static linter (tgcloud/ 0.3.0+ rules)
├── assets/examples/
│   ├── starter-bot/                          # Minimal bot: /start, callback button, SQLite, task
│   └── ci/
│       └── deploy.example.yml                # GitHub Actions deploy workflow using TGCLOUD_TOKEN
└── references/
    ├── architecture-and-runtime.md           # Project layout, V8 isolate limits, imports
    ├── sdk-and-storage.md                    # sdk/api, sdk/db (SQLite), kv, cache, fetch, tasks
    ├── rich-messages-and-ui.md               # Bot API 9.4-10.5 sendRichMessage, tables, styled buttons
    ├── bot-patterns-playbook.md              # Persistent file_id bundles, forced sub, RBAC, auto-delete
    ├── handlers-endpoints-miniapps.md        # Update handlers, Stars (XTR), Mini Apps, RPC, cron
    ├── cli-and-workflows.md                  # @tgcloud/cli commands, sandbox testing, migrations
    ├── troubleshooting.md                    # Symptom -> cause -> fix diagnostic table
    └── sources.md                            # Official sources, timeline, and verification log
```

## Offline Validation

Run the credential-free linter and syntax checks on the bundled starter bot or any of your own projects:

```bash
node skills/telegram-serverless/scripts/lint-project.mjs skills/telegram-serverless/assets/examples/starter-bot
node --check skills/telegram-serverless/scripts/lint-project.mjs
```

## License

MIT
