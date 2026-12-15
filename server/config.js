// Reads and checks environment variables, with safe defaults. No .env is needed.
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

const env = process.env;

function oneOf(name, allowed, fallback) {
  const v = (env[name] || fallback).trim().toLowerCase();
  if (!allowed.includes(v)) throw new Error(`${name} must be one of ${allowed.join(', ')} (got "${v}")`);
  return v;
}

export const config = {
  port: Number(env.PORT) || 3000,
  host: env.HOST || '127.0.0.1',
  dbFile: env.DB_FILE || 'data.sqlite',
  llmProvider: oneOf('LLM_PROVIDER', ['none', 'mock', 'anthropic'], 'none'),
  anthropicApiKey: env.ANTHROPIC_API_KEY || '',
  mockLlmMode: oneOf('MOCK_LLM_MODE', ['ok', 'slow', 'error', 'junk'], 'ok'),
  messagingProvider: oneOf('MESSAGING_PROVIDER', ['mock'], 'mock'),
  demoMode: (env.DEMO_MODE ?? '1') !== '0',
  llmTimeoutMs: 5000,
};

if (config.llmProvider === 'anthropic' && !config.anthropicApiKey) {
  throw new Error('LLM_PROVIDER=anthropic needs ANTHROPIC_API_KEY. Use LLM_PROVIDER=none to run without a model.');
}
