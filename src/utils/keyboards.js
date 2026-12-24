import { Markup } from 'telegraf';

export const POPULAR_TIMEZONES = [
  { label: 'UTC', value: 'UTC' },
  { label: 'London', value: 'Europe/London' },
  { label: 'Berlin', value: 'Europe/Berlin' },
  { label: 'Moscow', value: 'Europe/Moscow' },
  { label: 'Tashkent', value: 'Asia/Tashkent' },
  { label: 'Dubai', value: 'Asia/Dubai' },
  { label: 'Mumbai', value: 'Asia/Kolkata' },
  { label: 'Tokyo', value: 'Asia/Tokyo' },
  { label: 'New York', value: 'America/New_York' },
  { label: 'Chicago', value: 'America/Chicago' },
  { label: 'Los Angeles', value: 'America/Los_Angeles' },
  { label: 'Sydney', value: 'Australia/Sydney' },
];

/**
 * Welcome inline keyboard for /start.
 */
export function startKeyboard() {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('📋 My Reminders', 'nav:reminders:1'),
      Markup.button.callback('⚙️ Settings', 'nav:settings'),
    ],
    [
      Markup.button.callback('🌍 Set Timezone', 'nav:timezone'),
      Markup.button.callback('❓ Help', 'nav:help'),
    ],
  ]);
}

/**
 * Inline keyboard attached to a fired reminder notification.
 * Matches: [✅ Done] [🗑 Delete] [⏰ Snooze 10 min]
 */
export function notificationKeyboard(reminderId, snoozeMinutes = 10) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('✅ Done', `done:${reminderId}`),
      Markup.button.callback('🗑 Delete', `del:${reminderId}`),
      Markup.button.callback(`⏰ Snooze ${snoozeMinutes} min`, `snooze:${reminderId}:${snoozeMinutes}`),
    ],
  ]);
}

/**
 * Quick action buttons after creating a reminder.
 */
export function reminderCreatedKeyboard(reminderId) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('✏️ Edit', `edit:${reminderId}`),
      Markup.button.callback('🗑 Delete', `del:${reminderId}`),
    ],
    [Markup.button.callback('📋 View All Reminders', 'nav:reminders:1')],
  ]);
}

/**
 * Keyboard for the /reminders list view with per-reminder actions and pagination.
 */
export function remindersListKeyboard(reminders, page = 1, totalPages = 1) {
  const rows = reminders.map((reminder, index) => {
    const num = (page - 1) * 5 + index + 1;
    const shortTitle = reminder.title.length > 22 ? `${reminder.title.slice(0, 21)}…` : reminder.title;
    return [
      Markup.button.callback(`${num}. ${shortTitle}`, `view:${reminder._id}`),
      Markup.button.callback('✏️', `edit:${reminder._id}`),
      Markup.button.callback('✅', `done:${reminder._id}`),
      Markup.button.callback('🗑', `del:${reminder._id}`),
    ];
  });

  if (totalPages > 1) {
    const navRow = [];
    if (page > 1) navRow.push(Markup.button.callback('⬅️ Prev', `nav:reminders:${page - 1}`));
    navRow.push(Markup.button.callback(`${page}/${totalPages}`, 'noop'));
    if (page < totalPages) navRow.push(Markup.button.callback('Next ➡️', `nav:reminders:${page + 1}`));
    rows.push(navRow);
  }

  return Markup.inlineKeyboard(rows);
}

/**
 * Keyboard for viewing a single reminder's details.
 */
export function reminderDetailKeyboard(reminderId, snoozeMinutes = 10) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('✅ Done', `done:${reminderId}`),
      Markup.button.callback(`⏰ Snooze ${snoozeMinutes}m`, `snooze:${reminderId}:${snoozeMinutes}`),
    ],
    [
      Markup.button.callback('✏️ Edit', `edit:${reminderId}`),
      Markup.button.callback('🗑 Delete', `del:${reminderId}`),
    ],
    [Markup.button.callback('⬅️ Back to list', 'nav:reminders:1')],
  ]);
}

/**
 * Keyboard for editing a reminder (title, time, repeat mode).
 */
export function editReminderKeyboard(reminderId) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('📝 Edit Title', `edit_title:${reminderId}`),
      Markup.button.callback('🕒 Edit Time', `edit_time:${reminderId}`),
    ],
    [Markup.button.callback('🔁 Change Repeat', `edit_repeat:${reminderId}`)],
    [Markup.button.callback('⬅️ Back', `view:${reminderId}`)],
  ]);
}

/**
 * Keyboard to pick a repeat rule while editing a reminder.
 */
