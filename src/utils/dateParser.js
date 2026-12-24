import * as chrono from 'chrono-node';
import { DateTime } from 'luxon';

const WEEKDAY_MAP = {
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
  sunday: 7,
  sun: 7,
};

const WEEKDAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * Convert a parsed hour/minute + optional meridiem (am/pm) into 24-hour { hour, minute }.
 */
function parseClockTime(hourStr, minuteStr = '00', meridiem = null) {
  let hour = Number(hourStr);
  const minute = Number(minuteStr || 0);

  if (Number.isNaN(hour) || Number.isNaN(minute) || minute < 0 || minute > 59) {
    return null;
  }

  if (meridiem) {
    const mer = meridiem.toLowerCase();
    if (hour < 1 || hour > 12) return null;
    if (mer === 'pm' && hour < 12) hour += 12;
    if (mer === 'am' && hour === 12) hour = 0;
  } else if (hour < 0 || hour > 23) {
    return null;
  }

  return { hour, minute };
}

/**
 * Format hour & minute integers as "HH:mm".
 */
function toTimeOfDay(hour, minute) {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/**
 * Clean up leading/trailing filler words left after extracting the date/time expression.
 */
function cleanTitle(raw) {
  return raw
    .replace(/^[\s,.:;\-–]+|[\s,.:;\-–]+$/g, '')
    .replace(/^(?:to|that|about|for|at|on|in|me\s+to|me)\s+/i, '')
    .replace(/\s+(?:at|on|in|for|every|by)$/i, '')
    .replace(/^[\s,.:;\-–]+|[\s,.:;\-–]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strip natural-language lead-in phrases like "Remind me ..." or "Set a reminder ...".
 */
function stripLeadIn(text) {
  return text
    .trim()
    .replace(/^(?:please\s+)?remind\s+me\s+/i, '')
    .replace(/^(?:please\s+)?set\s+(?:a\s+)?reminder(?:\s+for|\s+to|\s*:)?\s+/i, '')
    .replace(/^(?:please\s+)?alert\s+me\s+/i, '')
    .replace(/^(?:please\s+)?notify\s+me\s+/i, '')
    .trim();
}

/**
 * Extract the exact title by removing the matched slice from the source text.
 */
function extractTitleAroundMatch(text, startIndex, length) {
  const before = text.slice(0, startIndex).trim();
  const after = text.slice(startIndex + length).trim();

  let combined = '';
  if (before && after) {
    // Prefer combining cleanly when title wraps the time (e.g., "study math tomorrow at 5pm")
    combined = `${before} ${after}`;
  } else {
    combined = after || before;
  }

  return cleanTitle(combined);
}

/**
 * Build a timezone-safe reference Date for chrono-node representing the user's local wall-clock time.
 */
function createChronoReference(zone) {
  const nowInZone = DateTime.now().setZone(zone);
  return new Date(
    nowInZone.year,
    nowInZone.month - 1,
    nowInZone.day,
    nowInZone.hour,
    nowInZone.minute,
    nowInZone.second,
    0
  );
}

/**
 * Parse recurring reminder patterns:
 * - "every day at 9 AM Take vitamins"
 * - "daily 08:30 Morning walk"
 * - "every Monday at 5 PM to study"
 * - "every week on Friday at 14:00 Team sync"
 * - "every month on the 15th at 10:00 Pay bills"
 * - "monthly on 1 at 09:00 Budget review"
 */
function parseRecurring(text, zone, nowInZone) {
  const timePattern = '(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?';

  // 1. Daily: "every day at 9 AM ..." | "daily at 08:30 ..." | "Take pills every day at 9pm"
  const dailyRegex = new RegExp(
    `\\b(?:every\\s+day|daily|each\\s+day)(?:\\s+${timePattern})?\\b`,
    'i'
  );
  const dailyMatch = text.match(dailyRegex);
  if (dailyMatch) {
    const time = dailyMatch[1]
      ? parseClockTime(dailyMatch[1], dailyMatch[2], dailyMatch[3])
      : { hour: 9, minute: 0 };

    if (!time) {
      return { error: 'I could not understand the time in your daily reminder. Try: `every day at 09:00 Stretch`' };
    }

    let candidate = nowInZone.set({ hour: time.hour, minute: time.minute, second: 0, millisecond: 0 });
    if (candidate <= nowInZone) {
      candidate = candidate.plus({ days: 1 });
    }

    const title = extractTitleAroundMatch(text, dailyMatch.index, dailyMatch[0].length);
    if (!title) {
      return { error: 'Please include what to remind you about. Example: `every day at 09:00 Drink water`' };
    }

    return {
      title,
      scheduledAt: candidate.toUTC().toJSDate(),
      timezone: zone,
      repeat: {
        type: 'daily',
        interval: 1,
        dayOfWeek: null,
        dayOfMonth: null,
        timeOfDay: toTimeOfDay(time.hour, time.minute),
      },
    };
  }

  // 2. Weekly: "every Monday at 5 PM to study" | "every week on Friday 14:00 ..." | "weekly on Mon at 8am ..."
  const weekdayKeys = Object.keys(WEEKDAY_MAP).join('|');
  const weeklyRegex = new RegExp(
    `\\b(?:every\\s+(?:week\\s+on\\s+)?|weekly\\s+(?:on\\s+)?|each\\s+)(${weekdayKeys})(?:\\s+${timePattern})?\\b`,
    'i'
  );
  const weeklyMatch = text.match(weeklyRegex);
  if (weeklyMatch) {
    const targetDay = WEEKDAY_MAP[weeklyMatch[1].toLowerCase()];
    const time = weeklyMatch[2]
      ? parseClockTime(weeklyMatch[2], weeklyMatch[3], weeklyMatch[4])
      : { hour: 9, minute: 0 };

    if (!time) {
      return { error: 'I could not understand the time in your weekly reminder. Try: `every Monday at 5 PM Study`' };
    }

    const daysAhead = (targetDay - nowInZone.weekday + 7) % 7;
    let candidate = nowInZone
      .plus({ days: daysAhead })
      .set({ hour: time.hour, minute: time.minute, second: 0, millisecond: 0 });

    if (candidate <= nowInZone) {
      candidate = candidate.plus({ weeks: 1 });
    }

    const title = extractTitleAroundMatch(text, weeklyMatch.index, weeklyMatch[0].length);
    if (!title) {
      return {
        error: `Please include what to remind you about. Example: \`every ${WEEKDAY_NAMES[targetDay]} at 17:00 Study\``,
      };
    }

    return {
      title,
      scheduledAt: candidate.toUTC().toJSDate(),
      timezone: zone,
      repeat: {
        type: 'weekly',
        interval: 1,
        dayOfWeek: targetDay,
        dayOfMonth: null,
        timeOfDay: toTimeOfDay(time.hour, time.minute),
      },
    };
  }

  // Generic "every week at 10:00 ..."
  const genericWeeklyRegex = new RegExp(`\\b(?:every\\s+week|weekly)(?:\\s+${timePattern})?\\b`, 'i');
  const genericWeeklyMatch = text.match(genericWeeklyRegex);
  if (genericWeeklyMatch) {
    const time = genericWeeklyMatch[1]
      ? parseClockTime(genericWeeklyMatch[1], genericWeeklyMatch[2], genericWeeklyMatch[3])
      : { hour: 9, minute: 0 };

    if (!time) {
      return { error: 'I could not understand the time. Try: `every week at 09:00 Weekly review`' };
    }

    let candidate = nowInZone.set({ hour: time.hour, minute: time.minute, second: 0, millisecond: 0 });
    if (candidate <= nowInZone) {
      candidate = candidate.plus({ weeks: 1 });
    }

    const title = extractTitleAroundMatch(text, genericWeeklyMatch.index, genericWeeklyMatch[0].length);
    if (!title) {
      return { error: 'Please include what to remind you about. Example: `every week at 09:00 Weekly review`' };
    }

    return {
      title,
      scheduledAt: candidate.toUTC().toJSDate(),
      timezone: zone,
      repeat: {
        type: 'weekly',
        interval: 1,
        dayOfWeek: candidate.weekday,
        dayOfMonth: null,
        timeOfDay: toTimeOfDay(time.hour, time.minute),
      },
    };
  }

  // 3. Monthly: "every month on the 15th at 10:00 Pay rent" | "monthly on 1 at 9am ..."
  const monthlyRegex = new RegExp(
    `\\b(?:every\\s+month|monthly)(?:\\s+(?:on\\s+(?:the\\s+)?)?(\\d{1,2})(?:st|nd|rd|th)?)?(?:\\s+${timePattern})?\\b`,
    'i'
  );
  const monthlyMatch = text.match(monthlyRegex);
  if (monthlyMatch) {
    const dayOfMonth = monthlyMatch[1] ? Number(monthlyMatch[1]) : nowInZone.day;
    if (dayOfMonth < 1 || dayOfMonth > 31) {
      return { error: 'Day of the month must be between 1 and 31.' };
    }

    const time = monthlyMatch[2]
      ? parseClockTime(monthlyMatch[2], monthlyMatch[3], monthlyMatch[4])
      : { hour: 9, minute: 0 };

    if (!time) {
      return { error: 'I could not understand the time. Try: `every month on the 15th at 10:00 Pay bills`' };
    }

    const clampedDayThisMonth = Math.min(dayOfMonth, nowInZone.daysInMonth);
    let candidate = nowInZone.set({
      day: clampedDayThisMonth,
      hour: time.hour,
      minute: time.minute,
      second: 0,
      millisecond: 0,
    });

    if (candidate <= nowInZone) {
      const nextMonth = nowInZone.plus({ months: 1 }).startOf('month');
      const clampedNextDay = Math.min(dayOfMonth, nextMonth.daysInMonth);
      candidate = nextMonth.set({
        day: clampedNextDay,
        hour: time.hour,
        minute: time.minute,
        second: 0,
        millisecond: 0,
      });
    }

    const title = extractTitleAroundMatch(text, monthlyMatch.index, monthlyMatch[0].length);
    if (!title) {
      return { error: 'Please include what to remind you about. Example: `every month on the 1st at 09:00 Pay rent`' };
    }

    return {
      title,
      scheduledAt: candidate.toUTC().toJSDate(),
      timezone: zone,
      repeat: {
        type: 'monthly',
        interval: 1,
        dayOfWeek: null,
        dayOfMonth,
        timeOfDay: toTimeOfDay(time.hour, time.minute),
      },
    };
  }

  return null;
}

/**
 * Parse a user's reminder input string into { title, scheduledAt, timezone, repeat }
 * or { error } if the input cannot be understood.
 *
 * Examples:
 * - "18:30 Study mathematics"
 * - "2027-01-01 00:00 Happy New Year"
 * - "Remind me in 30 minutes to study."
 * - "Remind me tomorrow at 8 AM to do homework."
 * - "Remind me every Monday at 5 PM to study."
 */
export function parseReminderInput(rawInput, timezone = 'UTC') {
  if (!rawInput || typeof rawInput !== 'string') {
    return { error: 'Please provide a time and reminder message.' };
  }

  const zone = DateTime.now().setZone(timezone).isValid ? timezone : 'UTC';
  const nowInZone = DateTime.now().setZone(zone);
  const text = stripLeadIn(rawInput);

  if (!text) {
    return { error: 'Please provide a time and reminder message.' };
  }

  // Step 1: Check recurring patterns first ("every day", "every Monday", "every month")
  const recurring = parseRecurring(text, zone, nowInZone);
  if (recurring) return recurring;

  // Step 2: Strict explicit ISO date + time: "2027-01-01 00:00 Happy New Year" or "2027-01-01T00:00 ..."
  const isoMatch = text.match(/^(\d{4}-\d{2}-\d{2})[T\s]+(\d{1,2}):(\d{2})(?:\s+(.+))?$/);
  if (isoMatch) {
    const [, datePart, hourStr, minStr, restTitle] = isoMatch;
    const [year, month, day] = datePart.split('-').map(Number);
    const hour = Number(hourStr);
    const minute = Number(minStr);

    const dt = DateTime.fromObject(
      { year, month, day, hour, minute, second: 0, millisecond: 0 },
      { zone }
    );

    if (!dt.isValid) {
      return { error: `Invalid date or time: "${datePart} ${hourStr}:${minStr}".` };
    }

    if (dt <= nowInZone) {
      return {
        error: `That time (${dt.toFormat('yyyy-MM-dd HH:mm')}) is in the past in your timezone (${zone}). Please pick a future time.`,
      };
    }

    const title = cleanTitle(restTitle || '');
    if (!title) {
      return { error: 'Please include a reminder title. Example: `/remind 2027-01-01 00:00 Happy New Year`' };
    }

    return {
      title,
      scheduledAt: dt.toUTC().toJSDate(),
      timezone: zone,
      repeat: { type: 'none', interval: 1, dayOfWeek: null, dayOfMonth: null, timeOfDay: null },
    };
  }

  // Step 3: Strict leading time-only format: "18:30 Study mathematics" or "09:00 Go to school"
  const timeOnlyMatch = text.match(/^(\d{1,2}):(\d{2})(?:\s+(am|pm))?\s+(.+)$/i);
  if (timeOnlyMatch) {
    const [, hourStr, minStr, meridiem, restTitle] = timeOnlyMatch;
    const clock = parseClockTime(hourStr, minStr, meridiem || null);

    if (!clock) {
      return { error: `Invalid time "${hourStr}:${minStr}". Use 24-hour format like 18:30 or 09:00.` };
    }

    let dt = nowInZone.set({ hour: clock.hour, minute: clock.minute, second: 0, millisecond: 0 });
    let rolledToTomorrow = false;
    if (dt <= nowInZone) {
      dt = dt.plus({ days: 1 });
      rolledToTomorrow = true;
    }

    const title = cleanTitle(restTitle);
    if (!title) {
      return { error: 'Please include a reminder title. Example: `/remind 18:30 Study mathematics`' };
    }

    return {
      title,
      scheduledAt: dt.toUTC().toJSDate(),
      timezone: zone,
      rolledToTomorrow,
      repeat: { type: 'none', interval: 1, dayOfWeek: null, dayOfMonth: null, timeOfDay: null },
    };
  }

  // Step 4: Natural language parsing via chrono-node (handles "in 30 minutes", "tomorrow at 8 AM", "next Friday 2pm", etc.)
  const refDate = createChronoReference(zone);
  const results = chrono.parse(text, refDate, { forwardDate: true });

  if (results.length > 0) {
    const best = results[0];
    const start = best.start;

    const year = start.get('year');
    const month = start.get('month');
    const day = start.get('day');
    const hasExplicitHour = start.isCertain('hour');
    const hour = hasExplicitHour ? start.get('hour') : 9;
    const minute = hasExplicitHour ? start.get('minute') : 0;
    const second = start.isCertain('second') ? start.get('second') : 0;

    let dt = DateTime.fromObject(
      { year, month, day, hour, minute, second, millisecond: 0 },
      { zone }
    );

    if (!dt.isValid) {
      return { error: 'I could not turn that into a valid date and time. Please try again.' };
    }

    // If user gave a relative offset like "in 30 seconds" / "in 30 minutes", preserve exact second
    if (!start.isCertain('second') && dt <= nowInZone && !start.isCertain('day')) {
      dt = dt.plus({ days: 1 });
    }

    if (dt <= nowInZone) {
      return {
        error: `That time (${dt.toFormat('yyyy-MM-dd HH:mm')}) is in the past in your timezone (${zone}). Please pick a future time.`,
      };
    }

    const title = extractTitleAroundMatch(text, best.index, best.text.length);
    if (!title) {
      return {
        error: 'I found the time, but not the reminder title! Try: `/remind tomorrow at 8 AM to do homework`',
      };
    }

    return {
      title,
      scheduledAt: dt.toUTC().toJSDate(),
      timezone: zone,
      repeat: { type: 'none', interval: 1, dayOfWeek: null, dayOfMonth: null, timeOfDay: null },
    };
  }

  return {
    error:
      'I could not understand that date or time. Try one of these:\n' +
      '• <code>/remind 18:30 Study mathematics</code>\n' +
      '• <code>/remind 2027-01-01 00:00 Happy New Year</code>\n' +
      '• <code>Remind me in 30 minutes to study</code>\n' +
      '• <code>Remind me every Monday at 5 PM to study</code>',
  };
}

/**
 * Parse only a date/time expression (used when editing an existing reminder's schedule).
 */
export function parseTimeOnlyInput(rawInput, timezone = 'UTC') {
  if (!rawInput || typeof rawInput !== 'string') {
    return { error: 'Please provide a valid new date or time.' };
  }

  // Append a dummy title so we can reuse parseReminderInput cleanly
  const parsed = parseReminderInput(`${rawInput.trim()} placeholder_task`, timezone);
  if (parsed.error) return parsed;

  return {
    scheduledAt: parsed.scheduledAt,
    timezone: parsed.timezone,
    repeat: parsed.repeat,
  };
}

/**
 * Calculate the next future UTC Date for a recurring reminder, strictly after `fromDate`.
 * Uses the reminder's IANA timezone and saved `timeOfDay` so DST shifts never alter the wall-clock time.
 */
export function calculateNextOccurrence(reminder, fromDate = new Date()) {
  const repeat = reminder?.repeat;
  if (!repeat || repeat.type === 'none') return null;

  const zone = DateTime.now().setZone(reminder.timezone).isValid ? reminder.timezone : 'UTC';
  const interval = Math.max(1, Number(repeat.interval) || 1);
  const baseScheduled = DateTime.fromJSDate(new Date(reminder.scheduledAt), { zone });
  const nowInZone = DateTime.fromJSDate(fromDate, { zone });

  let hour = baseScheduled.hour;
  let minute = baseScheduled.minute;

  if (repeat.timeOfDay && /^\d{2}:\d{2}$/.test(repeat.timeOfDay)) {
    const [h, m] = repeat.timeOfDay.split(':').map(Number);
    hour = h;
    minute = m;
  }

  let next = baseScheduled.set({ hour, minute, second: 0, millisecond: 0 });
  let safetyCounter = 0;

  while (next <= nowInZone && safetyCounter < 1000) {
    safetyCounter += 1;

    if (repeat.type === 'daily') {
      next = next.plus({ days: interval }).set({ hour, minute, second: 0, millisecond: 0 });
    } else if (repeat.type === 'weekly') {
      next = next.plus({ weeks: interval }).set({ hour, minute, second: 0, millisecond: 0 });
    } else if (repeat.type === 'monthly') {
      const targetDay = repeat.dayOfMonth || baseScheduled.day;
      const nextMonth = next.plus({ months: interval }).startOf('month');
      const clampedDay = Math.min(targetDay, nextMonth.daysInMonth);
      next = nextMonth.set({ day: clampedDay, hour, minute, second: 0, millisecond: 0 });
    } else {
      return null;
    }
  }

  if (next <= nowInZone) {
    // Fallback safety if reminder was years old
    if (repeat.type === 'daily') {
      next = nowInZone.plus({ days: 1 }).set({ hour, minute, second: 0, millisecond: 0 });
    } else if (repeat.type === 'weekly') {
      next = nowInZone.plus({ weeks: 1 }).set({ hour, minute, second: 0, millisecond: 0 });
    } else if (repeat.type === 'monthly') {
      const nextMonth = nowInZone.plus({ months: 1 }).startOf('month');
      const targetDay = repeat.dayOfMonth || baseScheduled.day;
      next = nextMonth.set({
        day: Math.min(targetDay, nextMonth.daysInMonth),
        hour,
        minute,
        second: 0,
        millisecond: 0,
      });
    }
  }

  return next.toUTC().toJSDate();
}

/**
 * Return a human-friendly description of a repeat rule.
 */
export function formatRepeatRule(repeat) {
  if (!repeat || repeat.type === 'none') return 'One-time';
  if (repeat.type === 'daily') return repeat.interval > 1 ? `Every ${repeat.interval} days` : 'Daily';
  if (repeat.type === 'weekly') {
    const dayName = repeat.dayOfWeek ? WEEKDAY_NAMES[repeat.dayOfWeek] : '';
    if (repeat.interval > 1) return `Every ${repeat.interval} weeks${dayName ? ` on ${dayName}` : ''}`;
    return dayName ? `Weekly (${dayName})` : 'Weekly';
  }
  if (repeat.type === 'monthly') {
    const dayText = repeat.dayOfMonth ? ` (day ${repeat.dayOfMonth})` : '';
    return repeat.interval > 1 ? `Every ${repeat.interval} months${dayText}` : `Monthly${dayText}`;
  }
  return 'One-time';
}

/**
 * Detect whether a plain text message (without /remind) looks like a natural-language reminder request.
 */
export function looksLikeNaturalReminder(text = '') {
  const trimmed = text.trim();
  if (!trimmed || trimmed.startsWith('/')) return false;
  return /^(?:please\s+)?(?:remind\s+me|set\s+(?:a\s+)?reminder|alert\s+me|notify\s+me)\b/i.test(trimmed);
}
