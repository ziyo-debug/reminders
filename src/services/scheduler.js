import cron from 'node-cron';
import { DateTime } from 'luxon';
import Reminder from '../models/Reminder.js';
import User from '../models/User.js';
import { calculateNextOccurrence } from '../utils/dateParser.js';
import { formatDateTime, formatReminderNotification, pickReminderEmoji } from '../utils/formatters.js';
import { notificationKeyboard } from '../utils/keyboards.js';
import { escapeHtml, isInQuietHours } from '../utils/validators.js';

const LOCK_DURATION_MS = 2 * 60 * 1000; // 2-minute atomic lock window
const BATCH_SIZE = 50;

let scheduledTask = null;
let isRunning = false;

/**
 * Atomically advance a recurring reminder to its next future occurrence,
 * or mark a one-time reminder as notified so it can never fire twice.
 */
async function finalizeReminderAfterDelivery(reminder, deliveredAt = new Date()) {
  const isRecurring = reminder.repeat && reminder.repeat.type !== 'none';

  if (isRecurring) {
    const nextRun = calculateNextOccurrence(reminder, deliveredAt);

    if (nextRun) {
      await Reminder.updateOne(
        { _id: reminder._id },
        {
          $set: {
            scheduledAt: nextRun,
            notified: false,
            lastNotifiedAt: deliveredAt,
            lockedUntil: null,
          },
          $inc: { notificationCount: 1 },
        }
      );
      return;
    }
  }

  // One-time reminder (or fallback if no next occurrence exists)
  await Reminder.updateOne(
    { _id: reminder._id },
    {
      $set: {
        notified: true,
        lastNotifiedAt: deliveredAt,
        lockedUntil: null,
      },
      $inc: { notificationCount: 1 },
    }
  );
}

/**
 * Process all due reminders safely using an atomic MongoDB claim lock.
 */
export async function processDueReminders(bot) {
  const now = new Date();
  const lockExpiry = new Date(now.getTime() + LOCK_DURATION_MS);

  // Fetch candidate due reminders using our compound index
  const candidates = await Reminder.find({
    status: 'pending',
    notified: false,
    scheduledAt: { $lte: now },
    $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }],
  })
    .sort({ scheduledAt: 1 })
    .limit(BATCH_SIZE)
    .select('_id')
    .lean();

  for (const candidate of candidates) {
    // Atomically claim the reminder so concurrent workers/ticks can never double-send it
    const reminder = await Reminder.findOneAndUpdate(
      {
        _id: candidate._id,
        status: 'pending',
        notified: false,
        $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }],
      },
      { $set: { lockedUntil: lockExpiry } },
      { returnDocument: 'after' }
    );

    if (!reminder) continue; // Already claimed by another worker/tick

    try {
      const user = await User.findOne({ telegramId: reminder.userTelegramId }).lean();

      // If user disabled notifications globally, skip sending while still advancing recurring schedules
      if (!user || user.settings?.notificationsEnabled === false) {
        await finalizeReminderAfterDelivery(reminder, now);
        continue;
      }

      const overdueMinutes = Math.floor((now.getTime() - reminder.scheduledAt.getTime()) / 60000);
      const snoozeMinutes = user.settings?.defaultSnoozeMinutes || 10;
      const inQuiet = isInQuietHours(user.settings?.quietHours, user.timezone, now);
      const disableNotification = user.settings?.soundEnabled === false || inQuiet;

      const messageText = formatReminderNotification(reminder, { overdueMinutes });
      const keyboard = notificationKeyboard(reminder._id, snoozeMinutes);

      await bot.telegram.sendMessage(reminder.userTelegramId, messageText, {
        parse_mode: 'HTML',
        disable_notification: disableNotification,
        ...keyboard,
      });

      await finalizeReminderAfterDelivery(reminder, now);
      console.log(`📤 Sent reminder "${reminder.title}" to user ${reminder.userTelegramId}`);
    } catch (err) {
      const errorCode = err?.response?.error_code;
      const description = err?.response?.description || err.message;

      // Permanent Telegram errors (user blocked the bot or chat doesn't exist) -> stop retrying
      if (errorCode === 403 || errorCode === 400) {
        console.warn(
          `⚠️ Cannot deliver reminder ${reminder._id} to user ${reminder.userTelegramId} (${errorCode}: ${description}). Marking as handled.`
        );
        await finalizeReminderAfterDelivery(reminder, now);
      } else {
        // Transient error (network hiccup, rate limit 429) -> release lock so next tick retries
        console.error(
          `❌ Failed to send reminder ${reminder._id} to user ${reminder.userTelegramId}:`,
          description
        );
        await Reminder.updateOne({ _id: reminder._id }, { $set: { lockedUntil: null } });
      }
    }
  }
}

