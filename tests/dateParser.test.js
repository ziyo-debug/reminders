import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import {
  calculateNextOccurrence,
  looksLikeNaturalReminder,
  parseReminderInput,
  parseTimeOnlyInput,
} from '../src/utils/dateParser.js';
import {
  escapeHtml,
  isInQuietHours,
  isValidTimeFormat,
  isValidTimezone,
  parseQuietHoursRange,
  validateTitle,
} from '../src/utils/validators.js';

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`✅ ${name}`);
  } catch (err) {
    console.error(`❌ ${name}`);
    console.error(`   ${err.message}`);
    process.exitCode = 1;
  }
}

test('parses "18:30 Study mathematics"', () => {
  const res = parseReminderInput('18:30 Study mathematics', 'Asia/Tashkent');
  assert.equal(res.error, undefined);
  assert.equal(res.title, 'Study mathematics');
  assert.equal(res.repeat.type, 'none');
  const local = DateTime.fromJSDate(res.scheduledAt, { zone: 'Asia/Tashkent' });
  assert.equal(local.hour, 18);
  assert.equal(local.minute, 30);
  assert.ok(local > DateTime.now().setZone('Asia/Tashkent'));
});

test('parses "09:00 Go to school" and rolls to tomorrow if past', () => {
  const res = parseReminderInput('09:00 Go to school', 'UTC');
  assert.equal(res.error, undefined);
  assert.equal(res.title, 'Go to school');
  const local = DateTime.fromJSDate(res.scheduledAt, { zone: 'UTC' });
  assert.equal(local.hour, 9);
  assert.equal(local.minute, 0);
  assert.ok(local > DateTime.now().setZone('UTC'));
});

test('parses explicit ISO date "2027-01-01 00:00 Happy New Year"', () => {
  const res = parseReminderInput('2027-01-01 00:00 Happy New Year', 'Asia/Tashkent');
  assert.equal(res.error, undefined);
  assert.equal(res.title, 'Happy New Year');
  const local = DateTime.fromJSDate(res.scheduledAt, { zone: 'Asia/Tashkent' });
  assert.equal(local.toFormat('yyyy-LL-dd HH:mm'), '2027-01-01 00:00');
});

test('parses natural language "Remind me in 30 minutes to study."', () => {
  const before = DateTime.now().setZone('UTC');
  const res = parseReminderInput('Remind me in 30 minutes to study.', 'UTC');
  assert.equal(res.error, undefined);
  assert.match(res.title, /^study$/i);
  const diffMin = DateTime.fromJSDate(res.scheduledAt).diff(before, 'minutes').minutes;
  assert.ok(diffMin >= 29 && diffMin <= 31, `Expected ~30 min, got ${diffMin}`);
});

test('parses natural language "Remind me tomorrow at 8 AM to do homework."', () => {
  const tz = 'America/New_York';
  const res = parseReminderInput('Remind me tomorrow at 8 AM to do homework.', tz);
  assert.equal(res.error, undefined);
  assert.match(res.title, /do homework/i);
  const local = DateTime.fromJSDate(res.scheduledAt, { zone: tz });
  const expectedTomorrow = DateTime.now().setZone(tz).plus({ days: 1 });
  assert.equal(local.toFormat('yyyy-LL-dd'), expectedTomorrow.toFormat('yyyy-LL-dd'));
  assert.equal(local.hour, 8);
  assert.equal(local.minute, 0);
});

test('parses recurring weekly "Remind me every Monday at 5 PM to study."', () => {
  const tz = 'Europe/London';
  const res = parseReminderInput('Remind me every Monday at 5 PM to study.', tz);
  assert.equal(res.error, undefined);
  assert.match(res.title, /study/i);
  assert.equal(res.repeat.type, 'weekly');
  assert.equal(res.repeat.dayOfWeek, 1);
  assert.equal(res.repeat.timeOfDay, '17:00');
  const local = DateTime.fromJSDate(res.scheduledAt, { zone: tz });
  assert.equal(local.weekday, 1);
  assert.equal(local.hour, 17);
  assert.equal(local.minute, 0);
});

test('parses recurring daily "every day at 09:00 Drink water"', () => {
  const res = parseReminderInput('every day at 09:00 Drink water', 'UTC');
  assert.equal(res.error, undefined);
  assert.equal(res.title, 'Drink water');
  assert.equal(res.repeat.type, 'daily');
  assert.equal(res.repeat.timeOfDay, '09:00');
});

