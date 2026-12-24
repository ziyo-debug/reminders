# 🔔 Telegram Reminder Bot

A full-featured, multi-user **Telegram Reminder Bot** built with **Node.js (ES Modules)**, **Telegraf.js**, **MongoDB (Mongoose)**, **Luxon**, **chrono-node**, and **node-cron**.

## ✨ Features

- **Flexible reminder creation** — supports explicit times (`18:30 Study mathematics`), full dates (`2027-01-01 00:00 Happy New Year`), and natural language (`"Remind me in 30 minutes to study."`, `"Remind me tomorrow at 8 AM to do homework."`, `"Remind me every Monday at 5 PM to study."`).
- **One-time & recurring reminders** — daily, weekly, and monthly schedules with DST-safe timezone handling and month-end clamping.
- **Persistent scheduling** — stored in MongoDB so reminders survive server restarts. Overdue reminders from downtime are sent automatically on startup.
- **Zero duplicate notifications** — uses atomic MongoDB claim locks and `notified` tracking.
- **Interactive inline keyboards** — tap **Done**, **Delete**, **Snooze**, or **Edit** (title, time, or repeat rule) right inside Telegram.
- **Unlimited users with full isolation** — every query and button callback is scoped by `userTelegramId`.
- **Customizable notification settings** — pause/resume notifications, silent mode, default snooze duration, quiet hours, timezone, and optional daily morning summary.

## 📂 Project Structure

```text
src/
  config/
    db.js                 # MongoDB / Mongoose connection
  models/
    User.js               # User profile, timezone & notification settings
    Reminder.js           # Reminder schema with indexes & repeat rules
  commands/
    start.js              # /start and /help
    remind.js             # /remind and natural-language creation helper
    reminders.js          # /reminders and /done
    delete.js             # /delete and /clear
    settings.js           # /timezone and /settings
  services/
    reminderService.js    # Strictly user-scoped MongoDB CRUD logic
    scheduler.js          # Persistent node-cron scheduler with atomic locking
  utils/
    dateParser.js         # Timezone-aware date & recurring parser
    formatters.js         # HTML-safe message formatting & emoji picker
    keyboards.js          # Telegram inline keyboard builders
    validators.js         # Input validation & quiet-hours helpers
  bot.js                  # Telegraf bot setup, middleware, callbacks & text handler
  server.js               # Entry point, optional health server & graceful shutdown
tests/
  dateParser.test.js      # Automated tests for date parsing & validators
.env.example
.env
package.json
```

## 🤖 Step 1: Get a Telegram Bot Token from BotFather

1. Open Telegram and search for **`@BotFather`** (verified blue checkmark).
2. Send `/newbot`.
3. Choose a **display name** for your bot (e.g., `My Reminder Bot`).
4. Choose a **username** ending in `bot` (e.g., `my_personal_reminder_bot`).
5. Copy the **HTTP API token** that BotFather gives you (it looks like `123456789:ABCdefGHIjklMNOpqrsTUVwxyz`).
6. Keep this token secret — never commit `.env` to GitHub!

## 🍃 Step 2: Set Up MongoDB

### Option A: MongoDB Atlas (Free Cloud — recommended for 24/7 hosting)
1. Go to [mongodb.com/atlas](https://www.mongodb.com/atlas) and create a free account.
2. Create a free **M0** cluster.
3. Under **Database Access**, create a database user with a username and password.
4. Under **Network Access**, add your IP address (or `0.0.0.0/0` for cloud hosts like Render/Railway).
5. Click **Connect → Drivers → Node.js** and copy your connection string:
   ```text
   mongodb+srv://<username>:<password>@cluster0.xxxxx.mongodb.net/telegram-reminder-bot?retryWrites=true&w=majority
   ```

### Option B: Local MongoDB
Install MongoDB Community Server locally and use:
```text
mongodb://127.0.0.1:27017/telegram-reminder-bot
```

## 🚀 Step 3: Run Locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Open `.env` (or copy `.env.example` to `.env`) and fill in your values:
   ```env
   BOT_TOKEN=your_real_bot_token_from_botfather
   MONGODB_URI=your_mongodb_connection_string
   DEFAULT_TIMEZONE=UTC
   SCHEDULER_CRON=*/30 * * * * *
   PORT=3000
   ```
3. Run the parser tests (optional):
   ```bash
   npm run test:parser
   ```
4. Start the bot:
   ```bash
   # Development (auto-restarts on file edits)
   npm run dev

   # Production
   npm start
   ```
5. Open your bot on Telegram and send `/start`!

## ☁️ Step 4: Deploy 24/7

To receive reminders even when your computer is turned off, deploy the bot to a cloud host paired with **MongoDB Atlas**.

### Option 1: Railway (easiest)
1. Push this project to a private GitHub repository (confirm `.env` is ignored by `.gitignore`).
2. Create a new project on [railway.app](https://railway.app) → **Deploy from GitHub repo**.
3. Go to **Variables** and add:
   - `BOT_TOKEN`
   - `MONGODB_URI`
   - `DEFAULT_TIMEZONE`
   - `SCHEDULER_CRON` (`*/30 * * * * *`)
   - `NODE_ENV` (`production`)
4. Railway runs `npm start` automatically and keeps your bot running 24/7.

### Option 2: Render
1. Push your code to GitHub.
2. On [render.com](https://render.com), click **New → Web Service** (or **Background Worker**).
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
3. Add the environment variables from `.env.example`.
4. The built-in health server responds `200 OK` on `/` and `/health`. *(Note: Render's free Web Service sleeps when idle; use a Background Worker or paid tier for guaranteed 24/7 scheduling.)*

### Option 3: Linux VPS (DigitalOcean, Hetzner, Oracle Free Tier) with PM2
```bash
git clone <your-repo-url>
cd reminder
npm install --production
cp .env.example .env
nano .env   # add BOT_TOKEN and MONGODB_URI

npm install -g pm2
pm2 start src/server.js --name telegram-reminder-bot
pm2 save
pm2 startup
```

## 📋 Available Commands

| Command | Description |
| --- | --- |
| `/start` | Welcome message and quick navigation menu |
| `/help` | Full command list and examples |
| `/remind` | Create a reminder |
| `/reminders` | View, edit, complete, snooze, or delete upcoming reminders |
| `/done` | Mark a reminder as completed |
| `/delete` | Delete a reminder |
| `/clear` | Delete all upcoming reminders after confirmation |
| `/timezone` | Set your IANA timezone (e.g., `/timezone Asia/Tashkent`) |
| `/settings` | Toggle notifications, sound, snooze duration, quiet hours & daily summary |
