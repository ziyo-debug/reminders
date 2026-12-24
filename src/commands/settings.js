import { DateTime } from 'luxon';
import { updateUserTimezone } from '../services/reminderService.js';
import { formatSettingsText } from '../utils/formatters.js';
import { settingsKeyboard, timezoneKeyboard } from '../utils/keyboards.js';
import { escapeHtml, isValidTimezone } from '../utils/validators.js';

/**
 * Show (or edit in place) the timezone selection menu.
 */
export async function showTimezoneMenu(ctx, { edit = false } = {}) {
  const user = ctx.state.user;
  const localNow = DateTime.now().setZone(user.timezone).toFormat('yyyy-LL-dd HH:mm');

  const text = [
    '🌍 <b>Set Your Timezone</b>',
    '',
    `Current timezone: <code>${escapeHtml(user.timezone)}</code>`,
    `Local time right now: <b>${localNow}</b>`,
    '',
    'Pick a popular timezone below, or type:',
    '<code>/timezone Asia/Tashkent</code>',
  ].join('\n');

  const extra = {
    parse_mode: 'HTML',
    ...timezoneKeyboard(user.timezone),
  };

  if (edit && ctx.callbackQuery?.message) {
    try {
      await ctx.editMessageText(text, extra);
      return;
    } catch {
      // Fallback to reply
    }
  }

  await ctx.reply(text, extra);
}

/**
 * Show (or edit in place) the /settings dashboard.
 */
export async function showSettingsMenu(ctx, { edit = false } = {}) {
  const user = ctx.state.user;
  const text = formatSettingsText(user);
  const extra = {
    parse_mode: 'HTML',
    ...settingsKeyboard(user),
  };

  if (edit && ctx.callbackQuery?.message) {
    try {
      await ctx.editMessageText(text, extra);
      return;
    } catch {
      // Fallback to reply
    }
  }

  await ctx.reply(text, extra);
}

/**
 * Register /timezone and /settings commands.
 */
export function registerSettingsCommands(bot) {
  bot.command('timezone', async (ctx) => {
    const user = ctx.state.user;
    const arg = (ctx.message?.text || '').replace(/^\/timezone(?:@\w+)?\s*/i, '').trim();

    if (!arg) {
      await showTimezoneMenu(ctx, { edit: false });
      return;
    }

    if (!isValidTimezone(arg)) {
      await ctx.reply(
        `⚠️ <code>${escapeHtml(arg)}</code> is not a valid IANA timezone.\n\n` +
          'Examples: <code>UTC</code>, <code>Asia/Tashkent</code>, <code>Europe/London</code>, <code>America/New_York</code>, <code>Asia/Tokyo</code>.',
        { parse_mode: 'HTML' }
      );
      return;
    }

    const updated = await updateUserTimezone(user.telegramId, arg);
    const localNow = DateTime.now().setZone(updated.timezone).toFormat('yyyy-LL-dd HH:mm');

    await ctx.reply(
      `✅ Timezone updated to <code>${escapeHtml(updated.timezone)}</code>!\n🕒 Your local time is now <b>${localNow}</b>.`,
      { parse_mode: 'HTML' }
    );
  });

  bot.command('settings', async (ctx) => {
    await showSettingsMenu(ctx, { edit: false });
  });
}
