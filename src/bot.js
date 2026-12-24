import { Telegraf, Markup } from 'telegraf';
import { DateTime } from 'luxon';
import {
  clearPendingAction,
  clearPendingReminders,
  completeReminder,
  deleteReminder,
  getOrCreateUser,
  getReminderById,
  setPendingAction,
  snoozeReminder,
  updateReminderRepeat,
  updateReminderSchedule,
  updateReminderTitle,
  updateUserTimezone,
} from './services/reminderService.js';
import { buildHelpMessage, registerStartCommands } from './commands/start.js';
import { handleCreateReminder, registerRemindCommand } from './commands/remind.js';
import { registerRemindersCommands, showRemindersList } from './commands/reminders.js';
import { registerDeleteCommands } from './commands/delete.js';
import {
  registerSettingsCommands,
  showSettingsMenu,
  showTimezoneMenu,
} from './commands/settings.js';
import {
  looksLikeNaturalReminder,
  parseTimeOnlyInput,
} from './utils/dateParser.js';
import {
  formatDateTime,
  formatReminderDetail,
  formatSettingsText,
} from './utils/formatters.js';
import {
  cancelInputKeyboard,
  editReminderKeyboard,
  reminderDetailKeyboard,
  repeatOptionsKeyboard,
  settingsKeyboard,
  snoozeOptionsKeyboard,
} from './utils/keyboards.js';
import {
  escapeHtml,
  isValidTimeFormat,
  isValidTimezone,
  parseQuietHoursRange,
} from './utils/validators.js';

/**
 * Helper to safely acknowledge a Telegram callback query.
 */
async function safeAnswer(ctx, text = '', showAlert = false) {
  try {
    await ctx.answerCbQuery(text, { show_alert: showAlert });
  } catch {
    // Ignore expired callback query errors
  }
}

/**
 * Configure and return a Telegraf bot instance with all commands, actions, and middleware.
 */
