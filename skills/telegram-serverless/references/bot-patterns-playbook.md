# Production Telegram Bot Patterns on Telegram Serverless

Battle-tested patterns for building real-world Telegram bots in Telegram Serverless (`sdk/db`, `sdk/api`, `sdk/tasks`, `sdk/kv`).

## 1. Persistent Content & Multi-File Bundles (Never Lose Content on Delete)

### Why `copyMessage` Alone Is Fragile
If a bot only stores `(chat_id, message_id)` and calls `api.copyMessage`, deleting the original message or clearing the admin's chat permanently breaks the share link.

### The Permanent `file_id` + Bundle Pattern
Telegram `file_id` values persist on Telegram's servers tied to your bot even after the original message is deleted. Store `{ contentType, fileId, text, entities }` in SQLite!

- **Schema**:
  - `stored_content`: master record keyed by short random `key` (`crypto.randomUUID().slice(0, 8)`).
  - `content_items`: child rows linked by `content_key` (no `.references()`), allowing 1 or N files/messages per link.
- **Extraction order**: Check `message.animation` **before** `message.document` (Telegram attaches both to GIFs), and pick `message.photo[message.photo.length - 1].file_id` for highest resolution.
- **Entities preservation**: Store `JSON.stringify(message.entities)` or `JSON.stringify(message.caption_entities)` so bold/links/spoilers are preserved identically when re-sent.
- **Sending**: Dispatch to `sendMessage`, `sendPhoto`, `sendVideo`, `sendAnimation`, `sendDocument`, `sendSticker`, `sendAudio`, `sendVoice`, or `sendVideoNote`, with a `copyMessage` fallback for legacy links.
- **Content protection**: Add `protect_content: true` to block forwarding and saving when enabled in `settings`.

## 2. Forced Subscription & Private Join Requests

Supporting both public channels and private join-request channels cleanly:

1. **Enable `tgcloud/handlers/chat_join_request.js`**:
   - Telegram sends `chatJoinRequest.from` (NOT `from_user`!) and `chatJoinRequest.chat.id`.
   - Record `${userId}:${chatId}` in `join_requests` with `.onConflictDoNothing().run()`.
2. **Clean up on approval/leave (`tgcloud/handlers/chat_member.js`)**:
   - When an admin approves a user (`member`) or the user leaves/is kicked (`left`/`kicked`), remove `${userId}:${chatId}` from `join_requests` so leaving after approval never bypasses verification.
   - Run `npx tgcloud webhook sync` after adding `chat_member.js` so `chat_member` is added to `allowed_updates`.
3. **Verification helper (`getUnsubscribedChannels(userId)`)**:
   - Bypass for admins (`isAdmin(userId)`).
   - For each configured channel:
     1. Call `api.getChatMember({ chat_id: ch.channelId, user_id: userId })`.
     2. If status is `'creator'`, `'administrator'`, `'member'`, or `('restricted' && is_member === true)`: remove any stale `join_requests` row and pass.
     3. If status is `'kicked'`: remove any `join_requests` row and mark unsubscribed.
     4. Otherwise, pass only if `String(ch.channelId)` is in the user's pending `join_requests` set.
4. **Preserve deep-link parameter**: Pass `?start=<key>` inside `callback_data: check_sub_${key}` so tapping "Verify" immediately delivers the requested content after subscription succeeds.

## 3. Effortless 1-Step Channel Onboarding

Never force admins to hunt for `-100...` channel IDs manually. Support three input modes in a single step:

1. **Forwarded message (easiest)**:
   - Read chat from `message.forward_origin?.type === 'channel' ? message.forward_origin.chat : message.forward_origin?.type === 'chat' ? message.forward_origin.sender_chat : message.forward_from_chat`.
   - Extract `id`, `title`, and `username`.
   - Prompt the admin to pick between a normal invite link (`creates_join_request: false` or `https://t.me/${username}`) and a join-request link (`creates_join_request: true`). If the bot lacks invite permissions, save `{ channelId, title }` in the session and prompt only for the invite link.
