// Reads and checks environment variables, with safe defaults. No .env is needed.
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (existsSync('.env')) process.loadEnvFile('.env');

const env = process.env;

function oneOf(name, allowed, fallback) {
  const v = (env[name] || fallback).trim().toLowerCase();
  if (!allowed.includes(v)) throw new Error(`${name} must be one of ${allowed.join(', ')} (got "${v}")`);
  return v;
}

const apiKey = (env.ANTHROPIC_API_KEY || '').trim();
const reviewerEmail = (env.REVIEWER_EMAIL || '').trim();
const smtpUrl = (env.SMTP_URL || '').trim();

// auto: AI is on when there is a key. A missing key never stops the app.
let llmProvider = oneOf('LLM_PROVIDER', ['auto', 'none', 'mock', 'anthropic'], 'auto');
if (llmProvider === 'auto') llmProvider = apiKey ? 'anthropic' : 'none';
if (llmProvider === 'anthropic' && !apiKey) {
  console.warn('LLM_PROVIDER=anthropic but ANTHROPIC_API_KEY is empty. Keyword rules will rank requests.');
  llmProvider = 'none';
}

if (reviewerEmail && !/^[^\s@]+@[^\s@]+$/.test(reviewerEmail)) throw new Error(`REVIEWER_EMAIL is not an email address (got "${reviewerEmail}")`);
if (smtpUrl && !/^smtps?:\/\//.test(smtpUrl)) throw new Error('SMTP_URL must start with smtp:// or smtps://');
if (smtpUrl && !reviewerEmail) console.warn('SMTP_URL is set but REVIEWER_EMAIL is empty. Emails stay simulated.');

export const config = {
  port: Number(env.PORT) || 3000,
  host: env.HOST || '127.0.0.1',
  // Vercel can only write to its temporary folder.
  dbFile: env.DB_FILE || (env.VERCEL ? join(tmpdir(), 'data.sqlite') : 'data.sqlite'),
  llmProvider,
  anthropicApiKey: apiKey,
  mockLlmMode: oneOf('MOCK_LLM_MODE', ['ok', 'slow', 'error', 'junk'], 'ok'),
  llmTimeoutMs: 5000,
  reviewerEmail,
  smtpUrl,
  mailFrom: (env.MAIL_FROM || '').trim(),
  demoMode: (env.DEMO_MODE ?? '1') !== '0',
  // ponytail: one password for every account, enough for a demo. Per-person passwords before real use.
  loginPassword: env.LOGIN_PASSWORD || 'demo',
};
