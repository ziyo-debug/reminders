import {
  deleteReminder,
  findReminderByNumberOrId,
  getUserReminders,
} from '../services/reminderService.js';
import { clearConfirmKeyboard, pickReminderKeyboard } from '../utils/keyboards.js';
import { escapeHtml } from '../utils/validators.js';

/**
 * Register /delete and /clear commands.
 */
export function registerDeleteCommands(bot) {
  bot.command('delete', async (ctx) => {
    const user = ctx.state.user;
    const arg = (ctx.message?.text || '').replace(/^\/delete(?:@\w+)?\s*/i, '').trim();

    if (!arg) {
      const { reminders } = await getUserReminders(user.telegramId, { page: 1, limit: 10 });
      if (!reminders.length) {
        await ctx.reply('📭 You have no upcoming reminders to delete.');
        return;
      }

      await ctx.reply('🗑 <b>Tap a reminder to delete it:</b>', {
        parse_mode: 'HTML',
        ...pickReminderKeyboard(reminders, 'del'),
      });
      return;
    }

    const reminder = await findReminderByNumberOrId(user.telegramId, arg);
    if (!reminder) {
      await ctx.reply(
        '⚠️ Reminder not found. Use /reminders to see your list numbers, or type <code>/delete</code> to choose from buttons.',
        { parse_mode: 'HTML' }
      );
      return;
    }

    await deleteReminder(user.telegramId, reminder._id.toString());
    await ctx.reply(`🗑 Deleted reminder: <b>${escapeHtml(reminder.title)}</b>`, {
      parse_mode: 'HTML',
    });
  });

  bot.command('clear', async (ctx) => {
    const user = ctx.state.user;
    const { total } = await getUserReminders(user.telegramId, { page: 1, limit: 1 });

    if (total === 0) {
      await ctx.reply('📭 You have no upcoming reminders to clear.');
      return;
    }

    await ctx.reply(
      `⚠️ Are you sure you want to delete <b>all ${total} upcoming reminder${total === 1 ? '' : 's'}</b>?\n\nThis action cannot be undone.`,
      {
        parse_mode: 'HTML',
        ...clearConfirmKeyboard(),
      }
    );
  });
}
