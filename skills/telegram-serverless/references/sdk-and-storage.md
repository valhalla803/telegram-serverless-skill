# Telegram Serverless: SDK, SQLite Database, KV/Cache, HTTP, and Tasks

## 1. SDK Overview

Import from `'sdk'` (convenience re-exports) or specific submodules:

- `'sdk'`: `api`, `db`, `fetch`, `tasks`, `kv`, `cache`, `EndpointError`, `TaskError`
- `'sdk/api'`: Telegram Bot API client
- `'sdk/db'`: SQLite schema DSL (`table`, column builders, `sql`, query operators like `eq`, `and`, `or`, `gt`, `lt`, `desc`, `asc`, etc.)
- `'sdk/kv'`: Durable key-value storage
- `'sdk/cache'`: Fast ephemeral key-value cache
- `'sdk/fetch'`: Outbound HTTP client
- `'sdk/tasks'`: Background task enqueueing and `TaskError`

## 2. The Bot API (`sdk/api`)

Every Telegram Bot API method is available as an async camelCase method on `api`, taking a single parameters object with standard snake_case Bot API fields. No bot token is needed in code.

```js
import { api } from 'sdk';

await api.sendMessage({
  chat_id: message.chat.id,
  text: 'Hello from Telegram Serverless!',
  parse_mode: 'HTML',
});
```

### Important Bot API Behavior in Serverless

- **Rate limits**: Telegram enforces ~1 msg/sec per private chat, ~20 msg/min per group, and ~30 msg/sec globally.
- **429 Flood Control**: There is no automatic `retryOnFloodWait`. A 429 throws an error containing `e.parameters?.retry_after` (in seconds). Never sleep in a loop; persist to an outbox or re-enqueue a background task with `{ delay: e.parameters.retry_after }`.
- **Files**: Referencing existing Telegram files by `file_id` or URL is seamless. Direct local filesystem uploads do not exist because there is no `fs`.

## 3. SQLite Database (`sdk/db`)

Every bot gets a persistent, SQLite-backed database with a Drizzle-inspired schema DSL and query builder.

### Declaring Tables (`tgcloud/schema.js`)

Tables are declared as named exports in `tgcloud/schema.js`:

```js
import { table, integer, text, sql } from 'sdk/db';

export const users = table('users', {
  id: integer('id').primaryKey(),
  username: text('username'),
  role: text('role').notNull().default('user'),
  createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
});

export const messages = table('messages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chatId: integer('chat_id').notNull(),
  userId: integer('user_id').notNull(), // Logical relation only - no .references()
  text: text('text'),
  createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
});
```

### Critical Schema Rules

- **No Foreign Keys**: `PRAGMA foreign_keys` is disabled on the platform, and calling `.references()` fails or is silently ignored. Model relationships using indexed integer columns and enforce referential integrity in `tgcloud/lib/`.
- **64-bit Telegram IDs**: Telegram `chat_id` and `user_id` values can exceed 32-bit signed integers. Use `integer()` (SQLite integers are up to 64-bit) or `text()`.
- **Dropping columns safely**: Mark columns with `.deprecated()` when phasing them out so migrations are reviewed safely before destructive drops.

### Querying (`db`)

All `db` operations are asynchronous and return Promises.

```js
import { db } from 'sdk';
import { eq, and, desc, sql } from 'sdk/db';
import { counters, messages } from '../schema.js';

// Upsert with .returning()
const [row] = await db.insert(counters)
  .values({ chatId, seen: 1 })
  .onConflictDoUpdate({
    target: counters.chatId,
    set: { seen: sql`${counters.seen} + 1` },
  })
  .returning()
  .run();

// Select single row (.get()) or multiple rows (.all())
const user = await db.select()
  .from(users)
  .where(eq(users.id, userId))
  .get();

const recent = await db.select()
  .from(messages)
  .where(and(eq(messages.chatId, chatId), eq(messages.userId, userId)))
  .orderBy(desc(messages.id))
  .limit(10)
  .all();

// Count helper
const count = await db.$count(messages, eq(messages.chatId, chatId));

// Update and Delete
await db.update(users)
  .set({ role: 'admin' })
  .where(eq(users.id, userId))
  .run();

await db.delete(messages)
  .where(eq(messages.id, msgId))
  .run();
```

**Raw queries caveat**: Raw `db.all`, `db.get`, `db.run`, and `db.values` calls are not table-bound, so SQLite booleans come back as `0` or `1` rather than JS booleans.

### Two-Step Migrations (`push` vs `migrate`)

Deploying code (`npx tgcloud push`) NEVER mutates the database schema.

1. Edit `tgcloud/schema.js`.
2. Run `npx tgcloud push schema` (or `npx tgcloud push`). The CLI uploads `schema.js` and reports that the database is out of sync, showing pending changes without applying them.
3. Run `npx tgcloud migrate`. The CLI classifies each schema change by risk level:
   - **Safe**: Additive changes (new tables, new nullable/defaulted columns, new indexes). Can be auto-applied with `--safe`.
   - **Warning**: Changes that may affect existing data or behavior; requires explicit review.
   - **Manual**: Destructive changes (table/column drops, incompatible type changes) requiring explicit confirmation or manual steps.
