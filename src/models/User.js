import mongoose from 'mongoose';
import { DateTime } from 'luxon';

const timeFormatRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

const userSchema = new mongoose.Schema(
  {
    telegramId: {
      type: Number,
      required: true,
      unique: true,
      index: true,
    },
    username: {
      type: String,
      default: '',
      trim: true,
    },
    firstName: {
      type: String,
      default: '',
      trim: true,
    },
    lastName: {
      type: String,
      default: '',
      trim: true,
    },
    timezone: {
      type: String,
      default: () => {
        const defaultTz = process.env.DEFAULT_TIMEZONE || 'UTC';
        return DateTime.now().setZone(defaultTz).isValid ? defaultTz : 'UTC';
      },
      validate: {
        validator: (value) => Boolean(value && DateTime.now().setZone(value).isValid),
        message: (props) => `"${props.value}" is not a valid IANA timezone.`,
      },
    },
    settings: {
      notificationsEnabled: {
        type: Boolean,
        default: true,
      },
      soundEnabled: {
        type: Boolean,
        default: true,
      },
      defaultSnoozeMinutes: {
        type: Number,
        default: 10,
        min: 1,
        max: 1440,
      },
      quietHours: {
        enabled: {
          type: Boolean,
          default: false,
        },
        start: {
          type: String,
          default: '22:00',
          match: timeFormatRegex,
        },
        end: {
          type: String,
          default: '07:00',
          match: timeFormatRegex,
        },
      },
      dailySummaryEnabled: {
        type: Boolean,
        default: false,
      },
      dailySummaryTime: {
        type: String,
        default: '08:00',
        match: timeFormatRegex,
      },
      lastDailySummaryDate: {
        type: String,
        default: null,
      },
    },
    // Tracks short-lived interactive flows (e.g., editing a reminder title or typing a custom timezone)
    pendingAction: {
      type: {
        type: String,
        enum: ['edit_title', 'edit_time', 'set_timezone', 'set_quiet_hours', 'set_daily_time'],
        default: null,
      },
      reminderId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Reminder',
        default: null,
      },
      expiresAt: {
        type: Date,
        default: null,
      },
    },
  },
  {
    timestamps: true,
  }
);

// Index for efficiently finding users who enabled daily summary notifications
userSchema.index({ 'settings.dailySummaryEnabled': 1, 'settings.notificationsEnabled': 1 });

const User = mongoose.model('User', userSchema);

export default User;
