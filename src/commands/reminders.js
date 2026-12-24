import {
  completeReminder,
  findReminderByNumberOrId,
  getUserReminders,
} from '../services/reminderService.js';
import { formatRemindersList } from '../utils/formatters.js';
import { pickReminderKeyboard, remindersListKeyboard } from '../utils/keyboards.js';
import { escapeHtml } from '../utils/validators.js';

/**
 * Display (or edit in place) the paginated /reminders list for the current user.
 */
export async function showRemindersList(ctx, page = 1, { edit = false } = {}) {
  const user = ctx.state.user;
  const result = await getUserReminders(user.telegramId, { page, limit: 5 });

  const text = formatRemindersList(result.reminders, user.timezone, result.page, result.totalPages);
  const extra = {
    parse_mode: 'HTML',
    ...(result.reminders.length
      ? remindersListKeyboard(result.reminders, result.page, result.totalPages)
      : {}),
  };

  if (edit && ctx.callbackQuery?.message) {
    try {
      await ctx.editMessageText(text, extra);
      return;
    } catch {
      // Fallback to sending a new message if the existing message cannot be edited
    }
  }

  await ctx.reply(text, extra);
}

/**
 * Register /reminders and /done commands.
 */
export function registerRemindersCommands(bot) {
  bot.command('reminders', async (ctx) => {
    await showRemindersList(ctx, 1, { edit: false });
  });

  bot.command('done', async (ctx) => {
    const user = ctx.state.user;
    const arg = (ctx.message?.text || '').replace(/^\/done(?:@\w+)?\s*/i, '').trim();

    if (!arg) {
      const { reminders } = await getUserReminders(user.telegramId, { page: 1, limit: 10 });
      if (!reminders.length) {
        await ctx.reply('📭 You have no upcoming reminders to mark as done.');
        return;
      }

      await ctx.reply('✅ <b>Tap a reminder to mark it as completed:</b>', {
        parse_mode: 'HTML',
        ...pickReminderKeyboard(reminders, 'done'),
      });
      return;
    }

    const reminder = await findReminderByNumberOrId(user.telegramId, arg);
    if (!reminder) {
      await ctx.reply(
        '⚠️ Reminder not found. Use /reminders to see your list numbers, or type <code>/done</code> to pick from buttons.',
        { parse_mode: 'HTML' }
      );
      return;
    }

    await completeReminder(user.telegramId, reminder._id.toString());
    await ctx.reply(`✅ Marked as completed: <b>${escapeHtml(reminder.title)}</b>`, {
      parse_mode: 'HTML',
    });
  });
}
