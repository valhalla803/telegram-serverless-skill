# Telegram Serverless Starter Bot

Minimal working example for **@tgcloud/cli 0.3.0+**:

- `/start` message handler with HTML escaping and idempotency guard (`processed_updates`)
- Interactive `callback_query` handler with styled inline buttons
- Persistent SQLite state (`tgcloud/schema.js`) with **no foreign keys**
- Deferred background task (`tgcloud/tasks/send_reminder.js`) enqueued via `tasks.enqueue`

## Quick Start

```bash
npm install -D @tgcloud/cli
npx tgcloud login
npx tgcloud push schema
npx tgcloud migrate
npx tgcloud push
npx tgcloud webhook sync
```

## Validate Offline

```bash
npm run check
node ../../../scripts/lint-project.mjs .
```
