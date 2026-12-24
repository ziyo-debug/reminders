import { DateTime } from 'luxon';
import { escapeHtml } from './validators.js';
import { formatRepeatRule } from './dateParser.js';

/**
 * Pick a friendly contextual emoji based on the reminder title.
 */
export function pickReminderEmoji(title = '') {
  const lower = title.toLowerCase();
  if (/(study|math|homework|school|exam|class|read|book|learn|lesson)/.test(lower)) return '📚';
  if (/(gym|workout|run|exercise|walk|sport|yoga|swim)/.test(lower)) return '🏃';
  if (/(water|drink|hydrate)/.test(lower)) return '💧';
  if (/(medicine|pill|vitamin|doctor|dentist|health)/.test(lower)) return '💊';
  if (/(sleep|bed|nap|wake)/.test(lower)) return '😴';
  if (/(eat|lunch|dinner|breakfast|cook|meal|food|coffee)/.test(lower)) return '🍽️';
  if (/(call|phone|mom|dad|friend|text|message|email)/.test(lower)) return '📞';
  if (/(pay|bill|rent|bank|money|tax|budget|invoice)/.test(lower)) return '💳';
  if (/(meet|meeting|sync|interview|zoom|standup|work|project|deadline)/.test(lower)) return '💼';
  if (/(birthday|party|new year|celebrate|anniversary|gift)/.test(lower)) return '🎉';
  if (/(buy|shop|grocery|store|market)/.test(lower)) return '🛒';
  if (/(flight|airport|train|trip|travel|bus)/.test(lower)) return '✈️';
  return '📌';
}

/**
 * Format a UTC Date into a friendly local string in the user's timezone.
 */
export function formatDateTime(date, timezone = 'UTC') {
  const zone = DateTime.now().setZone(timezone).isValid ? timezone : 'UTC';
  const dt = DateTime.fromJSDate(new Date(date), { zone });
  const now = DateTime.now().setZone(zone);

  if (dt.hasSame(now, 'day')) {
    return `Today at ${dt.toFormat('HH:mm')}`;
  }
  if (dt.hasSame(now.plus({ days: 1 }), 'day')) {
    return `Tomorrow at ${dt.toFormat('HH:mm')}`;
  }
  if (dt.hasSame(now, 'year')) {
    return dt.toFormat('ccc, d LLL · HH:mm');
  }
  return dt.toFormat('yyyy-LL-dd HH:mm');
}

/**
 * Format just HH:mm in the user's timezone.
 */
export function formatTimeOnly(date, timezone = 'UTC') {
  const zone = DateTime.now().setZone(timezone).isValid ? timezone : 'UTC';
  return DateTime.fromJSDate(new Date(date), { zone }).toFormat('HH:mm');
}

/**
 * Format the notification message sent when a reminder triggers.
 */
export function formatReminderNotification(reminder, { overdueMinutes = 0 } = {}) {
  const emoji = pickReminderEmoji(reminder.title);
  const title = escapeHtml(reminder.title);
  const timeStr = formatTimeOnly(reminder.scheduledAt, reminder.timezone);
  const isRecurring = reminder.repeat && reminder.repeat.type !== 'none';

  const lines = [
    '🔔 <b>Your reminder</b>',
    '',
    `${emoji} ${title}`,
    `🕒 ${timeStr}`,
  ];

  if (isRecurring) {
    lines.push(`🔁 ${escapeHtml(formatRepeatRule(reminder.repeat))}`);
  }

  if (overdueMinutes >= 5) {
    const fullTime = formatDateTime(reminder.scheduledAt, reminder.timezone);
    lines.push('');
    lines.push(`<i>(Delivered late — scheduled for ${escapeHtml(fullTime)})</i>`);
  }

  return lines.join('\n');
}

/**
 * Format confirmation message after creating a reminder.
 */
