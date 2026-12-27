# Telegram Serverless: Handlers, Endpoints, Mini Apps, Payments, and Schedules

## 1. Update Handlers (`tgcloud/handlers/`)

Telegram routes every incoming Bot API update to the file in `tgcloud/handlers/` matching its update-type key:

- `tgcloud/handlers/message.js` -> `update.message`
- `tgcloud/handlers/edited_message.js` -> `update.edited_message`
- `tgcloud/handlers/callback_query.js` -> `update.callback_query`
- `tgcloud/handlers/inline_query.js` -> `update.inline_query`
- `tgcloud/handlers/pre_checkout_query.js` -> `update.pre_checkout_query`
- Any other valid Bot API update type (flat directory, no subdirectories).

### Handler Signature

```js
// tgcloud/handlers/message.js
import { api } from 'sdk';

export default async function (message, ctx) {
  // 1st arg: unwrapped update payload (e.g., Message, CallbackQuery)
  // 2nd arg: ctx.update holds the full raw Telegram Update (including update_id)
  const updateId = ctx?.update?.update_id;

  if (!message.text) return;

  await api.sendMessage({
    chat_id: message.chat.id,
    text: `Received (update ${updateId}): ${message.text}`,
  });
}
```

### Handler Best Practices

- **Lean Active Isolates**: If `handlers/<type>.js` does not exist or is empty, Telegram ignores that update type and never wakes an isolate. Delete or omit unused handlers.
- **Callback Queries**: Always call `await api.answerCallbackQuery({ callback_query_id: query.id })` immediately to stop the loading spinner on the user's Telegram client.
- **Pre-Checkout Queries (10s Hard Deadline)**: Always validate and call `await api.answerPreCheckoutQuery({ pre_checkout_query_id: query.id, ok: true })` within 10 seconds, bypassing any outbox or slow I/O.
- **Idempotency**: Use `ctx.update.update_id` for deduplication when needed, noting that `tgcloud run` without `--ctx` may synthesize `update_id: 0` (do not persist `0` as a durable idempotency key).

## 2. Telegram Stars (`XTR`) Payments

Telegram Serverless supports full Bot API payments, including Telegram Stars (`currency: 'XTR'`, `provider_token: ''`):

- **One-time Stars payment**: Use `api.sendInvoice({ chat_id, title, description, payload, provider_token: '', currency: 'XTR', prices: [{ label, amount }] })`.
- **Recurring 30-day Stars subscription**: `sendInvoice` only supports one-time payments. Use `api.createInvoiceLink` with `subscription_period: 2592000`, `currency: 'XTR'`, `provider_token: ''`, and exactly one `LabeledPrice`:

```js
const invoiceUrl = await api.createInvoiceLink({
  title: 'Pro Plan',
  description: 'Monthly 30-day Telegram Stars subscription',
  payload: `sub:${userId}:50`,
  provider_token: '',
  currency: 'XTR',
  prices: [{ label: 'Monthly Access (30d)', amount: 50 }],
  subscription_period: 2592000, // 30 days in seconds
});
```

- **Checkout validation**: In `handlers/pre_checkout_query.js`, verify `query.currency === 'XTR'`, expected `total_amount`, and ownership from `invoice_payload` before calling `answerPreCheckoutQuery`.
- **Receipt idempotency**: In `handlers/message.js`, check `message.successful_payment` and store `telegram_payment_charge_id` as a unique key in SQLite so duplicate deliveries never double-credit a user.

## 3. Mini App RPC Endpoints (`tgcloud/endpoints/`)

Endpoints are backend functions called exclusively by your bot's Mini App.

- Directory `tgcloud/endpoints/` is flat.
- File `tgcloud/endpoints/getProfile.js` handles `POST /api/getProfile`.
- Names must be valid JS identifiers (letters, digits, `_`, not starting with a digit).

### Zero-Trust Endpoint Pattern

Before your code runs, Telegram verifies the Mini App's cryptographic `initData`. Invalid or missing `initData` is rejected with HTTP 401 automatically.

