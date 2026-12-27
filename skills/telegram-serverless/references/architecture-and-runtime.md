# Telegram Serverless: Architecture, Project Anatomy, and V8 Runtime

## 1. What Telegram Serverless Is

Telegram Serverless (`https://core.telegram.org/bots/serverless`) is Telegram's native serverless hosting platform for bots and Mini Apps. Instead of renting a VPS, managing containers, configuring HTTPS/TLS certificates, or registering webhooks manually, developers write plain JavaScript ES modules and deploy them with a single CLI command (`@tgcloud/cli`).

Telegram runs each invocation inside a lightweight, isolated V8 sandbox co-located near Telegram's own infrastructure, with sub-5ms cold starts and built-in access to:

- Full Telegram Bot API (`sdk/api`)
- Persistent SQLite database (`sdk/db`)
- Ephemeral cache and durable key-value storage (`sdk/cache`, `sdk/kv`)
- Outbound HTTP client (`sdk/fetch`)
- Background task queue and UTC cron scheduler (`sdk/tasks`, `tgcloud.jsonc`)
- Static Mini App frontend hosting (`https://app<app_id>.tgcloud.ai/`) and verified RPC endpoints (`endpoints/`)

### Platform Milestones

- **July 2026**: Closed early testing for Telegram contest participants.
- **September 2026**: Waitlist and phased rollout in `@BotFather` (`Bot -> Serverless`).
- **October 6, 2026 (`@tgcloud/cli` 0.2.0)**: Added Mini App static hosting (`https://app<app_id>.tgcloud.ai/`), Mini App `endpoints/` with `Telegram.WebApp.Serverless.call`, `tgcloud.jsonc` config, relative `.js` imports, and the `tgcloud/` directory layout (plus `tgcloud upgrade`).
- **December 8, 2026 (`@tgcloud/cli` 0.3.0)**: Added background `tasks/`, `tasks.enqueue`, cron `schedules` in `tgcloud.jsonc`, `sdk/cache`, `sdk/kv`, and the `tgcloud tasks` CLI command.

## 2. The Three-Part Mental Model

Every Telegram Serverless project maps across three synchronized components:

1. **Local Project Folder**: Under Git version control. Contains `tgcloud/` (everything the platform runs) plus optional Mini App frontend code, `tgcloud.jsonc`, `package.json`, `AGENTS.md`, and `docs/tgcloud-sdk.md`.
2. **Telegram Cloud**: Holds the deployed copy of your modules, the bot's SQLite database, KV/cache data, task queue, cron schedules, and Mini App static files.
3. **The `tgcloud` CLI**: The synchronization bridge (`status`, `diff`, `push`, `pull`, `fetch`, `migrate`, `run`, `reset`).

## 3. Anatomy of a Project

```text
example_bot/
├─ tgcloud/                     # ONLY .js files here are deployed to the runtime
│  ├─ handlers/                 # Update handlers (FLAT - no subdirectories)
│  │  ├─ message.js
│  │  └─ callback_query.js
│  ├─ endpoints/                # Mini App RPC endpoints (FLAT - no subdirectories)
│  │  └─ getProfile.js
│  ├─ tasks/                    # Background tasks (FLAT - no subdirectories)
│  │  └─ sendReminder.js
│  ├─ lib/                      # Shared modules (SUBDIRECTORIES ALLOWED)
│  │  ├─ reply.js
│  │  └─ internal/util.js
│  └─ schema.js                 # Single-file SQLite database schema DSL
├─ public/ (or dist/)           # Optional Mini App static build output
├─ docs/
│  └─ tgcloud-sdk.md            # Local SDK reference (for humans and AI agents)
├─ AGENTS.md                    # Orientation and rules for AI coding assistants
├─ tgcloud.jsonc                # Project config (Mini App static dir, cron schedules)
├─ package.json                 # Local devDependency: @tgcloud/cli
└─ .tgcloud/                    # Machine-local CLI state & credentials (git-ignored)
```

### Key Layout Rules

- **No build step for the bot**: Pure ES modules in `tgcloud/` are uploaded directly. `node_modules` never ships to the cloud.
- **Flat vs nested directories**: `handlers/`, `endpoints/`, and `tasks/` must be flat (one level deep). Only `lib/` supports nested subdirectories (e.g., `lib/payments/stars.js`).
- **Module names**: Relative to `tgcloud/` without `.js`. For example, `tgcloud/handlers/message.js` has module name `handlers/message`.
- **Legacy pre-0.2.0 layout**: Older projects placed `schema.js`, `lib/`, and `handlers/` at the repo root. Run `npx tgcloud upgrade` once to migrate them into `tgcloud/`.
- **`.tgcloud/` is private**: Managed exclusively by the CLI, git-ignored, and stores credentials. Never edit, commit, inspect, or log its contents.

## 4. Module System and Import Rules

At runtime, a module can import strictly two things:

1. **The platform SDK**: `'sdk'` or submodules `'sdk/db'`, `'sdk/api'`, `'sdk/fetch'`, `'sdk/tasks'`, `'sdk/kv'`, `'sdk/cache'`.
2. **Other project modules inside `tgcloud/`**: Imported via relative path with an explicit `.js` extension (preferred for editor autocomplete and jump-to-definition) or module name without extension (e.g., `'lib/cart'`).

```js
// Valid imports inside tgcloud/handlers/message.js
import { api, db, kv, cache, tasks, fetch, EndpointError, TaskError } from 'sdk';
import { eq, and, sql } from 'sdk/db';
import { users } from '../schema.js';
import { formatReply } from '../lib/internal/fmt.js';

// Invalid imports (will fail to resolve at runtime)
import { users } from '../schema';        // Missing .js extension
import cfg from '../../config.js';        // Escapes tgcloud/
import { z } from 'zod';                  // No runtime npm packages
import fs from 'node:fs';                 // No Node.js built-ins
```

## 5. V8 Isolate Runtime Boundaries

Telegram Serverless runs in a hardened V8 isolate, NOT Node.js.

### Available Globals and Features

- Standard modern JavaScript (ES Modules, `async`/`await`, `JSON`, `Map`, `Set`, `Date`, `Uint8Array`, `RegExp`, etc.).
- `TextEncoder` and `TextDecoder`.
- Web Crypto API: `crypto.subtle`, `crypto.randomUUID()`, `crypto.getRandomValues()`.
- `Intl` (default timezone is always `UTC`).
- `console.log`, `console.warn`, `console.error` (captured in `tgcloud run` and platform logs).
- `WebAssembly` availability has varied across early-access builds; do not rely on Wasm unless verified on your target bot.

### Unavailable / Forbidden Features

- **No Node.js built-ins**: No `fs`, `path`, `os`, `http`, `net`, `Buffer`, `stream`, `process`, or `process.env`.
- **No runtime npm packages**: No `node_modules` resolution at runtime. (Optional third-party bundlers like `@puregram/serverless` or `grammyjs/tgcloud` can compile TypeScript/libraries into `tgcloud/` at build time, provided they target the SDK primitives.)
- **No timers or microtask scheduling**: No `setTimeout`, `setInterval`, or `queueMicrotask`. Any deferred execution must use `tasks.enqueue`.
- **No missing Web globals**: Globals like `URL`, `URLSearchParams`, `AbortController`, `structuredClone`, `atob`/`btoa`, and `performance` are not guaranteed in the isolate. Write small pure-JS helpers in `tgcloud/lib/` if needed.
- **No unawaited background work**: Any Promise left floating when the exported handler/endpoint/task function returns is terminated immediately. Always `await` all I/O.
- **CPU execution limit**: Tight synchronous CPU loops are terminated after roughly ~3 seconds (`CPU timer exceeded`). Awaiting I/O (`sdk/api`, `sdk/db`, `sdk/fetch`) does not burn the CPU timer.
- **No inbound public HTTP webhooks from third parties**: External services cannot call your `endpoints/` directly (endpoints strictly require verified Telegram Mini App `initData`). Your code can only make outbound HTTP requests via `sdk/fetch`.

## 6. BotFather Mobile Workflow vs CLI

The entire cloud project is also manageable inside Telegram via `@BotFather -> Your Bot -> Serverless`:

- **Handlers**: Create, edit, and test-run handlers with live console output right in chat, plus webhook sync status.
- **Endpoints**: View and edit Mini App RPC functions.
- **Library**: Edit shared `lib/` modules.
- **Database**: Edit `schema.js`, inspect pending migrations, and apply them.
- **Mini App Files**: Manage hosted frontend files.
- **CLI Access**: Retrieve or rotate the CLI access token (`app<id>:<secret>`).

Both `@BotFather` and `@tgcloud/cli` edit the exact same cloud project. If you edit a module on your phone in BotFather, run `npx tgcloud pull` on your computer to sync changes locally.

## 7. Trade-Offs, Privacy, and Lock-In

Before recommending Telegram Serverless for a production workload, weigh these real constraints:

- **Access & Pricing**: As of late 2026, Serverless is rolling out via `@BotFather` (gated early access / waitlist for some accounts) and is currently free, though final pricing tiers and hard quotas (CPU, memory, DB size) are not yet published.
- **Data Residency & Privacy**: Your code, SQLite database, KV data, and user interaction state all reside on Telegram's infrastructure with no region selection.
- **Portability**: There is no built-in CLI database dump/export command yet. For critical data, build an admin-only paginated export command or endpoint early.
- **Best Fit**: Stateful conversational bots, Mini App backends, games/leaderboards/quizzes, reminders, internal tools, and API integrations that do not require inbound third-party webhooks or heavy native binaries.
- **When to Stay Self-Hosted (VPS / Workers / Lambda)**: Need inbound third-party webhooks (e.g., Stripe webhooks), heavy npm/Python ecosystems, strict data residency/compliance, or guaranteed SLAs and published quotas.