/**
 * Send daily summary digests to users who enabled them when their configured local time arrives.
 */
export async function processDailySummaries(bot) {
  const now = new Date();
  const users = await User.find({
    'settings.dailySummaryEnabled': true,
    'settings.notificationsEnabled': true,
  }).lean();

  for (const user of users) {
    try {
      const zone = DateTime.now().setZone(user.timezone).isValid ? user.timezone : 'UTC';
      const localNow = DateTime.fromJSDate(now, { zone });
      const todayKey = localNow.toFormat('yyyy-LL-dd');

      if (user.settings.lastDailySummaryDate === todayKey) continue;

      const [targetH, targetM] = (user.settings.dailySummaryTime || '08:00').split(':').map(Number);
      const nowMinutes = localNow.hour * 60 + localNow.minute;
      const targetMinutes = targetH * 60 + targetM;

      // Fire within a 15-minute window starting at the configured summary time
      if (nowMinutes < targetMinutes || nowMinutes > targetMinutes + 15) continue;

      const startOfDay = localNow.startOf('day').toUTC().toJSDate();
      const endOfDay = localNow.endOf('day').toUTC().toJSDate();

      const todaysReminders = await Reminder.find({
        userTelegramId: user.telegramId,
        status: 'pending',
        notified: false,
        scheduledAt: { $gte: startOfDay, $lte: endOfDay },
      })
        .sort({ scheduledAt: 1 })
        .limit(20)
        .lean();

      // Mark sent first atomically to prevent duplicate summaries
      const claimed = await User.findOneAndUpdate(
        {
          _id: user._id,
          'settings.lastDailySummaryDate': { $ne: todayKey },
        },
        { $set: { 'settings.lastDailySummaryDate': todayKey } }
      );
      if (!claimed) continue;

      if (!todaysReminders.length) continue;

      const lines = [
        `☀️ <b>Good morning! Today's Reminders (${localNow.toFormat('ccc, d LLL')})</b>`,
        '',
      ];

      todaysReminders.forEach((r, idx) => {
        const emoji = pickReminderEmoji(r.title);
        const when = formatDateTime(r.scheduledAt, user.timezone);
        lines.push(`${idx + 1}. ${emoji} ${escapeHtml(r.title)} — <i>${escapeHtml(when)}</i>`);
      });

      const inQuiet = isInQuietHours(user.settings?.quietHours, user.timezone, now);
      await bot.telegram.sendMessage(user.telegramId, lines.join('\n'), {
        parse_mode: 'HTML',
        disable_notification: user.settings?.soundEnabled === false || inQuiet,
      });
    } catch (err) {
      console.error(`❌ Daily summary failed for user ${user.telegramId}:`, err.message);
    }
  }
}

/**
 * Run a single scheduler cycle (protected against overlapping executions).
 */
async function runTick(bot) {
  if (isRunning) return;
  isRunning = true;

  try {
    await processDueReminders(bot);
    await processDailySummaries(bot);
  } catch (err) {
    console.error('❌ Scheduler tick error:', err.message);
  } finally {
    isRunning = false;
  }
}

/**
 * Start the persistent cron scheduler.
 * Also performs an immediate startup sweep so reminders missed during downtime are delivered right away.
 */
export function startScheduler(bot) {
  const expression = process.env.SCHEDULER_CRON || '*/30 * * * * *';

  if (!cron.validate(expression)) {
    throw new Error(`Invalid SCHEDULER_CRON expression: "${expression}"`);
  }

  if (scheduledTask) {
    scheduledTask.stop();
  }

  // Immediate recovery run after server restart
  runTick(bot);

  scheduledTask = cron.schedule(expression, () => {
    runTick(bot);
  });

  console.log(`⏱️  Scheduler started with cron "${expression}"`);
  return scheduledTask;
}

/**
 * Stop the cron scheduler gracefully during shutdown.
 */
export function stopScheduler() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
    console.log('⏹️  Scheduler stopped');
  }
}
