import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Minimal .env loader (no dependency). Real env vars win over the file.
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const env = process.env;
const num = (v, d) => (v === undefined || v === '' ? d : Number(v));

export const config = {
  root,
  port: num(env.PORT, 3000),
  // Vercel's deploy folder is read-only; /tmp is the only writable place there.
  dbPath: env.DB_PATH || (env.VERCEL ? '/tmp/twiggy.db' : path.join(root, 'data', 'twiggy.db')),
  datasetDir: env.DATASET_DIR || path.join(root, 'twiggy_genie_v1'),
  publicUrl: env.PUBLIC_URL || '',

  // Commerce rules
  confirmationTtlSeconds: num(env.CONFIRMATION_TTL_SECONDS, 300),
  highValueThreshold: num(env.HIGH_VALUE_THRESHOLD, 2000),
  deliveryFee: num(env.DELIVERY_FEE, 30),
  // Travel model: haversine km * road factor / speed, plus pickup buffer
  roadFactor: 1.3,
  speedKmph: 25,
  pickupBufferMin: 5,
  // Order simulator: real seconds per lifecycle stage (scaled for demos)
  simStageSeconds: num(env.SIM_STAGE_SECONDS, 20),

  // Genie LLM: primary provider plus fallbacks (see providerConfigs below).
  llm: llmConfig(),
  // 'llm' | 'rules' | 'auto' (auto = LLM when the chosen provider has an API key, else offline rules engine)
  genieMode: env.GENIE_MODE || 'auto',
};

// LLM providers. All speak the OpenAI-compatible Chat Completions API.
//   LLM_PROVIDER  primary provider: gemini | groq | grok (default: first one with a key, in that order)
//   LLM_FALLBACK  comma-separated providers to switch to when the primary is rate-limited or down
//                 (default: every other provider that has a key; "none" disables fallback)
// A Groq key starts with "gsk_" and an xAI Grok key with "xai-"; GROK_API_KEY is accepted for
// either and routed by its prefix.
function providerConfigs() {
  const legacy = env.GROK_API_KEY || '';
  const groqKey = env.GROQ_API_KEY || (legacy.startsWith('gsk_') ? legacy : '');
  const xaiKey = env.XAI_API_KEY || (legacy && !legacy.startsWith('gsk_') ? legacy : '');
  const strip = (u) => u.replace(/\/$/, '');
  return {
    gemini: {
      provider: 'gemini',
      label: 'Gemini',
      baseUrl: strip(env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai'),
      apiKey: env.GEMINI_API_KEY || env.GOOGLE_API_KEY || '',
      // Free-tier model. gemini-2.5-* is closed to new API users.
      model: env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
      // USD per 1M tokens, for eval cost reporting (0 on the free tier; set to paid list price if billed)
      priceIn: num(env.GEMINI_PRICE_IN_PER_M, 0.1),
      priceOut: num(env.GEMINI_PRICE_OUT_PER_M, 0.4),
      reasoningEffort: env.GEMINI_REASONING_EFFORT || '',
    },
    groq: {
      provider: 'groq',
      label: 'Groq',
      baseUrl: strip(env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1'),
      apiKey: groqKey,
      model: env.GROQ_MODEL || (env.GROK_MODEL?.includes('/') ? env.GROK_MODEL : '') || 'openai/gpt-oss-120b',
      priceIn: num(env.GROQ_PRICE_IN_PER_M, 0.15),
      priceOut: num(env.GROQ_PRICE_OUT_PER_M, 0.6),
      reasoningEffort: env.GROQ_REASONING_EFFORT || 'low',
    },
    grok: {
      provider: 'grok',
      label: 'Grok',
      baseUrl: strip(env.XAI_BASE_URL || 'https://api.x.ai/v1'),
      apiKey: xaiKey,
      model: (env.GROK_MODEL?.startsWith('grok') ? env.GROK_MODEL : '') || 'grok-4-fast-non-reasoning',
      priceIn: num(env.GROK_PRICE_IN_PER_M, 0.2),
      priceOut: num(env.GROK_PRICE_OUT_PER_M, 0.5),
      reasoningEffort: '',
    },
  };
}

function llmConfig() {
  const all = providerConfigs();
  const names = Object.keys(all);
  const pick = (n) => (n === 'xai' ? 'grok' : n);
  let primary = pick((env.LLM_PROVIDER || '').toLowerCase());
  if (!all[primary]) primary = names.find((n) => all[n].apiKey) || 'gemini';
  const fb = (env.LLM_FALLBACK || '').toLowerCase().trim();
  const fallbacks = fb === 'none'
    ? []
    : (fb ? fb.split(',').map((x) => pick(x.trim())) : names).filter((n) => n !== primary && all[n]?.apiKey);
  const chain = [all[primary], ...[...new Set(fallbacks)].map((n) => all[n])];
  return {
    ...all[primary],
    chain,
    maxSteps: num(env.GENIE_MAX_STEPS, 10),
    temperature: num(env.LLM_TEMPERATURE, 0.2),
  };
}

export function genieEngine() {
  if (config.genieMode === 'llm' || config.genieMode === 'rules') return config.genieMode;
  return config.llm.chain.some((p) => p.apiKey) ? 'llm' : 'rules';
}

// Approximate city centres used as the default delivery location for a city.
export const CITY_CENTERS = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};
export const CITIES = Object.keys(CITY_CENTERS);
export const DIETS = ['veg', 'jain', 'eggetarian', 'nonveg'];
export const ALLERGENS = ['dairy', 'gluten', 'soy', 'peanut', 'tree_nut', 'egg', 'shellfish'];
