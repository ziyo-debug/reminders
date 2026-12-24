import { DateTime } from 'luxon';
import mongoose from 'mongoose';

export const MAX_TITLE_LENGTH = 300;
export const TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Escape user-provided text so it is safe to embed inside Telegram HTML messages.
 */
export function escapeHtml(text = '') {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Validate an IANA timezone string (e.g. "UTC", "Asia/Tashkent", "America/New_York").
 */
export function isValidTimezone(tz) {
  if (!tz || typeof tz !== 'string') return false;
  const trimmed = tz.trim();
  if (!trimmed || trimmed.length > 64) return false;
  return DateTime.now().setZone(trimmed).isValid;
}

/**
 * Validate a 24-hour HH:mm time string.
 */
export function isValidTimeFormat(value) {
  return typeof value === 'string' && TIME_REGEX.test(value.trim());
}

/**
 * Parse a quiet hours range such as "22:00-07:00" or "22:00 07:00".
 */
export function parseQuietHoursRange(input) {
  if (!input || typeof input !== 'string') return null;
  const match = input.trim().match(/^([01]\d|2[0-3]):([0-5]\d)\s*(?:-|to|–|\s)\s*([01]\d|2[0-3]):([0-5]\d)$/i);
  if (!match) return null;
  return {
    start: `${match[1]}:${match[2]}`,
    end: `${match[3]}:${match[4]}`,
  };
}

/**
 * Clean and validate a reminder title.
 */
export function validateTitle(rawTitle) {
  if (!rawTitle || typeof rawTitle !== 'string') {
    return { valid: false, error: 'Please provide a reminder title.' };
  }

  // Collapse repeated whitespace and remove leading/trailing punctuation artifacts
  const cleaned = rawTitle.replace(/\s+/g, ' ').trim();

  if (!cleaned) {
    return { valid: false, error: 'Reminder title cannot be empty.' };
  }

  if (cleaned.length > MAX_TITLE_LENGTH) {
    return {
      valid: false,
      error: `Reminder title is too long (maximum ${MAX_TITLE_LENGTH} characters).`,
    };
  }

  return { valid: true, title: cleaned };
}

/**
 * Safely check if a string is a valid MongoDB ObjectId.
 */
export function isValidObjectId(id) {
  return typeof id === 'string' && mongoose.Types.ObjectId.isValid(id);
}

/**
 * Determine whether the current local time in a user's timezone falls within quiet hours.
 * Supports overnight ranges like 22:00 -> 07:00 as well as same-day ranges like 13:00 -> 15:00.
 */
export function isInQuietHours(quietHours, timezone, nowDate = new Date()) {
  if (!quietHours?.enabled) return false;
  if (!isValidTimeFormat(quietHours.start) || !isValidTimeFormat(quietHours.end)) return false;

  const localNow = DateTime.fromJSDate(nowDate, { zone: timezone });
  if (!localNow.isValid) return false;

  const currentMinutes = localNow.hour * 60 + localNow.minute;
  const [startH, startM] = quietHours.start.split(':').map(Number);
  const [endH, endM] = quietHours.end.split(':').map(Number);
  const startMinutes = startH * 60 + startM;
  const endMinutes = endH * 60 + endM;

  if (startMinutes === endMinutes) return false;

  // Overnight window (e.g., 22:00 -> 07:00)
  if (startMinutes > endMinutes) {
    return currentMinutes >= startMinutes || currentMinutes < endMinutes;
  }

  // Same-day window (e.g., 13:00 -> 15:00)
  return currentMinutes >= startMinutes && currentMinutes < endMinutes;
}
