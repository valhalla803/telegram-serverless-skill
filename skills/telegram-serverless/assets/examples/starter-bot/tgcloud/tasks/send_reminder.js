import { api } from 'sdk';

export default async function (input) {
  if (!input?.chatId || !input?.text) return;
  await api.sendMessage({
    chat_id: input.chatId,
    text: input.text,
  });
}