export function createBot(token) {
  if (!token || token.includes('your_telegram_bot_token')) {
    throw new Error(
      'BOT_TOKEN is missing or still uses a placeholder. Please set your real token from @BotFather in .env'
    );
  }

  const bot = new Telegraf(token);

  // Global middleware: ensure every interacting user exists in MongoDB and is attached to ctx.state.user
  bot.use(async (ctx, next) => {
    if (ctx.from) {
      try {
        ctx.state.user = await getOrCreateUser(ctx.from);
      } catch (err) {
        console.error('❌ Failed to load user profile:', err.message);
        if (ctx.chat) {
          await ctx.reply('⚠️ Temporary database error. Please try again in a moment.');
        }
        return;
      }

      // If the user sends a new slash command, clear any lingering pending input prompt
      const text = ctx.message?.text;
      if (text && text.startsWith('/') && ctx.state.user.pendingAction?.type) {
        ctx.state.user = await clearPendingAction(ctx.from.id);
      }
    }

    return next();
  });

  // Register all slash commands
  registerStartCommands(bot);
  registerRemindCommand(bot);
  registerRemindersCommands(bot);
  registerDeleteCommands(bot);
  registerSettingsCommands(bot);

  // ---------------------------------------------------------------------------
  // Inline Keyboard Callback Handlers
  // ---------------------------------------------------------------------------

  bot.action('noop', (ctx) => safeAnswer(ctx));

  bot.action('nav:close', async (ctx) => {
    await safeAnswer(ctx);
    try {
      await ctx.deleteMessage();
    } catch {
      await ctx.editMessageText('Cancelled.').catch(() => {});
    }
  });

  bot.action('action:cancel', async (ctx) => {
    await clearPendingAction(ctx.from.id);
    await safeAnswer(ctx, 'Cancelled');
    await ctx.editMessageText('Cancelled.').catch(() => {});
  });

  bot.action(/^nav:reminders:(\d+)$/, async (ctx) => {
    const page = Number(ctx.match[1]) || 1;
    await safeAnswer(ctx);
    await showRemindersList(ctx, page, { edit: true });
  });

  bot.action('nav:settings', async (ctx) => {
    await safeAnswer(ctx);
    await showSettingsMenu(ctx, { edit: true });
  });

  bot.action('nav:timezone', async (ctx) => {
    await safeAnswer(ctx);
    await showTimezoneMenu(ctx, { edit: true });
  });

  bot.action('nav:help', async (ctx) => {
    await safeAnswer(ctx);
    await ctx.reply(buildHelpMessage(), { parse_mode: 'HTML' });
  });

  // View details of a single reminder
  bot.action(/^view:([a-f0-9]{24})$/i, async (ctx) => {
    const reminderId = ctx.match[1];
    const reminder = await getReminderById(ctx.from.id, reminderId);
    if (!reminder) {
      await safeAnswer(ctx, 'Reminder not found or already deleted.', true);
      return;
    }

    const snoozeMin = ctx.state.user.settings?.defaultSnoozeMinutes || 10;
    await safeAnswer(ctx);
    await ctx.editMessageText(formatReminderDetail(reminder), {
      parse_mode: 'HTML',
      ...reminderDetailKeyboard(reminder._id, snoozeMin),
    });
  });

  // Mark reminder as Done
  bot.action(/^done:([a-f0-9]{24})$/i, async (ctx) => {
    const reminderId = ctx.match[1];
    const existing = await getReminderById(ctx.from.id, reminderId);

    if (!existing || existing.status !== 'pending') {
      await safeAnswer(ctx, 'Reminder not found or already completed.', true);
      return;
    }

    // For recurring reminders tapped right after a notification, acknowledge this occurrence
    // and offer a one-tap button to stop future repeats if desired
    const isNotificationMessage = (ctx.callbackQuery?.message?.text || '').includes('Your reminder');
    const isRecurring = existing.repeat && existing.repeat.type !== 'none';

    if (isRecurring && isNotificationMessage) {
      const nextTime = formatDateTime(existing.scheduledAt, existing.timezone);
      await safeAnswer(ctx, 'Done for today!');
      await ctx.editMessageText(
        `✅ <b>Marked done:</b> ${escapeHtml(existing.title)}\n🔁 Next occurrence: <i>${escapeHtml(nextTime)}</i>`,
        {
          parse_mode: 'HTML',
          ...Markup.inlineKeyboard([
            [Markup.button.callback('⏹ Stop repeating', `stop:${existing._id}`)],
          ]),
        }
      );
      return;
    }

    const completed = await completeReminder(ctx.from.id, reminderId);
    if (!completed) {
      await safeAnswer(ctx, 'Reminder not found or already completed.', true);
      return;
    }

    await safeAnswer(ctx, 'Marked as done! ✅');
    await ctx.editMessageText(
      `✅ <b>Completed:</b> ${escapeHtml(completed.title)}`,
      { parse_mode: 'HTML' }
    );
  });

  // Stop repeating a recurring reminder completely
  bot.action(/^stop:([a-f0-9]{24})$/i, async (ctx) => {
    const reminderId = ctx.match[1];
    const completed = await completeReminder(ctx.from.id, reminderId);
    if (!completed) {
      await safeAnswer(ctx, 'Reminder already stopped or deleted.', true);
      return;
    }

    await safeAnswer(ctx, 'Repeating stopped');
    await ctx.editMessageText(
      `⏹ <b>Stopped repeating:</b> ${escapeHtml(completed.title)}`,
      { parse_mode: 'HTML' }
    );
  });

  // Delete a single reminder
  bot.action(/^del:([a-f0-9]{24})$/i, async (ctx) => {
    const reminderId = ctx.match[1];
    const deleted = await deleteReminder(ctx.from.id, reminderId);
    if (!deleted) {
      await safeAnswer(ctx, 'Reminder not found or already deleted.', true);
      return;
    }

    await safeAnswer(ctx, 'Reminder deleted 🗑');
    await ctx.editMessageText(
      `🗑 <b>Deleted:</b> ${escapeHtml(deleted.title)}`,
      { parse_mode: 'HTML' }
    );
  });

  // Snooze a reminder
  bot.action(/^snooze:([a-f0-9]{24}):(\d+)$/i, async (ctx) => {
    const reminderId = ctx.match[1];
    const minutes = Number(ctx.match[2]) || 10;

    const result = await snoozeReminder(ctx.from.id, reminderId, minutes);
    if (!result) {
      await safeAnswer(ctx, 'Reminder not found or already completed.', true);
      return;
    }

    const newTime = formatDateTime(result.reminder.scheduledAt, result.reminder.timezone);
    await safeAnswer(ctx, `Snoozed for ${result.minutes} min ⏰`);

    const note = result.createdSnoozeCopy
      ? '\n<i>(Your recurring schedule stays unchanged.)</i>'
      : '';

    await ctx.editMessageText(
      `⏰ <b>Snoozed for ${result.minutes} min</b>\n\n` +
        `📌 ${escapeHtml(result.reminder.title)}\n` +
        `🕒 Next alert: <b>${escapeHtml(newTime)}</b>${note}`,
      { parse_mode: 'HTML' }
    );
  });

  // Edit menu
  bot.action(/^edit:([a-f0-9]{24})$/i, async (ctx) => {
    const reminderId = ctx.match[1];
    const reminder = await getReminderById(ctx.from.id, reminderId);
    if (!reminder || reminder.status !== 'pending') {
      await safeAnswer(ctx, 'Reminder not found.', true);
      return;
    }

    await safeAnswer(ctx);
    await ctx.editMessageText(
      `✏️ <b>Edit Reminder</b>\n\n${formatReminderDetail(reminder)}`,
      {
        parse_mode: 'HTML',
        ...editReminderKeyboard(reminder._id),
      }
    );
  });

  // Prompt user for a new title
  bot.action(/^edit_title:([a-f0-9]{24})$/i, async (ctx) => {
    const reminderId = ctx.match[1];
    const reminder = await getReminderById(ctx.from.id, reminderId);
    if (!reminder || reminder.status !== 'pending') {
      await safeAnswer(ctx, 'Reminder not found.', true);
      return;
    }

    await setPendingAction(ctx.from.id, 'edit_title', reminderId);
    await safeAnswer(ctx);
    await ctx.reply(
      `📝 Send the new title for:\n<i>${escapeHtml(reminder.title)}</i>`,
      {
        parse_mode: 'HTML',
        ...cancelInputKeyboard(),
      }
    );
  });

  // Prompt user for a new date/time
  bot.action(/^edit_time:([a-f0-9]{24})$/i, async (ctx) => {
    const reminderId = ctx.match[1];
    const reminder = await getReminderById(ctx.from.id, reminderId);
    if (!reminder || reminder.status !== 'pending') {
      await safeAnswer(ctx, 'Reminder not found.', true);
      return;
    }

    await setPendingAction(ctx.from.id, 'edit_time', reminderId);
    await safeAnswer(ctx);
    await ctx.reply(
      `🕒 Send the new time for <b>${escapeHtml(reminder.title)}</b>:\n\n` +
        'Examples:\n' +
        '• <code>19:30</code>\n' +
        '• <code>tomorrow at 9 AM</code>\n' +
        '• <code>2027-01-01 00:00</code>\n' +
        '• <code>every Monday at 5 PM</code>',
      {
        parse_mode: 'HTML',
        ...cancelInputKeyboard(),
      }
    );
  });

  // Show repeat options
  bot.action(/^edit_repeat:([a-f0-9]{24})$/i, async (ctx) => {
    const reminderId = ctx.match[1];
    const reminder = await getReminderById(ctx.from.id, reminderId);
    if (!reminder || reminder.status !== 'pending') {
      await safeAnswer(ctx, 'Reminder not found.', true);
      return;
    }

    await safeAnswer(ctx);
    await ctx.editMessageText(
      `🔁 <b>Choose repeat schedule for:</b>\n${escapeHtml(reminder.title)}`,
      {
        parse_mode: 'HTML',
        ...repeatOptionsKeyboard(reminder._id, reminder.repeat?.type || 'none'),
      }
    );
  });

  // Save new repeat rule
  bot.action(/^set_repeat:([a-f0-9]{24}):(none|daily|weekly|monthly)$/i, async (ctx) => {
    const [, reminderId, repeatType] = ctx.match;
    const updated = await updateReminderRepeat(ctx.from.id, reminderId, repeatType);
    if (!updated) {
      await safeAnswer(ctx, 'Reminder not found.', true);
      return;
    }

    await safeAnswer(ctx, `Repeat set to ${repeatType}`);
    await ctx.editMessageText(formatReminderDetail(updated), {
      parse_mode: 'HTML',
      ...reminderDetailKeyboard(updated._id, ctx.state.user.settings?.defaultSnoozeMinutes || 10),
    });
  });

  // Clear all confirmation
  bot.action('clear:confirm', async (ctx) => {
    const count = await clearPendingReminders(ctx.from.id);
    await safeAnswer(ctx, `Deleted ${count} reminder(s)`);
    await ctx.editMessageText(
      `🗑 Cleared <b>${count}</b> upcoming reminder${count === 1 ? '' : 's'}.`,
      { parse_mode: 'HTML' }
    );
  });

  bot.action('clear:cancel', async (ctx) => {
    await safeAnswer(ctx, 'Cancelled');
    await ctx.editMessageText('👌 Cancelled. Your reminders are safe.');
  });

  // Timezone selection
  bot.action('tz:custom', async (ctx) => {
    await setPendingAction(ctx.from.id, 'set_timezone');
    await safeAnswer(ctx);
    await ctx.reply(
      '🌍 Type any valid IANA timezone name.\n\n' +
        'Examples:\n' +
        '• <code>Asia/Tashkent</code>\n' +
        '• <code>Europe/Paris</code>\n' +
        '• <code>America/Toronto</code>\n' +
        '• <code>Asia/Singapore</code>',
      {
        parse_mode: 'HTML',
        ...cancelInputKeyboard(),
      }
    );
  });

  bot.action(/^tz:(.+)$/, async (ctx) => {
    const tz = ctx.match[1];
    if (!isValidTimezone(tz)) {
      await safeAnswer(ctx, 'Invalid timezone', true);
      return;
    }

    const updated = await updateUserTimezone(ctx.from.id, tz);
    ctx.state.user = updated;
    const localNow = DateTime.now().setZone(updated.timezone).toFormat('yyyy-LL-dd HH:mm');

    await safeAnswer(ctx, `Timezone set to ${updated.timezone}`);
    await ctx.editMessageText(
      `✅ Timezone updated to <code>${escapeHtml(updated.timezone)}</code>!\n🕒 Your local time is now <b>${localNow}</b>.`,
      {
        parse_mode: 'HTML',
        ...settingsKeyboard(updated),
      }
    );
  });

  // Settings toggles
  bot.action('set:toggle_notif', async (ctx) => {
    const user = ctx.state.user;
    user.settings.notificationsEnabled = !user.settings.notificationsEnabled;
    await user.save();

    await safeAnswer(
      ctx,
      user.settings.notificationsEnabled ? 'Notifications enabled' : 'Notifications paused'
    );
    await ctx.editMessageText(formatSettingsText(user), {
      parse_mode: 'HTML',
      ...settingsKeyboard(user),
    });
  });

  bot.action('set:toggle_sound', async (ctx) => {
    const user = ctx.state.user;
    user.settings.soundEnabled = !user.settings.soundEnabled;
    await user.save();

    await safeAnswer(ctx, user.settings.soundEnabled ? 'Sound ON' : 'Silent mode ON');
    await ctx.editMessageText(formatSettingsText(user), {
      parse_mode: 'HTML',
      ...settingsKeyboard(user),
    });
  });

  bot.action('set:toggle_quiet', async (ctx) => {
    const user = ctx.state.user;
    user.settings.quietHours.enabled = !user.settings.quietHours.enabled;
    await user.save();

    await safeAnswer(
      ctx,
      user.settings.quietHours.enabled ? 'Quiet hours enabled' : 'Quiet hours disabled'
    );
    await ctx.editMessageText(formatSettingsText(user), {
      parse_mode: 'HTML',
      ...settingsKeyboard(user),
    });
  });

  bot.action('set:quiet_time', async (ctx) => {
    await setPendingAction(ctx.from.id, 'set_quiet_hours');
    await safeAnswer(ctx);
    await ctx.reply(
      '🌙 Send your quiet hours range in 24-hour format:\n\n' +
        'Example: <code>22:00-07:00</code>\n' +
        '<i>During quiet hours, reminders will still arrive silently.</i>',
      {
        parse_mode: 'HTML',
        ...cancelInputKeyboard(),
      }
    );
  });

  bot.action('set:snooze_menu', async (ctx) => {
    const user = ctx.state.user;
    await safeAnswer(ctx);
    await ctx.editMessageText(
      `⏰ <b>Choose your default snooze duration:</b>\nCurrent: <b>${user.settings.defaultSnoozeMinutes} min</b>`,
      {
        parse_mode: 'HTML',
        ...snoozeOptionsKeyboard(user.settings.defaultSnoozeMinutes),
      }
    );
  });

  bot.action(/^set:snooze:(\d+)$/, async (ctx) => {
    const minutes = Number(ctx.match[1]);
    if (![5, 10, 15, 30, 60].includes(minutes)) {
      await safeAnswer(ctx, 'Invalid duration', true);
      return;
    }

    const user = ctx.state.user;
    user.settings.defaultSnoozeMinutes = minutes;
    await user.save();

    await safeAnswer(ctx, `Default snooze: ${minutes} min`);
    await ctx.editMessageText(formatSettingsText(user), {
      parse_mode: 'HTML',
      ...settingsKeyboard(user),
    });
  });

  bot.action('set:toggle_summary', async (ctx) => {
    const user = ctx.state.user;
    user.settings.dailySummaryEnabled = !user.settings.dailySummaryEnabled;
    await user.save();

    await safeAnswer(
      ctx,
      user.settings.dailySummaryEnabled ? 'Daily summary enabled' : 'Daily summary disabled'
    );
    await ctx.editMessageText(formatSettingsText(user), {
      parse_mode: 'HTML',
      ...settingsKeyboard(user),
    });
  });

  bot.action('set:summary_time', async (ctx) => {
    await setPendingAction(ctx.from.id, 'set_daily_time');
    await safeAnswer(ctx);
    await ctx.reply(
      '📅 Send the time for your daily reminder summary in 24-hour format:\n\n' +
        'Example: <code>08:00</code>',
      {
        parse_mode: 'HTML',
        ...cancelInputKeyboard(),
      }
    );
  });

  // ---------------------------------------------------------------------------
  // Plain Text Handler (Stateful Edit Flows + Natural Language Reminders)
  // ---------------------------------------------------------------------------
  bot.on('text', async (ctx) => {
    const text = ctx.message.text.trim();
    if (text.startsWith('/')) return;

    const user = ctx.state.user;
    const pending = user.pendingAction;
    const isPendingActive =
      pending?.type && (!pending.expiresAt || new Date(pending.expiresAt) > new Date());

    if (isPendingActive) {
      if (pending.type === 'edit_title') {
        try {
          const updated = await updateReminderTitle(
            user.telegramId,
            pending.reminderId?.toString(),
            text
          );
          await clearPendingAction(user.telegramId);

          if (!updated) {
            await ctx.reply('⚠️ That reminder no longer exists.');
            return;
          }

          await ctx.reply(`✅ Title updated!\n\n${formatReminderDetail(updated)}`, {
            parse_mode: 'HTML',
            ...reminderDetailKeyboard(updated._id, user.settings?.defaultSnoozeMinutes || 10),
          });
        } catch (err) {
          await ctx.reply(`⚠️ ${err.message}`, cancelInputKeyboard());
        }
        return;
      }

      if (pending.type === 'edit_time') {
        const parsed = parseTimeOnlyInput(text, user.timezone);
        if (parsed.error) {
          await ctx.reply(`⚠️ ${parsed.error}`, {
            parse_mode: 'HTML',
            ...cancelInputKeyboard(),
          });
          return;
        }

        const updated = await updateReminderSchedule(
          user.telegramId,
          pending.reminderId?.toString(),
          {
            scheduledAt: parsed.scheduledAt,
            timezone: parsed.timezone,
            repeat: parsed.repeat,
          }
        );
        await clearPendingAction(user.telegramId);

        if (!updated) {
          await ctx.reply('⚠️ That reminder no longer exists.');
          return;
        }

        await ctx.reply(`✅ Time updated!\n\n${formatReminderDetail(updated)}`, {
          parse_mode: 'HTML',
          ...reminderDetailKeyboard(updated._id, user.settings?.defaultSnoozeMinutes || 10),
        });
        return;
      }

      if (pending.type === 'set_timezone') {
        if (!isValidTimezone(text)) {
          await ctx.reply(
            `⚠️ <code>${escapeHtml(text)}</code> is not a valid IANA timezone. Try e.g. <code>Asia/Tashkent</code> or <code>Europe/London</code>.`,
            {
              parse_mode: 'HTML',
              ...cancelInputKeyboard(),
            }
          );
          return;
        }

        const updated = await updateUserTimezone(user.telegramId, text);
        await clearPendingAction(user.telegramId);
        const localNow = DateTime.now().setZone(updated.timezone).toFormat('yyyy-LL-dd HH:mm');

        await ctx.reply(
          `✅ Timezone updated to <code>${escapeHtml(updated.timezone)}</code>!\n🕒 Local time: <b>${localNow}</b>`,
          { parse_mode: 'HTML' }
        );
        return;
      }

      if (pending.type === 'set_quiet_hours') {
        const range = parseQuietHoursRange(text);
        if (!range) {
          await ctx.reply(
            '⚠️ Please use the format <code>HH:mm-HH:mm</code>, for example <code>22:00-07:00</code>.',
            {
              parse_mode: 'HTML',
              ...cancelInputKeyboard(),
            }
          );
          return;
        }

        user.settings.quietHours = { enabled: true, start: range.start, end: range.end };
        user.pendingAction = { type: null, reminderId: null, expiresAt: null };
        await user.save();

        await ctx.reply(
          `🌙 Quiet hours updated to <b>${range.start}–${range.end}</b> and enabled!`,
          { parse_mode: 'HTML' }
        );
        return;
      }

      if (pending.type === 'set_daily_time') {
        if (!isValidTimeFormat(text)) {
          await ctx.reply('⚠️ Please use 24-hour format like <code>08:00</code> or <code>07:30</code>.', {
            parse_mode: 'HTML',
            ...cancelInputKeyboard(),
          });
          return;
        }

        user.settings.dailySummaryTime = text;
        user.settings.dailySummaryEnabled = true;
        user.settings.lastDailySummaryDate = null;
        user.pendingAction = { type: null, reminderId: null, expiresAt: null };
        await user.save();

        await ctx.reply(`📅 Daily summary enabled for <b>${text}</b> (${escapeHtml(user.timezone)})!`, {
          parse_mode: 'HTML',
        });
        return;
      }
    }

    // Natural language reminder detection (e.g., "Remind me in 30 minutes to study.")
    if (looksLikeNaturalReminder(text)) {
      await handleCreateReminder(ctx, text);
      return;
    }

    // Friendly fallback message
    await ctx.reply(
      '💬 To create a reminder, try:\n' +
        '• <code>/remind 18:30 Study mathematics</code>\n' +
        '• <code>Remind me in 30 minutes to study.</code>\n\n' +
        'Or use /help to see all commands.',
      { parse_mode: 'HTML' }
    );
  });

  // Global error handler so unexpected errors never crash the bot
  bot.catch(async (err, ctx) => {
    console.error(`❌ Bot error on update ${ctx.update?.update_id}:`, err);
    try {
      await ctx.reply('⚠️ Something went wrong while processing your request. Please try again.');
    } catch {
      // Ignore reply failure
    }
  });

  return bot;
}

/**
 * Register slash commands in Telegram's built-in command menu.
 */
export async function registerBotMenuCommands(bot) {
  await bot.telegram.setMyCommands([
    { command: 'start', description: 'Welcome message and quick menu' },
    { command: 'remind', description: 'Create a reminder' },
    { command: 'reminders', description: 'View and manage upcoming reminders' },
    { command: 'done', description: 'Mark a reminder as completed' },
    { command: 'delete', description: 'Delete a reminder' },
    { command: 'clear', description: 'Delete all upcoming reminders' },
    { command: 'timezone', description: 'Set your timezone' },
    { command: 'settings', description: 'Configure notification preferences' },
    { command: 'help', description: 'Show available commands and examples' },
  ]);
}
