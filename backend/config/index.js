// D:\Modern Analyst Society\Trade Bot MAS\backend\config\index.js
const path = require('path');
// Prefer backend/.env, fall back to repo-root .env
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
  console.error('FATAL: JWT_SECRET is missing or too short (min 16 chars). Set it in .env');
  process.exit(1);
}

const isProd = process.env.NODE_ENV === 'production';
const PORT = process.env.PORT || 3000;

const COOKIE_OPTS = {
  httpOnly: true,
  sameSite: 'strict',
  secure: isProd,
  maxAge: 8 * 60 * 60 * 1000
};

module.exports = {
  isProd,
  PORT,
  COOKIE_OPTS,
  JWT_SECRET: process.env.JWT_SECRET,
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '8h',
  DB: {
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME
  },
  APP_BASE_URL: process.env.APP_BASE_URL || '',
  RESET_TOKEN_TTL_MINUTES: parseInt(process.env.RESET_TOKEN_TTL_MINUTES, 10) || 30,
  SMTP: {
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT, 10) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    from: process.env.SMTP_FROM || process.env.SMTP_USER
  },
  // URUSAN DISCORD
  DISCORD: {
    clientId: process.env.DISCORD_CLIENT_ID || '',
    publicKey: process.env.DISCORD_PUBLIC_KEY || '',
    clientSecret: process.env.DISCORD_CLIENT_SECRET || '',
    botToken: process.env.DISCORD_BOT_TOKEN || '',
    guildId: process.env.DISCORD_GUILD_ID || '',
    vipRoleId: process.env.DISCORD_VIP_ROLE_ID || '',
    redirectUri:
      process.env.DISCORD_REDIRECT_URI ||
      (process.env.APP_BASE_URL
        ? `${process.env.APP_BASE_URL.replace(/\/+$/, '')}/api/vip/discord/callback`
        : '')
  },
  VALETAX: {
    apiBaseUrl: (process.env.VALETAX_API_BASE_URL || 'https://ma.valetax-indonesia.com').replace(/\/+$/, ''),
    apiToken: process.env.VALETAX_API_TOKEN || ''
  },
  DISCORD: {
    clientId: process.env.DISCORD_CLIENT_ID || '',
    publicKey: process.env.DISCORD_PUBLIC_KEY || '',
    clientSecret: process.env.DISCORD_CLIENT_SECRET || '',
    botToken: process.env.DISCORD_BOT_TOKEN || '',
    guildId: process.env.DISCORD_GUILD_ID || '',
    vipRoleId: process.env.DISCORD_VIP_ROLE_ID || '',
    redirectUri:
      process.env.DISCORD_REDIRECT_URI ||
      (process.env.APP_BASE_URL
        ? `${process.env.APP_BASE_URL.replace(/\/+$/, '')}/api/vip/discord/callback`
        : '')
  },
  VALETAX: {
    apiBaseUrl: (process.env.VALETAX_API_BASE_URL || 'https://ma.valetax-indonesia.com').replace(/\/+$/, ''),
    apiToken: process.env.VALETAX_API_TOKEN || ''
  }
};
