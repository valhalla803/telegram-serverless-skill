import { api } from 'sdk';
import { markUpdateProcessed, upsertUser } from '../lib/db.js';
import { buildStartKeyboard, escapeHtml } from '../lib/telegram.js';

export default async function (message, ctx) {
  if (await markUpdateProcessed(ctx?.update?.update_id)) return;
  if (!message?.from || !message?.chat) return;

  const user = await upsertUser(message.from);
  const name = escapeHtml(message.from.first_name || 'there');

  if (message.text?.startsWith('/start')) {
    await api.sendMessage({
      chat_id: message.chat.id,
      text: `Hello <b>${name}</b>! Your bot is running on <b>Telegram Serverless</b>.`,
      parse_mode: 'HTML',
      reply_markup: buildStartKeyboard(user.taps),
    });
    return;
  }

  await api.sendMessage({
    chat_id: message.chat.id,
    text: `You said: ${escapeHtml(message.text || '(non-text message)')}`,
    parse_mode: 'HTML',
  });
}