2. **`@username`, `t.me/username`, or `-100...` ID**:
   - Call `api.getChat({ chat_id })` to resolve the exact numeric `id`, `title`, and `username` automatically.
3. **Manual fallback**: `channelId | inviteUrl | title`.

## 4. Multi-Step Wizard State Machine (SQLite Sessions)

In serverless isolates, in-memory `Set`/`Map` state is lost between invocations. Persist wizard state keyed by `${chatId}:${userId}` with an expiration timestamp (`expiresAt = Math.floor(Date.now() / 1000) + 600`):

- Store JSON payloads in `sessions.action` (e.g., `{ action: 'waiting_for_content', key: bundleKey }`) so multi-step flows and bundle collection need zero extra columns.
- Always clear active sessions on `/start`, `/admin`, `back_admin`, and `cancel_session`.
- On `cancel_session` during bundle collection, clean up any uncommitted `content_items` rows for that `bundleKey`.
- For concurrent media-group uploads (e.g. 5 photos sent at once), compute item count from SQLite (`db.$count(contentItems, eq(...))`) rather than incrementing a cached session counter.

## 5. RBAC (Owner / Admin / User) & Ban Enforcement

- Keep `OWNER_ID` in `tgcloud/lib/config.js`; store additional admins in `admins` table.
- **Owner-only actions**: adding/removing admins (`add_admin`, `del_admin_<id>`). Never allow deleting `OWNER_ID`.
- **Admin actions**: content creation, broadcasts, channel management, stats, settings, ban/unban.
- **Ban enforcement**: Check `banned_users` at the top of BOTH `handlers/message.js` and `handlers/callback_query.js` for non-admins. Never allow banning `OWNER_ID` or another admin.

## 6. Configurable Auto-Delete (Content-Only vs Full)

- Store `auto_delete_seconds` in `settings` table (e.g., `0`, `30`, `60`, `300`).
- After sending content (single message or multi-item bundle), collect all content `message_id`s in `sentMessageIds`.
- If `deleteSeconds > 0`:
  - Send notice message (do NOT include `noticeMsg.message_id` in `messageIds` if the notice should remain visible after deletion).
  - Enqueue `tasks.enqueue('autoDelete', { chatId, messageIds: sentMessageIds }, { delay: deleteSeconds })`.
- `tgcloud/tasks/autoDelete.js` loops over `messageIds` and wraps each `api.deleteMessage` in `try/catch` (ignoring already-deleted messages).

## 7. Flood-Safe Broadcasts & Background Admin Alerts

- Never loop over all users inside `handlers/message.js`.
- Reply with a status message, then enqueue `tasks.enqueue('broadcast', { fromChatId, messageId, statusChatId, statusMessageId, cursor: 0, success: 0, failed: 0 })`.
- Process 25 users per invocation (`where(gt(users.id, cursor)).orderBy(asc(users.id)).limit(25)`).
- On `e?.parameters?.retry_after`, re-enqueue the exact same `cursor` with `{ delay: e.parameters.retry_after }` and return immediately.
- On completion (`batch.length < 25`), update `statusMessageId` with final counts via `editMessageText`.
- Offload new-user admin notifications to `tgcloud/tasks/notifyNewUser.js` so `/start` stays instant.

## 8. Modern Bot API Features (2026)

- **Streaming AI replies (`sendMessageDraft` / `sendRichMessageDraft`)**: Available to all bots since Bot API 9.5; private chats only (`chat_id` as integer). Drafts are ephemeral 30-second previews—always persist the final answer with `sendMessage` or `sendRichMessage`.
- **Guest Mode (Bot API 10.0)**: Users can mention `@botname` in any chat where the bot is not a member. Bot receives only the mentioning message and its reply target, and gets one reply—keep it concise with a deep-link button to continue in private chat.
- **Bot Settings (`setMySettings`, Bot API 10.5)**: Programmatically configure bot settings including inline mode and `callback_query_mode`.
- **Data Portability / Backup**: Since `@tgcloud/cli` has no built-in DB dump command yet, provide an owner-only paginated export command or Mini App endpoint for critical bots.
