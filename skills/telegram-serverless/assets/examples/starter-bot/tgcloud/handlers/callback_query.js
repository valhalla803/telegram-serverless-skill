import { api, tasks } from 'sdk';
import { incrementTaps, markUpdateProcessed, upsertUser } from '../lib/db.js';
import { buildStartKeyboard, isBenignEditError } from '../lib/telegram.js';

export default async function (query, ctx) {
  if (await markUpdateProcessed(ctx?.update?.update_id)) {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return;
  }

  await api.answerCallbackQuery({ callback_query_id: query.id });

  const chatId = query.message?.chat?.id;
  const messageId = query.message?.message_id;
  if (!chatId || !messageId || !query.from) return;

  await upsertUser(query.from);

  if (query.data === 'tap') {
    const updated = await incrementTaps(query.from.id);
    try {
      await api.editMessageReplyMarkup({
        chat_id: chatId,
        message_id: messageId,
        reply_markup: buildStartKeyboard(updated.taps),
      });
    } catch (err) {
      if (!isBenignEditError(err)) throw err;
    }
    return;
  }

  if (query.data === 'remind_60') {
    await tasks.enqueue(
      'send_reminder',
      { chatId, text: '60-second reminder from Telegram Serverless!' },
      { delay: 60 }
    );
    await api.sendMessage({
      chat_id: chatId,
      text: 'Scheduled a reminder for 60 seconds from now.',
    });
  }
}
