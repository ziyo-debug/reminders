import { DateTime } from 'luxon';
import User from '../models/User.js';
import Reminder from '../models/Reminder.js';
import { isValidObjectId, isValidTimezone, validateTitle } from '../utils/validators.js';
import { calculateNextOccurrence } from '../utils/dateParser.js';

/**
 * Find an existing user by Telegram ID or create a new profile.
 * Keeps name/username up to date when users interact with the bot.
 */
export async function getOrCreateUser(from) {
  if (!from || !from.id) {
    throw new Error('Invalid Telegram user object');
  }

  const defaultTz = process.env.DEFAULT_TIMEZONE || 'UTC';
  const safeDefaultTz = isValidTimezone(defaultTz) ? defaultTz : 'UTC';

  const user = await User.findOneAndUpdate(
    { telegramId: from.id },
    {
      $set: {
        username: from.username || '',
        firstName: from.first_name || '',
        lastName: from.last_name || '',
      },
      $setOnInsert: {
        telegramId: from.id,
        timezone: safeDefaultTz,
      },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
  );

  return user;
}

/**
 * Create a new reminder owned strictly by the given user.
 */
export async function createReminder(user, { title, scheduledAt, timezone, repeat }) {
  const titleCheck = validateTitle(title);
  if (!titleCheck.valid) {
    throw new Error(titleCheck.error);
  }

  const reminder = await Reminder.create({
    userTelegramId: user.telegramId,
    user: user._id,
    title: titleCheck.title,
    scheduledAt,
    timezone: isValidTimezone(timezone) ? timezone : user.timezone,
    status: 'pending',
    repeat: repeat || { type: 'none', interval: 1, dayOfWeek: null, dayOfMonth: null, timeOfDay: null },
    notified: false,
  });

  return reminder;
}

/**
 * List a user's pending reminders sorted by next scheduled time (paginated).
 */
export async function getUserReminders(userTelegramId, { page = 1, limit = 5 } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 5));
  const filter = { userTelegramId, status: 'pending' };

  const [reminders, total] = await Promise.all([
    Reminder.find(filter)
      .sort({ scheduledAt: 1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    Reminder.countDocuments(filter),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  return { reminders, total, page: Math.min(safePage, totalPages), totalPages };
}

/**
 * Fetch a single reminder owned by the user.
 */
export async function getReminderById(userTelegramId, reminderId) {
  if (!isValidObjectId(reminderId)) return null;
  return Reminder.findOne({ _id: reminderId, userTelegramId });
}

/**
 * Resolve a user's reminder by either 1-based list number (from /reminders) OR MongoDB ObjectId.
 */
export async function findReminderByNumberOrId(userTelegramId, input) {
  const trimmed = String(input || '').trim();
  if (!trimmed) return null;

  // Match positive list index like "1", "2", "3"
  if (/^\d+$/.test(trimmed)) {
    const index = Number(trimmed) - 1;
    if (index < 0) return null;

    const items = await Reminder.find({ userTelegramId, status: 'pending' })
      .sort({ scheduledAt: 1 })
      .skip(index)
      .limit(1);

    return items[0] || null;
  }

  return getReminderById(userTelegramId, trimmed);
}

/**
 * Mark a user's reminder as completed.
 */
export async function completeReminder(userTelegramId, reminderId) {
  if (!isValidObjectId(reminderId)) return null;

  return Reminder.findOneAndUpdate(
    { _id: reminderId, userTelegramId, status: 'pending' },
    {
      $set: {
        status: 'completed',
        completedAt: new Date(),
        lockedUntil: null,
      },
    },
    { returnDocument: 'after' }
  );
}

/**
 * Cancel a user's reminder (kept for programmatic / soft-cancel support).
 */
export async function cancelReminder(userTelegramId, reminderId) {
  if (!isValidObjectId(reminderId)) return null;

  return Reminder.findOneAndUpdate(
    { _id: reminderId, userTelegramId, status: 'pending' },
    {
      $set: {
        status: 'cancelled',
        cancelledAt: new Date(),
        lockedUntil: null,
      },
    },
    { returnDocument: 'after' }
  );
}

/**
 * Permanently delete a single reminder owned by the user.
 */
export async function deleteReminder(userTelegramId, reminderId) {
  if (!isValidObjectId(reminderId)) return null;
  return Reminder.findOneAndDelete({ _id: reminderId, userTelegramId });
}

/**
 * Delete all pending reminders belonging strictly to this user.
 */
export async function clearPendingReminders(userTelegramId) {
  const result = await Reminder.deleteMany({ userTelegramId, status: 'pending' });
  return result.deletedCount || 0;
}

/**
 * Snooze a reminder by `minutes`.
 * - For one-time reminders: moves `scheduledAt` forward and resets `notified`.
 * - For recurring reminders: spawns a one-time snoozed reminder so the recurring schedule stays intact.
 */
export async function snoozeReminder(userTelegramId, reminderId, minutes = 10) {
  const reminder = await getReminderById(userTelegramId, reminderId);
  if (!reminder || reminder.status !== 'pending') return null;

  const safeMinutes = Math.min(1440, Math.max(1, Number(minutes) || 10));
  const snoozeDate = new Date(Date.now() + safeMinutes * 60 * 1000);

  if (reminder.repeat && reminder.repeat.type !== 'none') {
    const snoozedCopy = await Reminder.create({
      userTelegramId: reminder.userTelegramId,
      user: reminder.user,
      title: reminder.title,
      scheduledAt: snoozeDate,
      timezone: reminder.timezone,
      status: 'pending',
      repeat: { type: 'none', interval: 1, dayOfWeek: null, dayOfMonth: null, timeOfDay: null },
      notified: false,
      snoozeCount: 1,
    });
    return { reminder: snoozedCopy, createdSnoozeCopy: true, minutes: safeMinutes };
  }

  reminder.scheduledAt = snoozeDate;
  reminder.notified = false;
  reminder.lockedUntil = null;
  reminder.snoozeCount += 1;
  await reminder.save();

  return { reminder, createdSnoozeCopy: false, minutes: safeMinutes };
}

/**
 * Update a reminder's title.
 */
export async function updateReminderTitle(userTelegramId, reminderId, newTitle) {
  const titleCheck = validateTitle(newTitle);
  if (!titleCheck.valid) {
    throw new Error(titleCheck.error);
  }

  if (!isValidObjectId(reminderId)) return null;

  return Reminder.findOneAndUpdate(
    { _id: reminderId, userTelegramId, status: 'pending' },
    { $set: { title: titleCheck.title } },
    { returnDocument: 'after' }
  );
}

/**
 * Update a reminder's scheduled date/time (and optional repeat rule).
 */
export async function updateReminderSchedule(userTelegramId, reminderId, { scheduledAt, timezone, repeat }) {
  if (!isValidObjectId(reminderId)) return null;

  const updateFields = {
    scheduledAt,
    notified: false,
    lockedUntil: null,
  };

  if (timezone && isValidTimezone(timezone)) {
    updateFields.timezone = timezone;
  }

  if (repeat) {
    updateFields.repeat = repeat;
  }

  return Reminder.findOneAndUpdate(
    { _id: reminderId, userTelegramId, status: 'pending' },
    { $set: updateFields },
    { returnDocument: 'after' }
  );
}

/**
 * Change a reminder's repeat type (none, daily, weekly, monthly).
 * Preserves the reminder's current local wall-clock time.
 */
export async function updateReminderRepeat(userTelegramId, reminderId, repeatType) {
  const validTypes = ['none', 'daily', 'weekly', 'monthly'];
  if (!validTypes.includes(repeatType)) {
    throw new Error('Invalid repeat type.');
  }

  const reminder = await getReminderById(userTelegramId, reminderId);
  if (!reminder || reminder.status !== 'pending') return null;

  const localDt = DateTime.fromJSDate(reminder.scheduledAt, { zone: reminder.timezone });
  const timeOfDay = localDt.toFormat('HH:mm');

  if (repeatType === 'none') {
    reminder.repeat = {
      type: 'none',
      interval: 1,
      dayOfWeek: null,
      dayOfMonth: null,
      timeOfDay: null,
    };
  } else {
    reminder.repeat = {
      type: repeatType,
      interval: 1,
      dayOfWeek: repeatType === 'weekly' ? localDt.weekday : null,
      dayOfMonth: repeatType === 'monthly' ? localDt.day : null,
      timeOfDay,
    };

    // If the scheduled time already fired/passed, jump forward to the next valid future occurrence
    if (reminder.scheduledAt <= new Date() || reminder.notified) {
      reminder.scheduledAt = calculateNextOccurrence(reminder, new Date());
      reminder.notified = false;
      reminder.lockedUntil = null;
    }
  }

  await reminder.save();
  return reminder;
}

/**
 * Update a user's timezone.
 */
export async function updateUserTimezone(userTelegramId, newTimezone) {
  if (!isValidTimezone(newTimezone)) {
    throw new Error(`"${newTimezone}" is not a valid IANA timezone (e.g. Asia/Tashkent, Europe/London, UTC).`);
  }

  const tz = newTimezone.trim();
  const user = await User.findOneAndUpdate(
    { telegramId: userTelegramId },
    { $set: { timezone: tz } },
    { returnDocument: 'after' }
  );

  // Update pending reminders' display timezone so their future local schedule matches the user's preference
  await Reminder.updateMany(
    { userTelegramId, status: 'pending' },
    { $set: { timezone: tz } }
  );

  return user;
}

/**
 * Store a short-lived pending interactive action (e.g. awaiting typed title/time/timezone).
 */
export async function setPendingAction(userTelegramId, type, reminderId = null, ttlMinutes = 10) {
  return User.findOneAndUpdate(
    { telegramId: userTelegramId },
    {
      $set: {
        pendingAction: {
          type,
          reminderId: reminderId && isValidObjectId(reminderId) ? reminderId : null,
          expiresAt: new Date(Date.now() + ttlMinutes * 60 * 1000),
        },
      },
    },
    { returnDocument: 'after' }
  );
}

/**
 * Clear any pending interactive action for the user.
 */
export async function clearPendingAction(userTelegramId) {
  return User.findOneAndUpdate(
    { telegramId: userTelegramId },
    { $set: { pendingAction: { type: null, reminderId: null, expiresAt: null } } },
    { returnDocument: 'after' }
  );
}
