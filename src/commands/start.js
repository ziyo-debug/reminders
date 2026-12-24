import { startKeyboard } from '../utils/keyboards.js';
import { escapeHtml } from '../utils/validators.js';

/**
 * Build the /help reference message so both command and callback button share it.
 */
export function buildHelpMessage() {
  return [
    '📖 <b>Reminder Bot — Commands & Examples</b>',
    '',
    '<b>Commands:</b>',
    '• /start — Welcome message & quick menu',
    '• /help — Show this help guide',
    '• /remind — Create a new reminder',
    '• /reminders — View, edit & manage upcoming reminders',
    '• /done — Mark a reminder as completed',
    '• /delete — Delete a reminder',
    '• /clear — Delete all upcoming reminders (with confirmation)',
    '• /timezone — Set your timezone (e.g. <code>/timezone Asia/Tashkent</code>)',
    '• /settings — Configure notification preferences',
    '',
    '<b>Quick /remind examples:</b>',
    '• <code>/remind 18:30 Study mathematics</code>',
    '• <code>/remind 09:00 Go to school</code>',
    '• <code>/remind 2027-01-01 00:00 Happy New Year</code>',
    '• <code>/remind tomorrow at 8 AM to do homework</code>',
    '• <code>/remind every day at 09:00 Drink water</code>',
    '• <code>/remind every Monday at 5 PM to study</code>',
    '• <code>/remind every month on the 15th at 10:00 Pay bills</code>',
    '',
    '<b>Natural language (no command needed!):</b>',
    '• <i>"Remind me in 30 minutes to study."</i>',
    '• <i>"Remind me tomorrow at 8 AM to do homework."</i>',
    '• <i>"Remind me every Monday at 5 PM to study."</i>',
  ].join('\n');
}

/**
 * Register /start and /help command handlers.
 */
export function registerStartCommands(bot) {
  bot.start(async (ctx) => {
    const user = ctx.state.user;
    const name = escapeHtml(ctx.from.first_name || 'friend');

    const welcomeText = [
      `👋 <b>Welcome, ${name}!</b>`,
      '',
      "I'm your personal <b>Telegram Reminder Bot</b>. I'll help you remember tasks, classes, meetings, and habits right on time — privately and reliably.",
      '',
      `🌍 Your current timezone: <code>${escapeHtml(user.timezone)}</code>`,
      '<i>(Tip: set your local timezone first with /timezone so times match your clock!)</i>',
      '',
      '<b>Try sending me:</b>',
      '• <code>/remind 18:30 Study mathematics</code>',
      '• <code>Remind me in 30 minutes to study.</code>',
      '• <code>Remind me every Monday at 5 PM to study.</code>',
    ].join('\n');

    await ctx.reply(welcomeText, {
      parse_mode: 'HTML',
      ...startKeyboard(),
    });
  });

  bot.help(async (ctx) => {
    await ctx.reply(buildHelpMessage(), {
      parse_mode: 'HTML',
    });
  });
}
