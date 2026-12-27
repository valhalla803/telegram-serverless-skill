# Telegram Bot API 9.4–10.5: Rich Messages, Styled Buttons, and UI Design

Complete reference for designing modern, interactive Telegram bot interfaces on Telegram Serverless using `sdk/api`.

## 1. Choosing Between `sendRichMessage` and Classic `sendMessage`

| Use Case | Recommended Method |
| --- | --- |
| Admin dashboards, stats tables, structured cards, collapsible help sections, buttons inside the message body, long docs (up to 32,768 chars) | `api.sendRichMessage` (Bot API 10.1–10.5) |
| Simple 1–2 line replies, link previews (`link_preview_options`), caption on media, legacy client compatibility | `api.sendMessage` with `parse_mode: 'HTML'` |

> **Important**: `sendRichMessage` has no `link_preview_options`. If you need a URL preview card under a message, use `sendMessage`.

## 2. Rich Messages (`api.sendRichMessage` & `InputRichMessage`)

Introduced in Bot API 10.1 (June 2026), extended with direct JSON `blocks` in 10.2 (July 2026), buttons/compact tables/details in 10.3 (August 2026), and updated `expandable_blockquote` in 10.5 (November 2026).

### Sending and Updating Rich Messages

```js
import { api } from 'sdk';

// Send a new rich message
const msg = await api.sendRichMessage({
  chat_id: chatId,
  rich_message: { blocks },
  reply_parameters: {
    message_id: replyToId,
    allow_sending_without_reply: true,
  },
});

// Edit an existing rich message (there is NO editRichMessage method!)
// Pass rich_message OR text — never both.
await api.editMessageText({
  chat_id: chatId,
  message_id: msg.message_id,
  rich_message: { blocks: updatedBlocks },
});
```

`InputRichMessage` accepts **exactly one** of:
- `blocks`: Array of `InputRichBlock` objects (recommended for deterministic programmatic UI).
- `html`: Rich HTML string (supports `<h2>`, `<p>`, `<table bordered>`, etc.).
- `markdown`: GitHub-Flavored Markdown + Telegram extensions.

### Critical `RichText` Rule (No HTML Escaping in `blocks`)

When using `rich_message: { blocks }`, text fields are **literal `RichText`**, NOT HTML markup. Never run `escapeHtml()` on strings placed inside `blocks`, or users will see literal `&amp;` / `&lt;`.

Valid `RichText` forms:
- Plain string: `"Hello world"`
- Array of segments: `["Total: ", { type: "bold", text: "142" }]`
- Inline button (`RichTextButton`, Bot API 10.3): `{ type: "button", button: { text: "Details", callback_data: "details", style: "link" } }`

## 3. Core `InputRichBlock` Types

### Heading (`InputRichBlockSectionHeading`)
```js
{ type: 'heading', size: 2, text: 'Admin Panel' } // size: 1..6
```

### Paragraph (`InputRichBlockParagraph`)
```js
{ type: 'paragraph', text: 'Choose an action below.' }
```

### Preformatted / Code Block (`InputRichBlockPreformatted`)
```js
{ type: 'pre', text: 'https://t.me/mybot?start=abc123' }
{ type: 'pre', text: '{"ok":true}', language: 'json' }
```

### Blockquote & Expandable Blockquote (Bot API 10.5)
```js
// Standard blockquote
{
  type: 'blockquote',
  blocks: [{ type: 'paragraph', text: 'Content auto-deletes in 60 seconds.' }],
}

// Expandable blockquote (in Bot API 10.5+, uses blocks: InputRichBlock[], NOT text)
{
  type: 'expandable_blockquote',
  blocks: [{ type: 'paragraph', text: 'Long notes...' }],
}
```

### Collapsible Details (`InputRichBlockDetails`)
```js
{
  type: 'details',
  summary: 'Format Examples',
  is_open: false,
  blocks: [
    { type: 'paragraph', text: 'Public channel:' },
    { type: 'pre', text: '@MyChannel | https://t.me/MyChannel | News' },
  ],
}
```

### Compact Tables (`InputRichBlockTable`)

