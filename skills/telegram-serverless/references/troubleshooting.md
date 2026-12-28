# Telegram Serverless: Troubleshooting Guide (Symptom → Cause → Fix)

Quick diagnostic reference for `@tgcloud/cli` 0.2.0 / 0.3.0+ and Bot API 9.4–10.5.

| Symptom | Likely Cause | Fix |
| --- | --- | --- |
| **Legacy root layout error (`schema.js`, `handlers/`, `lib/` at project root)** | Project was created with `@tgcloud/cli` 0.1.x before the October 2026 `tgcloud/` migration. | Run `npx tgcloud upgrade` once, move backend code under `tgcloud/`, and switch imports to relative `.js` paths. |
| **Import resolution / compile error on `'schema'` or `'lib/db'`** | Bare module names without `.js` extensions were removed in `@tgcloud/cli` 0.2.0. | Use relative paths with explicit `.js` extensions (`../schema.js`, `../lib/db.js`). Reserve bare specifiers strictly for `'sdk'` and `'sdk/*'`. |
| **Cannot find module `'node:fs'` / `'path'` / `process is not defined`** | Code uses Node.js built-ins or runtime npm packages not available in V8 isolates. | Remove Node built-ins and `process.env`. Use `sdk/db`, `sdk/kv`, `sdk/cache`, `sdk/fetch`, and pure JS helpers inside `tgcloud/lib/`. |
| **Delayed action or `setTimeout` never runs / throws** | V8 isolates have no timers and terminate unawaited promises once the handler returns. | Replace `setTimeout` with `await tasks.enqueue('task_name', payload, { delay })` using a flat file in `tgcloud/tasks/task_name.js`. |
| **`tasks.enqueue` rejects `{ at }` timestamp or runs immediately** | Passed `Date.now()` milliseconds instead of Unix seconds (or lead time > 24h). | Pass Unix **seconds** (e.g. `message.date + 3600`) or a `Date` object, and keep `delay <= 86400`. |
| **Bot is silent after adding a new handler file** | Webhook `allowed_updates` is out of sync with deployed `tgcloud/handlers/`. | Run `npx tgcloud push` followed by `npx tgcloud webhook sync`. Check `npx tgcloud webhook` reports in sync. |
| **Handler runs but `message.from_user` is `undefined`** | Bot API raw JSON uses `from`, not `from_user` (Python wrapper convention). | Read `message.from`, `query.from`, or `request.from`. |
| **Schema error mentioning `.references()` / foreign key** | `PRAGMA foreign_keys` is disabled on Telegram Serverless SQLite. | Remove `.references()`. Use indexed `integer()` / `text()` columns and enforce integrity in `tgcloud/lib/db.js`. |
| **Deployed handler throws "no such table" or "no such column"** | Code was pushed before applying the database migration (`push` never mutates DB). | Run `npx tgcloud push schema`, then `npx tgcloud migrate`, and only then deploy consumer handlers/endpoints. |
| **`push` reports cloud moved ahead / revision conflict** | Remote project was edited from `@BotFather` or another machine. | Do **not** default to `--force`. Run `npx tgcloud fetch` or `npx tgcloud pull`, review the diff, merge, and push again. |
| **`429 Too Many Requests` during broadcast** | Exceeded Bot API rate limits (~30 msg/s global, ~1 msg/s private, ~20 msg/min group). | Never sleep in a loop. Catch `e.parameters?.retry_after` and re-enqueue the task with `{ delay: e.parameters.retry_after }` and the current cursor. |
| **Spinner hangs on inline button tap** | `callback_query.js` didn't call `api.answerCallbackQuery`. | Call `await api.answerCallbackQuery({ callback_query_id: query.id })` promptly in every path. |
| **400 Bad Request: `message is not modified`** | Calling `editMessageText` / `editMessageReplyMarkup` with identical content/markup. | Treat `err.code === 400 && err.description?.includes('message is not modified')` as benign and ignore. |
| **`editRichMessage` is not a function** | No separate `editRichMessage` Bot API method exists. | Use `api.editMessageText({ chat_id, message_id, rich_message: { blocks } })` (pass `rich_message` OR `text`, never both). |
| **Rich Message buttons don't respond on iOS** | Interactive buttons placed inside `details` or `table` cells can hit iOS tap limitations. | Place interactive buttons in top-level `type: 'buttons'` (`InputRichBlockButtons`) blocks. |
| **Mini App endpoint receives unverified or spoofed `userId`** | Handler trusted `input.userId` instead of Telegram-signed context. | Always read user identity from `ctx.initData.user` inside `tgcloud/endpoints/<name>.js`. |
| **Subdirectory error inside `handlers/`, `endpoints/`, or `tasks/`** | Those three entry-point directories must stay flat. | Move nested helper files into `tgcloud/lib/`. |
| **CLI refuses non-interactive `migrate`** | Non-interactive shells cannot prompt for warning/manual migrations. | Use `npx tgcloud migrate --dry-run` to preview or `--safe` for additive changes; review warning/manual drops interactively. |
| **Previous bot webhook stopped receiving updates** | Enabling Serverless in `@BotFather` replaces the bot's existing webhook. | Always test Serverless on a separate staging bot before switching a production bot. |

## Quick Diagnostic Commands

```bash
# Offline lint (no token required)
node skills/telegram-serverless/scripts/lint-project.mjs .

# Syntax check
node --check tgcloud/schema.js tgcloud/lib/*.js tgcloud/handlers/*.js tgcloud/tasks/*.js

# Local snapshot comparison (offline — does NOT prove auth or live state)
npx tgcloud status
npx tgcloud diff

# Remote verification (requires CLI access token)
npx tgcloud webhook
npx tgcloud migrate --dry-run
npx tgcloud run handlers/message '{ chat: { id: 123, type: "private" }, from: { id: 123, first_name: "Test" }, text: "/start" }' --ctx '{ update: { update_id: 1 } }'
```