test('parses recurring monthly "every month on the 15th at 10:00 Pay internet bill"', () => {
  const res = parseReminderInput('every month on the 15th at 10:00 Pay internet bill', 'UTC');
  assert.equal(res.error, undefined);
  assert.equal(res.title, 'Pay internet bill');
  assert.equal(res.repeat.type, 'monthly');
  assert.equal(res.repeat.dayOfMonth, 15);
  assert.equal(res.repeat.timeOfDay, '10:00');
});

test('parses time-only edit input "19:45"', () => {
  const res = parseTimeOnlyInput('19:45', 'UTC');
  assert.equal(res.error, undefined);
  const local = DateTime.fromJSDate(res.scheduledAt, { zone: 'UTC' });
  assert.equal(local.hour, 19);
  assert.equal(local.minute, 45);
});

test('rejects past ISO dates', () => {
  const res = parseReminderInput('2020-01-01 10:00 Old reminder', 'UTC');
  assert.ok(res.error);
});

test('calculateNextOccurrence clamps monthly Jan 31 -> Feb 28 cleanly', () => {
  const jan31 = DateTime.fromObject({ year: 2027, month: 1, day: 31, hour: 10, minute: 0 }, { zone: 'UTC' });
  const next = calculateNextOccurrence(
    {
      scheduledAt: jan31.toJSDate(),
      timezone: 'UTC',
      repeat: { type: 'monthly', interval: 1, dayOfMonth: 31, timeOfDay: '10:00' },
    },
    jan31.plus({ minutes: 1 }).toJSDate()
  );
  const nextDt = DateTime.fromJSDate(next, { zone: 'UTC' });
  assert.equal(nextDt.toFormat('yyyy-LL-dd HH:mm'), '2027-02-28 10:00');
});

test('calculateNextOccurrence skips missed occurrences after long downtime', () => {
  const oldRun = DateTime.fromObject({ year: 2026, month: 1, day: 1, hour: 9, minute: 0 }, { zone: 'UTC' });
  const now = DateTime.fromObject({ year: 2026, month: 1, day: 10, hour: 12, minute: 0 }, { zone: 'UTC' });
  const next = calculateNextOccurrence(
    {
      scheduledAt: oldRun.toJSDate(),
      timezone: 'UTC',
      repeat: { type: 'daily', interval: 1, timeOfDay: '09:00' },
    },
    now.toJSDate()
  );
  const nextDt = DateTime.fromJSDate(next, { zone: 'UTC' });
  assert.equal(nextDt.toFormat('yyyy-LL-dd HH:mm'), '2026-01-11 09:00');
});

test('looksLikeNaturalReminder detects natural phrasing accurately', () => {
  assert.equal(looksLikeNaturalReminder('Remind me in 30 minutes to study.'), true);
  assert.equal(looksLikeNaturalReminder('Please set a reminder for 5pm'), true);
  assert.equal(looksLikeNaturalReminder('/remind 18:30 math'), false);
  assert.equal(looksLikeNaturalReminder('hello there'), false);
});

test('validators handle HTML escaping, timezones, titles, and quiet hours', () => {
  assert.equal(escapeHtml('<script>"a&b"'), '&lt;script&gt;&quot;a&amp;b&quot;');
  assert.equal(isValidTimezone('Asia/Tashkent'), true);
  assert.equal(isValidTimezone('Mars/Phobos'), false);
  assert.equal(isValidTimeFormat('08:30'), true);
  assert.equal(isValidTimeFormat('25:99'), false);
  assert.deepEqual(parseQuietHoursRange('22:00-07:00'), { start: '22:00', end: '07:00' });
  assert.equal(validateTitle('   ').valid, false);
  assert.equal(validateTitle('Study math').valid, true);

  const lateNight = DateTime.fromObject({ year: 2026, month: 12, day: 24, hour: 23, minute: 15 }, { zone: 'UTC' }).toJSDate();
  const midday = DateTime.fromObject({ year: 2026, month: 12, day: 24, hour: 12, minute: 0 }, { zone: 'UTC' }).toJSDate();
  assert.equal(isInQuietHours({ enabled: true, start: '22:00', end: '07:00' }, 'UTC', lateNight), true);
  assert.equal(isInQuietHours({ enabled: true, start: '22:00', end: '07:00' }, 'UTC', midday), false);
});

console.log(`\n🎉 Passed ${passed} test(s).`);