Every `RichBlockTableCell` **MUST** include both `align` (`'left' | 'center' | 'right'`) and `valign` (`'top' | 'middle' | 'bottom'`). Omitting `text` makes a cell invisible.

```js
{
  type: 'table',
  is_bordered: true,
  is_striped: true,
  is_compact: true,
  cells: [
    [
      { text: 'Metric', is_header: true, align: 'right', valign: 'middle' },
      { text: 'Count', is_header: true, align: 'center', valign: 'middle' },
    ],
    [
      { text: 'Users', align: 'right', valign: 'middle' },
      { text: '1250', align: 'center', valign: 'middle' },
    ],
  ],
}
```

### Buttons Inside the Message Body (`InputRichBlockButtons`, Bot API 10.3)

Place button rows anywhere between headings, tables, and quotes. Each row holds **1 to 8** `RichMessageButton` objects and supports `align: 'left' | 'center' | 'right'`.

```js
{
  type: 'buttons',
  align: 'center',
  buttons: [
    { text: 'Add Content', callback_data: 'add_content', style: 'primary' },
    { text: 'Add Channel', callback_data: 'add_channel', style: 'success' },
    { text: 'Delete', callback_data: 'list_channels', style: 'danger' },
  ],
}
```

### `RichMessageButton` Fields

- `text` (required): `RichText` (plain text, custom emoji, or date-time entities).
- `style` (optional):
  - `'primary'` — blue (main actions, navigation)
  - `'success'` — green (confirm, add, verify, copy, enabled state)
  - `'danger'` — red (delete, ban, cancel, disabled state)
  - `'link'` — borderless text link (**allowed ONLY with `callback_data`**)
  - omit for default theme style
- **Exactly one action field**: `callback_data` (1–64 bytes), `url`, `copy_text: { text }`, `web_app`, `login_url`, `switch_inline_query`, `switch_inline_query_current_chat`, `switch_inline_query_chosen_chat`, or `disabled`.

### iOS Compatibility Warning for Rich Buttons

Avoid placing interactive `RichTextButton` or `buttons` blocks **inside** `details` or `table` cells — Telegram iOS clients have had tap-handling bugs for buttons nested inside collapsible `details` and table cells. Always place interactive button rows as **top-level** `type: 'buttons'` blocks in `rich_message.blocks`.

## 4. Classic Inline Keyboards & Reply Keyboards (Bot API 9.4+)

### Styled `InlineKeyboardButton`

`InlineKeyboardButton` supports `style` (`'primary'`, `'success'`, `'danger'` — **`'link'` is NOT valid** on inline keyboards), `copy_text: { text }`, `disabled`, and `icon_custom_emoji_id`:

```js
reply_markup: {
  inline_keyboard: [
    [
      { text: 'Open', url: link, style: 'primary' },
      { text: 'Copy Link', copy_text: { text: link }, style: 'success' },
    ],
    [
      { text: 'Cancel', callback_data: 'cancel', style: 'danger' },
    ],
  ],
}
```

- `style` renders colored buttons on Telegram clients released after February 9, 2026 (older clients gracefully fall back to default buttons).
- `icon_custom_emoji_id` shows a custom emoji before button text, but **only works** if the bot owner has Telegram Premium (for direct messages in private/group chats) or the bot bought additional usernames on Fragment.

### Reply Keyboards (`ReplyKeyboardMarkup`)

Bottom-of-screen persistent keyboard (`resize_keyboard: true`, `is_persistent: true`). Supports the same `style` and `icon_custom_emoji_id` fields, plus special actions like `request_contact`, `request_location`, `request_users`, and `request_chat`. Remove with `{ remove_keyboard: true }`.

## 5. Classic HTML Formatting (`parse_mode: 'HTML'`)

Always prefer `'HTML'` over legacy `'Markdown'` when using `sendMessage`: legacy Markdown crashes with `400 Bad Request: can't parse entities` whenever a username or title contains `_` or `*`.

Supported HTML tags: `<b>`, `<i>`, `<u>`, `<s>`, `<code>`, `<pre>`, `<a href="...">`, `<blockquote>`, `<blockquote expandable>`, `<tg-spoiler>`, `<tg-emoji emoji-id="...">`.

Always escape dynamic text before interpolating into HTML:

```js
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
```
