# Telegram Serverless: CLI Reference, Testing, Deployment, and Migration

## 1. Prerequisites and Installation

- **Node.js 18+** (Node 20+ recommended for built-in `node:test`).
- **Enable Serverless in `@BotFather`**: Open `@BotFather -> Your Bot -> Serverless -> Turn On`.
- **CLI Access Token**: Found at `@BotFather -> Your Bot -> Serverless -> CLI Access -> Access token`. Format: `app<id>:<secret>`. This token is completely separate from your Bot API token.

### Scaffolding a New Project

```bash
npm create @tgcloud/bot my_bot
cd my_bot
```

- Installs `@tgcloud/cli` as a local `devDependency`. Run commands via `npx tgcloud <command>` or `npm run` shortcuts in `package.json`.
- Safe to run inside an existing Mini App frontend folder (`npm create @tgcloud/bot .`); it never overwrites existing files.
- Optional global install: `npm install -g @tgcloud/cli` (enables bare `tgcloud` and shell tab-completion).

## 2. Authentication

- **Interactive local login**:
  ```bash
  npx tgcloud login
  ```
  Prompts for `app<id>:<secret>` and stores it in `.tgcloud/` (git-ignored). Never prints the secret part.
- **CI / Automated environments**: Provide `TGCLOUD_TOKEN` as an environment secret instead of running interactive login.

## 3. Complete CLI Command Reference (`@tgcloud/cli` 0.3.0)

| Command | Purpose |
| --- | --- |
| `npx tgcloud init` | Scaffold Telegram Serverless project structure in the current folder. |
| `npx tgcloud login` | Link the local project folder to one bot using its CLI access token. |
| `npx tgcloud add <target>` | Scaffold a new module (`handlers/<type>`, `endpoints/<name>`, `tasks/<name>`, `lib/<path>`). |
| `npx tgcloud status` | Offline check of local changes vs. last synced cloud state. |
| `npx tgcloud diff` | Offline line-by-line diff of local modules vs. deployed copy. |
| `npx tgcloud push [target]` | Atomically deploy changed modules (and `schedules` + `static` assets on full push). Never modifies DB schema. |
| `npx tgcloud migrate [--safe]` | Inspect pending `schema.js` changes (safe/warning/manual) and apply them to SQLite after confirmation. |
| `npx tgcloud run <module> [json5] [--ctx json5]` | Execute a local handler, endpoint, or task on Telegram's cloud sandbox WITHOUT deploying it. |
| `npx tgcloud tasks` | Inspect background task queue status and next cron schedule run times. |
| `npx tgcloud webhook sync` | Verify and re-sync the bot's webhook with active `tgcloud/handlers/`. |
| `npx tgcloud fetch` | Check what is currently deployed in the cloud without modifying local files. |
| `npx tgcloud pull` | Sync local project files with the cloud copy (e.g. after BotFather or teammate edits). |
| `npx tgcloud reset` | Discard local uncommitted changes to match the deployed copy. |
| `npx tgcloud upgrade` | Migrate a pre-0.2.0 root-level project layout into the `tgcloud/` folder structure. |
| `npx tgcloud completion` | Generate shell tab-completion scripts (requires global `tgcloud`). |

## 4. Testing Without Deploying

### Cloud Sandbox Execution (`tgcloud run`)

Runs your current local files directly inside Telegram's cloud runtime without publishing them. Payloads use JSON5 (unquoted keys allowed). Prints `console.*` logs, return value, and execution duration.

```bash
# Test a message handler
npx tgcloud run handlers/message '{ chat: { id: 1 }, text: "/start" }'

# Test with explicit ctx.update
npx tgcloud run handlers/message '{ chat: { id: 1 }, text: "hi" }' --ctx '{ update: { update_id: 42 } }'

# Test a Mini App endpoint with mocked initData
npx tgcloud run endpoints/getProfile '{}' --ctx '{ initData: { user: { id: 1, first_name: "Ann" } } }'

# Test a background task
npx tgcloud run tasks/sendReminder '{ chatId: 1, text: "Stretch!" }'
```

### Offline Validation and CI Testing

1. **Syntax check** (fast, zero network):
   ```bash
   node --check tgcloud/schema.js tgcloud/handlers/*.js
   ```
2. **Offline unit tests**: Use Node's built-in `node:test` with a lightweight custom ESM loader hook that intercepts `'sdk'` and `'sdk/*'` with in-memory mocks (`api`, `db`, `kv`, `cache`, `tasks`, `fetch`) so CI runs without touching live bot state or requiring `TGCLOUD_TOKEN`.

## 5. Safe Production Deployment Sequence

When deploying changes that include database schema updates, always follow this exact sequence:

1. Review local changes:
   ```bash
   npx tgcloud status
   npx tgcloud diff
   ```
2. Push schema first (if `tgcloud/schema.js` changed):
   ```bash
   npx tgcloud push schema
   ```
3. Apply database migration (review risk classification before confirming):
   ```bash
   npx tgcloud migrate
   ```
4. Build Mini App frontend (if `tgcloud.jsonc` has `"static"`):
   ```bash
   npm run build
   ```
5. Deploy all modules, schedules, and static files atomically:
   ```bash
   npx tgcloud push
   ```
6. Sync webhook if handlers were added/removed or the bot is not responding:
   ```bash
   npx tgcloud webhook sync
   ```

### Multi-Developer Sync and Conflict Protection

Telegram Serverless tracks cloud revisions. If a teammate (or `@BotFather` on mobile) deployed changes since your last sync, `npx tgcloud push` refuses to overwrite them. Run `npx tgcloud fetch` to inspect or `npx tgcloud pull` to reconcile before pushing again. Reserve `--force` strictly for intentional overwrites.

## 6. Migrating from Traditional Hosting (VPS / grammY / Telegraf / Python)

| Traditional Concept | Telegram Serverless Equivalent |
| --- | --- |
| Express/Fastify webhook or `getUpdates` polling | Flat `tgcloud/handlers/<update_type>.js` files (auto-routed) |
| `process.env.BOT_TOKEN` | Built-in `api` from `'sdk'` (no bot token in code) |
| PostgreSQL / MongoDB / external SQLite | Built-in SQLite via `tgcloud/schema.js` + `sdk/db` (no FKs) |
| Redis sessions / wizard state | Built-in `sdk/kv` keyed by `session:${chatId}:${userId}` with TTL |
| In-memory rate limiter / locks | Built-in `sdk/cache` with short TTL |
| `setTimeout` / BullMQ / Celery / cron | `tgcloud/tasks/<name>.js` + `tasks.enqueue` + `tgcloud.jsonc` `schedules` |
| Separate Mini App backend + HMAC `initData` check | `tgcloud/endpoints/<name>.js` with pre-verified `ctx.initData` + `static` hosting |
| TypeScript + grammY/puregram preference | Optional build-time adapters (`grammyjs/tgcloud`, `@puregram/serverless`) that compile `src/` into `tgcloud/` |
