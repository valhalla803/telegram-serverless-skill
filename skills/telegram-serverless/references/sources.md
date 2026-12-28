# Sources & Verification Log

Last updated: **2026-12-28**

## Primary Official Sources

| Source | URL | Covers |
| --- | --- | --- |
| **Telegram Serverless Documentation** | https://core.telegram.org/bots/serverless | `tgcloud/` layout, V8 sandbox, `sdk/*` modules, `handlers/`, `endpoints/`, `tasks/`, `schedules`, `kv`, `cache`, Mini App static hosting (`tgcloud.ai`), `@tgcloud/cli` 0.2.0 / 0.3.0 |
| **Telegram Bot API** | https://core.telegram.org/bots/api | Bot API methods, update types, `RichMessage` blocks, styled buttons, `pre_checkout_query`, rate limits |
| **Telegram Bot API Changelog** | https://core.telegram.org/bots/api-changelog | Bot API 9.4–10.5 features and changes |
| **Telegram Mini Apps** | https://core.telegram.org/bots/webapps | `Telegram.WebApp.Serverless.call`, `initData`, client SDK |
| **`@tgcloud/cli` (npm)** | https://www.npmjs.com/package/@tgcloud/cli | CLI commands (`login`, `push`, `migrate`, `run`, `status`, `diff`, `webhook`, `upgrade`, `tasks`) |
| **`@tgcloud/create-bot` (npm)** | https://www.npmjs.com/package/@tgcloud/create-bot | Project scaffolding (`npm create @tgcloud/bot`) |
| **Agent Skills Specification** | https://agentskills.io/specification | `SKILL.md` frontmatter, directory layout, progressive disclosure |

## Platform Timeline Reflected in This Skill

- **October 6, 2026 (`@tgcloud/cli` 0.2.0):** Added Mini App static hosting (`https://app<app_id>.tgcloud.ai/`), authenticated RPC `endpoints/`, `tgcloud.jsonc`, relative `.js` imports, and moved all backend modules under `tgcloud/`.
- **December 8, 2026 (`@tgcloud/cli` 0.3.0):** Added background `tasks` (`sdk/tasks`, `tasks.enqueue`), cron `schedules` in `tgcloud.jsonc`, `sdk/cache`, and `sdk/kv`.

## Verification Status

### Verified locally (credential-free)
- `skills/telegram-serverless/scripts/lint-project.mjs` passes with 0 errors and 0 warnings against `assets/examples/starter-bot/`.
- `node --check` passes on all `.js` and `.mjs` files in `scripts/` and `assets/examples/starter-bot/`.
- All internal markdown links and file references checked against the repository tree.

### Not executed in this repository's CI / verification
- Live authentication via `npx tgcloud login` against a real `@BotFather` Serverless bot.
- Live deployment (`tgcloud push`, `tgcloud migrate`, `tgcloud webhook sync`, `tgcloud run`).
- Exact undocumented platform ceilings (per-invocation CPU/wall-clock limits, memory caps, concurrency, log retention, future pricing) — always re-verify against the official documentation as the platform evolves.