```js
// tgcloud/endpoints/getProfile.js
import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { profiles } from '../schema.js';

export default async function (input, ctx) {
  const user = ctx?.initData?.user;
  if (!user?.id) {
    throw new EndpointError('Verified Telegram user required', { code: 'UNAUTHORIZED' });
  }

  const profile = await db.select()
    .from(profiles)
    .where(eq(profiles.userId, user.id))
    .get();

  if (!profile) {
    throw new EndpointError('Profile not found', { code: 'NOT_FOUND' });
  }

  return profile; // Serialized as JSON back to the Mini App
}
```

### Endpoint Security Rules

- **Never trust `input.userId`**: Always derive the authenticated actor from `ctx.initData.user.id`.
- **Identity is not authorization**: Scope every database `SELECT`, `UPDATE`, and `DELETE` with ownership predicates (e.g., `and(eq(items.id, input.id), eq(items.userId, user.id))`).
- **Validate all `input` fields**: Treat `input` as untrusted user data (check types, lengths, bounds).
- **Controlled errors**: Throw `new EndpointError(description, parameters?)` for expected business errors. Any other thrown `Error` is masked as a generic internal error so stack traces and internals never leak to the client.

## 4. Mini App Static Hosting and Client SDK

Telegram Serverless hosts your Mini App's static build output alongside your backend at:

```text
https://app<app_id>.tgcloud.ai/
```

### Configuring `tgcloud.jsonc`

Point `static` to your frontend build output folder (e.g., `dist` or `public`):

```jsonc
{
  // Build output directory uploaded to https://app<app_id>.tgcloud.ai/
  "static": "dist",

  // Recurring background task schedules (5-field UTC cron)
  "schedules": {
    "morning-digest": {
      "task": "sendDigest",
      "cron": "0 6 * * *"
    },
    "outbox-drain": {
      "task": "drainOutbox",
      "cron": "* * * * *"
    }
  }
}
```

Note: `npx tgcloud push` uploads the static folder as-is; it does not run your frontend bundler (`vite build`, `npm run build`). Always build the frontend before pushing.

### Calling Endpoints from the Mini App Frontend

Include Telegram's official `telegram-web-app.js` script and call `Telegram.WebApp.Serverless.call`:

```js
Telegram.WebApp.Serverless.call('getProfile', { lang: 'en' }, function (err, profile) {
  if (err) {
    // err.type === 'ENDPOINT_ERROR' when backend threw EndpointError
    // Other values (e.g. 'UNAUTHORIZED') mean platform refusal or unexpected crash
    if (err.type === 'ENDPOINT_ERROR') {
      showMessage(err.message, err.parameters);
    }
    return;
  }
  renderProfile(profile);
});
```

- `input` is optional (must be a plain JSON object if provided). Without it: `Telegram.WebApp.Serverless.call('getProfile', callback)`.
- Optional Promise wrapper for modern frontends:

```js
export function callEndpoint(name, input = {}) {
  return new Promise((resolve, reject) => {
    Telegram.WebApp.Serverless.call(name, input, (err, data) => {
      if (err) reject(err);
      else resolve(data);
    });
  });
}
```

## 5. Cron Schedules (`tgcloud.jsonc`)

Recurring tasks are declared in the `schedules` object of `tgcloud.jsonc` and deployed with a full `npx tgcloud push`.

### Schedule Constraints

- **Cron format**: Standard 5-field cron (`minute hour day-of-month month day-of-week`), no seconds field.
- **Timezone**: Always **UTC**.
- **Scope**: Bot-wide schedules only (no per-user cron entries; for per-user reminders, query due rows in SQLite from a bot-wide cron or use `tasks.enqueue` with `{ at }`).
- **Overlap & Serialization**: Overlapping ticks of the same schedule are skipped rather than piled up, and a bot's scheduled runs execute sequentially (take turns). Keep scheduled tasks short and delegate heavy work to `tasks.enqueue`.
- **Inspection**: Run `npx tgcloud tasks` to inspect the task queue and next scheduled run times.
