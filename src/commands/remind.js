import { parseReminderInput } from '../utils/dateParser.js';
import { formatReminderCreated } from '../utils/formatters.js';
import { reminderCreatedKeyboard } from '../utils/keyboards.js';
import { createReminder } from '../services/reminderService.js';

/**
 * Extract command arguments after `/remind` (or `/remind@BotName`).
 */
function getCommandArgs(text = '') {
  return text.replace(/^\/remind(?:@\w+)?\s*/i, '').trim();
}

/**
 * Shared helper to parse and save a reminder for both `/remind ...` and natural language messages.
 */
export async function handleCreateReminder(ctx, rawInput) {
  const user = ctx.state.user;
  const parsed = parseReminderInput(rawInput, user.timezone);

  if (parsed.error) {
    await ctx.reply(`⚠️ ${parsed.error}`, { parse_mode: 'HTML' });
    return null;
  }

  try {
    const reminder = await createReminder(user, {
      title: parsed.title,
      scheduledAt: parsed.scheduledAt,
      timezone: parsed.timezone,
      repeat: parsed.repeat,
    });

    await ctx.reply(
      formatReminderCreated(reminder, { rolledToTomorrow: Boolean(parsed.rolledToTomorrow) }),
      {
        parse_mode: 'HTML',
        ...reminderCreatedKeyboard(reminder._id),
      }
    );

    return reminder;
  } catch (err) {
    await ctx.reply(`❌ Could not save reminder: ${err.message}`);
    return null;
  }
}

/**
 * Register the /remind command handler.
 */
export function registerRemindCommand(bot) {
  bot.command('remind', async (ctx) => {
    const args = getCommandArgs(ctx.message?.text || '');

    if (!args) {
      await ctx.reply(
        [
          '📝 <b>How to create a reminder:</b>',
          '',
          '• <code>/remind 18:30 Study mathematics</code>',
          '• <code>/remind 09:00 Go to school</code>',
          '• <code>/remind 2027-01-01 00:00 Happy New Year</code>',
          '• <code>/remind in 30 minutes to study</code>',
          '• <code>/remind tomorrow at 8 AM to do homework</code>',
          '• <code>/remind every day at 09:00 Drink water</code>',
          '• <code>/remind every Monday at 5 PM to study</code>',
          '• <code>/remind every month on the 15th at 10:00 Pay bills</code>',
          '',
          'You can also just write naturally without a command:',
          '<i>"Remind me in 30 minutes to study."</i>',
        ].join('\n'),
        { parse_mode: 'HTML' }
      );
      return;
    }

    await handleCreateReminder(ctx, args);
  });
}