export function formatReminderCreated(reminder, { rolledToTomorrow = false } = {}) {
  const emoji = pickReminderEmoji(reminder.title);
  const when = formatDateTime(reminder.scheduledAt, reminder.timezone);
  const repeatText = formatRepeatRule(reminder.repeat);

  const lines = [
    '✅ <b>Reminder saved!</b>',
    '',
    `${emoji} <b>${escapeHtml(reminder.title)}</b>`,
    `🕒 ${escapeHtml(when)}`,
    `🌍 Timezone: <code>${escapeHtml(reminder.timezone)}</code>`,
    `🔁 Repeat: ${escapeHtml(repeatText)}`,
  ];

  if (rolledToTomorrow) {
    lines.push('');
    lines.push('<i>That time already passed today, so I scheduled it for tomorrow.</i>');
  }

  return lines.join('\n');
}

/**
 * Format the /reminders list view.
 */
export function formatRemindersList(reminders, timezone, page = 1, totalPages = 1) {
  if (!reminders.length) {
    return (
      '📭 <b>You have no upcoming reminders!</b>\n\n' +
      'Create one with:\n' +
      '• <code>/remind 18:30 Study mathematics</code>\n' +
      '• <code>Remind me in 30 minutes to study</code>'
    );
  }

  const lines = [
    `📋 <b>Your Upcoming Reminders</b> (Page ${page}/${totalPages})`,
    `🌍 Timezone: <code>${escapeHtml(timezone)}</code>`,
    '',
  ];

  reminders.forEach((reminder, index) => {
    const num = (page - 1) * 5 + index + 1;
    const emoji = pickReminderEmoji(reminder.title);
    const when = formatDateTime(reminder.scheduledAt, reminder.timezone);
    const repeatBadge =
      reminder.repeat && reminder.repeat.type !== 'none'
        ? ` · 🔁 ${formatRepeatRule(reminder.repeat)}`
        : '';
    const statusBadge = reminder.notified ? ' <i>(sent — tap Done or Delete)</i>' : '';

    lines.push(
      `<b>${num}.</b> ${emoji} ${escapeHtml(reminder.title)}${statusBadge}\n` +
        `   🕒 ${escapeHtml(when)}${escapeHtml(repeatBadge)}`
    );
  });

  lines.push('');
  lines.push('<i>Tap a reminder button below to edit, complete, snooze, or delete it.</i>');
  return lines.join('\n');
}

/**
 * Format detailed view for a single reminder.
 */
export function formatReminderDetail(reminder) {
  const emoji = pickReminderEmoji(reminder.title);
  const when = formatDateTime(reminder.scheduledAt, reminder.timezone);
  const repeatText = formatRepeatRule(reminder.repeat);
  const created = formatDateTime(reminder.createdAt, reminder.timezone);

  return [
    '📌 <b>Reminder Details</b>',
    '',
    `${emoji} <b>${escapeHtml(reminder.title)}</b>`,
    `🕒 Scheduled: ${escapeHtml(when)}`,
    `🌍 Timezone: <code>${escapeHtml(reminder.timezone)}</code>`,
    `🔁 Repeat: ${escapeHtml(repeatText)}`,
    `📊 Status: <code>${escapeHtml(reminder.status)}</code>`,
    `🗓 Created: ${escapeHtml(created)}`,
  ].join('\n');
}

/**
 * Format the /settings dashboard text.
 */
export function formatSettingsText(user) {
  const s = user.settings;
  const notifIcon = s.notificationsEnabled ? '✅ On' : '🔕 Paused';
  const soundIcon = s.soundEnabled ? '🔊 On' : '🔇 Silent';
  const quietIcon = s.quietHours?.enabled
    ? `🌙 On (${s.quietHours.start}–${s.quietHours.end})`
    : '☀️ Off';
  const summaryIcon = s.dailySummaryEnabled
    ? `📅 On (${s.dailySummaryTime})`
    : 'Off';

  return [
    '⚙️ <b>Notification Settings</b>',
    '',
    `🔔 Notifications: <b>${notifIcon}</b>`,
    `🔊 Sound: <b>${soundIcon}</b>`,
    `⏰ Default snooze: <b>${s.defaultSnoozeMinutes} min</b>`,
    `🌙 Quiet hours: <b>${escapeHtml(quietIcon)}</b>`,
    `   <i>(During quiet hours, reminders arrive silently)</i>`,
    `📅 Daily summary: <b>${escapeHtml(summaryIcon)}</b>`,
    `🌍 Timezone: <code>${escapeHtml(user.timezone)}</code>`,
    '',
    'Tap any option below to customize:',
  ].join('\n');
}