export function repeatOptionsKeyboard(reminderId, currentType = 'none') {
  const mark = (type, label) => (currentType === type ? `• ${label} ✓` : label);
  return Markup.inlineKeyboard([
    [
      Markup.button.callback(mark('none', 'Once'), `set_repeat:${reminderId}:none`),
      Markup.button.callback(mark('daily', 'Daily'), `set_repeat:${reminderId}:daily`),
    ],
    [
      Markup.button.callback(mark('weekly', 'Weekly'), `set_repeat:${reminderId}:weekly`),
      Markup.button.callback(mark('monthly', 'Monthly'), `set_repeat:${reminderId}:monthly`),
    ],
    [Markup.button.callback('⬅️ Back to Edit', `edit:${reminderId}`)],
  ]);
}

/**
 * Interactive picker for /delete or /done when called without an argument.
 */
export function pickReminderKeyboard(reminders, actionPrefix) {
  const icon = actionPrefix === 'del' ? '🗑' : '✅';
  const rows = reminders.map((reminder, idx) => {
    const label = reminder.title.length > 34 ? `${reminder.title.slice(0, 33)}…` : reminder.title;
    return [Markup.button.callback(`${icon} ${idx + 1}. ${label}`, `${actionPrefix}:${reminder._id}`)];
  });
  rows.push([Markup.button.callback('❌ Cancel', 'nav:close')]);
  return Markup.inlineKeyboard(rows);
}

/**
 * Confirmation keyboard for /clear.
 */
export function clearConfirmKeyboard() {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('⚠️ Yes, delete all', 'clear:confirm'),
      Markup.button.callback('❌ Cancel', 'clear:cancel'),
    ],
  ]);
}

/**
 * Timezone selection keyboard.
 */
export function timezoneKeyboard(currentTimezone = 'UTC') {
  const rows = [];
  for (let i = 0; i < POPULAR_TIMEZONES.length; i += 2) {
    const pair = POPULAR_TIMEZONES.slice(i, i + 2).map((tz) =>
      Markup.button.callback(
        tz.value === currentTimezone ? `✓ ${tz.label}` : tz.label,
        `tz:${tz.value}`
      )
    );
    rows.push(pair);
  }
  rows.push([Markup.button.callback('⌨️ Type custom timezone', 'tz:custom')]);
  rows.push([Markup.button.callback('⬅️ Back to Settings', 'nav:settings')]);
  return Markup.inlineKeyboard(rows);
}

/**
 * Main /settings inline keyboard.
 */
export function settingsKeyboard(user) {
  const s = user.settings;
  return Markup.inlineKeyboard([
    [
      Markup.button.callback(
        s.notificationsEnabled ? '🔔 Notifications: ON' : '🔕 Notifications: OFF',
        'set:toggle_notif'
      ),
      Markup.button.callback(
        s.soundEnabled ? '🔊 Sound: ON' : '🔇 Sound: OFF',
        'set:toggle_sound'
      ),
    ],
    [
      Markup.button.callback(`⏰ Snooze: ${s.defaultSnoozeMinutes} min`, 'set:snooze_menu'),
      Markup.button.callback(
        s.quietHours?.enabled ? '🌙 Quiet Hours: ON' : '☀️ Quiet Hours: OFF',
        'set:toggle_quiet'
      ),
    ],
    [
      Markup.button.callback('🕐 Set Quiet Hours', 'set:quiet_time'),
      Markup.button.callback(
        s.dailySummaryEnabled ? `📅 Summary: ${s.dailySummaryTime}` : '📅 Summary: OFF',
        'set:toggle_summary'
      ),
    ],
    [
      Markup.button.callback('🕣 Summary Time', 'set:summary_time'),
      Markup.button.callback('🌍 Timezone', 'nav:timezone'),
    ],
  ]);
}

/**
 * Default snooze duration choices.
 */
export function snoozeOptionsKeyboard(currentMinutes = 10) {
  const options = [5, 10, 15, 30, 60];
  const row = options.map((m) =>
    Markup.button.callback(m === currentMinutes ? `✓ ${m}m` : `${m}m`, `set:snooze:${m}`)
  );
  return Markup.inlineKeyboard([row, [Markup.button.callback('⬅️ Back to Settings', 'nav:settings')]]);
}

/**
 * Cancel button while waiting for typed input (edit title, time, custom timezone, etc.).
 */
export function cancelInputKeyboard() {
  return Markup.inlineKeyboard([[Markup.button.callback('❌ Cancel', 'action:cancel')]]);
}
