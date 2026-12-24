import 'dotenv/config';
import http from 'node:http';
import { connectDB, disconnectDB } from './config/db.js';
import { createBot, registerBotMenuCommands } from './bot.js';
import { startScheduler, stopScheduler } from './services/scheduler.js';

/**
 * Lightweight built-in HTTP health-check server so 24/7 cloud hosts
 * (Render, Railway, Fly.io, Koyeb, etc.) can verify the bot is alive.
 */
function startHealthServer() {
  const port = Number(process.env.PORT);
  if (!port || Number.isNaN(port)) return null;

  const server = http.createServer((req, res) => {
    if (req.url === '/' || req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          service: 'telegram-reminder-bot',
          uptimeSeconds: Math.floor(process.uptime()),
          timestamp: new Date().toISOString(),
        })
      );
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  });

  server.listen(port, () => {
    console.log(`🌐 Health check server listening on port ${port}`);
  });

  return server;
}

async function startServer() {
  try {
    // 1. Connect to MongoDB
    await connectDB();

    // 2. Initialize Telegram bot
    const bot = createBot(process.env.BOT_TOKEN);
    await registerBotMenuCommands(bot);

    // 3. Start optional health-check server for cloud hosting platforms
    const healthServer = startHealthServer();

    // 4. Start persistent reminder scheduler (immediately sends any overdue reminders from downtime)
    startScheduler(bot);

    // 5. Fetch bot info and launch long polling
    // Note: in Telegraf v4, bot.launch() resolves only when the bot stops, so log inside the launch callback.
    const botInfo = await bot.telegram.getMe();
    console.log(`🤖 Telegram Reminder Bot is running as @${botInfo.username}`);

    bot
      .launch({
        dropPendingUpdates: false,
      })
      .catch((err) => {
        console.error('❌ Telegram polling stopped with error:', err.message);
        process.exit(1);
      });

    // Graceful shutdown handler
    let shuttingDown = false;
    const shutdown = async (signal) => {
      if (shuttingDown) return;
      shuttingDown = true;

      console.log(`\n🛑 Received ${signal}. Shutting down gracefully...`);
      stopScheduler();

      try {
        bot.stop(signal);
      } catch {
        // Bot may already be stopped
      }

      if (healthServer) {
        healthServer.close();
      }

      await disconnectDB();
      process.exit(0);
    };

    process.once('SIGINT', () => shutdown('SIGINT'));
    process.once('SIGTERM', () => shutdown('SIGTERM'));
  } catch (err) {
    console.error('❌ Failed to start Telegram Reminder Bot:', err.message);
    process.exit(1);
  }
}

startServer();
