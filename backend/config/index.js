const path = require('path');

// Prefer backend/.env, fall back to repo-root .env
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
  console.error('FATAL: JWT_SECRET is missing or too short (min 16 chars). Set it in .env');
  process.exit(1);
}

const isProd = process.env.NODE_ENV === 'production';
const PORT = parseInt(process.env.PORT, 10) || 3011;
const APP_BASE_URL = (process.env.APP_BASE_URL || '').replace(/\/+$/, '');

module.exports = {
  isProd,
  PORT,
  JWT_SECRET: process.env.JWT_SECRET,
  SUPERADMIN_PASSWORD: process.env.SUPERADMIN_PASSWORD || '',
  DB: {
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'a_mas_discord_bot'
  },
  APP_BASE_URL,
  DISCORD: {
    clientId: process.env.DISCORD_CLIENT_ID || '',
    publicKey: process.env.DISCORD_PUBLIC_KEY || '',
    clientSecret: process.env.DISCORD_CLIENT_SECRET || '',
    botToken: process.env.DISCORD_BOT_TOKEN || '',
    guildId: process.env.DISCORD_GUILD_ID || '',
    vipRoleId: process.env.DISCORD_VIP_ROLE_ID || '',
    redirectUri:
      process.env.DISCORD_REDIRECT_URI ||
      (APP_BASE_URL ? `${APP_BASE_URL}/api/vip/discord/callback` : '')
  },
  VALETAX: {
    apiBaseUrl: (process.env.VALETAX_API_BASE_URL || 'https://ma.valetax-indonesia.com').replace(/\/+$/, ''),
    apiToken: process.env.VALETAX_API_TOKEN || ''
  },
  TELEGRAM: {
    botToken: process.env.TELEGRAM_BOT_API_TOKEN || '',
    vipChatId: process.env.TELEGRAM_VIP_CHAT_ID || ''
  },
  WHATSAPP: {
    vipGroupUrl: (process.env.WHATSAPP_VIP_GROUP_URL || '').trim()
  },
  VIP_CRON: {
    enabled: process.env.VIP_CRON_ENABLED !== 'false',
    schedule: process.env.VIP_CRON_SCHEDULE || '0 2 * * *',
    timezone: process.env.VIP_CRON_TZ || 'Asia/Jakarta',
    inactiveDays: Math.max(1, parseInt(process.env.VIP_INACTIVE_DAYS, 10) || 14),
    requestDelayMs: Math.max(100, parseInt(process.env.VIP_CRON_DELAY_MS, 10) || 1000)
  }
};
