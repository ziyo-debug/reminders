import mongoose from 'mongoose';

const repeatSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['none', 'daily', 'weekly', 'monthly'],
      default: 'none',
    },
    interval: {
      type: Number,
      default: 1,
      min: 1,
      max: 365,
    },
    // ISO weekday: 1 = Monday ... 7 = Sunday (used for weekly recurring reminders)
    dayOfWeek: {
      type: Number,
      min: 1,
      max: 7,
      default: null,
    },
    // Day of month: 1 ... 31 (used for monthly recurring reminders)
    dayOfMonth: {
      type: Number,
      min: 1,
      max: 31,
      default: null,
    },
    // Local wall-clock time in HH:mm format to preserve time accurately across DST changes
    timeOfDay: {
      type: String,
      default: null,
      match: /^([01]\d|2[0-3]):([0-5]\d)$/,
    },
  },
  { _id: false }
);

const reminderSchema = new mongoose.Schema(
  {
    userTelegramId: {
      type: Number,
      required: true,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 300,
    },
    // Authoritative UTC date/time for the next notification
    scheduledAt: {
      type: Date,
      required: true,
    },
    timezone: {
      type: String,
      required: true,
      default: 'UTC',
    },
    status: {
      type: String,
      enum: ['pending', 'completed', 'cancelled'],
      default: 'pending',
    },
    repeat: {
      type: repeatSchema,
      default: () => ({ type: 'none', interval: 1 }),
    },
    // Prevents sending duplicate notifications for a one-time reminder that has already fired
    notified: {
      type: Boolean,
      default: false,
    },
    notificationCount: {
      type: Number,
      default: 0,
    },
    lastNotifiedAt: {
      type: Date,
      default: null,
    },
    // Atomic claim lock used by the scheduler to avoid race conditions / duplicates
    lockedUntil: {
      type: Date,
      default: null,
    },
    snoozeCount: {
      type: Number,
      default: 0,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Fast scheduler query: find all pending, un-notified, unlocked due reminders
reminderSchema.index({ status: 1, notified: 1, scheduledAt: 1, lockedUntil: 1 });

// Fast per-user queries for /reminders, /delete, /done, and /clear
reminderSchema.index({ userTelegramId: 1, status: 1, scheduledAt: 1 });

// Fast per-user chronological lookup
reminderSchema.index({ userTelegramId: 1, createdAt: -1 });

const Reminder = mongoose.model('Reminder', reminderSchema);

export default Reminder;