4. Once migrated, push consumer handlers/endpoints (`npx tgcloud push`) so live code never queries missing tables or columns.

## 4. Key-Value Storage (`sdk/kv`) and Cache (`sdk/cache`)

Introduced in December 2026 (`@tgcloud/cli` 0.3.0), two key-value stores are built into every module:

- **`sdk/kv` (Durable KV)**: Persistent key-value store with optional TTL (`{ ttl: seconds }`) and strong consistency option (`{ consistent: true }`). Ideal for multi-step wizard sessions, user preferences, feature flags, and rate-limit state without needing SQLite tables or migrations.
- **`sdk/cache` (Ephemeral Cache)**: Fast, volatile key-value cache with optional TTL. Ideal for anti-spam cooldowns, temporary rate-limit gates, short-lived API response caching, and deduplication windows. Values can be evicted at any time, so never store irreplaceable state in `cache`.

### Multi-Step Dialog Session Pattern (Group-Safe)

Always key conversational wizard state by BOTH `chatId` and `userId` so group chat members cannot hijack or `/cancel` each other's flow:

```js
import { kv } from 'sdk';

const key = `session:${chatId}:${userId}`;

// Save session with 10-minute TTL
await kv.put(key, JSON.stringify({ module: 'feedback', step: 'awaiting_text' }), {
  ttl: 600,
});

// Read strongly consistent session state
const raw = await kv.get(key, { consistent: true });
const session = raw ? JSON.parse(raw) : null;
```

## 5. Outbound HTTP (`sdk/fetch`)

Use `fetch` from `'sdk'` (or `'sdk/fetch'`) to call external third-party REST/JSON APIs (AI models, CRMs, weather APIs, payment checks, etc.).

- **Response cap**: Outbound HTTP responses are subject to a 30 MB cap.
- **Error handling**: Always check `res.ok` before parsing JSON, and handle timeouts or upstream 5xx gracefully.
- **No inbound webhooks**: Third-party services cannot call into your Telegram Serverless modules; poll via a cron schedule if you must pull external updates.

## 6. Background Tasks (`sdk/tasks`)

Because V8 isolates have no `setTimeout` and should reply to updates quickly, deferred or heavy work lives in `tgcloud/tasks/<name>.js`.

### Enqueueing a Task

```js
import { tasks } from 'sdk';

// Run as soon as possible
await tasks.enqueue('processReport', { chatId, reportId });

// Run after a delay (in SECONDS)
await tasks.enqueue('sendReminder', { chatId, text: 'Time to stretch!' }, { delay: 3600 });

// Run at a specific timestamp (Date object or UNIX SECONDS - never Date.now() ms!)
await tasks.enqueue('sendReminder', { chatId, text: 'Tomorrow!' }, { at: message.date + 86400 });
```

### Task Rules and Limits

- **Lead time**: Maximum 24 hours ahead (`delay <= 86400`).
- **Fan-out limit**: Max 10 `tasks.enqueue` calls per single invocation.
- **Fire-and-forget**: `tasks.enqueue` returns nothing. Enqueued tasks have no ID and cannot be listed individually or cancelled. Once accepted, a task still runs even if the caller throws afterward.
- **Errors**: If refused (e.g., task name not deployed), `enqueue` throws `TaskError` with `.type`, `.description`, and `.parameters`.
- **At-most-once execution**: No automatic retries on failure (prevents duplicate messages). If retry is needed, catch errors inside the task and re-enqueue with an `attempt` counter.
- **Context**: A task receives `(input, ctx)` where `ctx.task` has `{ name, enqueued_at, run_at }` (unix seconds). There is no caller user in `ctx`; pass `chatId`/`userId` inside `input`. Return value is ignored.
- **Deploys & ordering**: Waiting tasks survive deploys and run whatever code is deployed when they start. They never start early, may start slightly late under load, and order is not guaranteed.

### Self-Re-Enqueueing Broadcast & Flood-Safe Pattern

```js
// tgcloud/tasks/broadcast.js
import { api, tasks } from 'sdk';
import { nextChats } from '../lib/chats.js';

export default async function ({ text, cursor = 0 }, ctx) {
  const chats = await nextChats(cursor, 25);
  for (const chatId of chats) {
    try {
      await api.sendMessage({ chat_id: chatId, text });
    } catch (e) {
      if (e.parameters?.retry_after) {
        // Flood control: resume from this exact cursor after retry_after seconds
        return tasks.enqueue(
          ctx.task.name,
          { text, cursor },
          { delay: e.parameters.retry_after }
        );
      }
      // Otherwise (e.g. 403 bot blocked): skip this chat
    }
    cursor = chatId;
  }
  if (chats.length === 25) {
    await tasks.enqueue(ctx.task.name, { text, cursor });
  }
}
```

## 7. Logging (`console.*`)

Use `console.log`, `console.warn`, and `console.error`. Output is printed directly during `npx tgcloud run` and in `@BotFather` test runs, and routed to platform logs in production. Never log secrets, CLI tokens, or raw sensitive user payloads.
