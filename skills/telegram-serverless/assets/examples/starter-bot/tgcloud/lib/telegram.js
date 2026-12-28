export function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function isBenignEditError(err) {
  const desc = err?.description || '';
  return err?.code === 400 && desc.includes('message is not modified');
}

export function buildStartKeyboard(taps = 0) {
  return {
    inline_keyboard: [
      [
        {
          text: `Tap me (${taps})`,
          callback_data: 'tap',
          style: 'primary',
        },
        {
          text: 'Remind in 60s',
          callback_data: 'remind_60',
          style: 'success',
        },
      ],
    ],
  };
}
