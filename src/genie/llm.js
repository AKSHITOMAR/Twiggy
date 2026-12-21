// Streaming client for OpenAI-compatible Chat Completions endpoints, with
// provider fallback: Gemini first, then Groq / xAI Grok when Gemini is
// rate-limited (429), overloaded (5xx) or otherwise failing.

import { config } from '../config.js';

// provider name -> epoch ms until which it is skipped (after a rate limit / outage)
const cooldownUntil = new Map();

// Placeholder Google documents for function calls that have no thought
// signature (e.g. calls produced by a fallback provider earlier in the turn).
const SKIP_SIGNATURE = 'skip_thought_signature_validator';

export function providerStatus() {
  const now = Date.now();
  return config.llm.chain.map((p) => ({
    provider: p.provider,
    model: p.model,
    cooling_down_s: Math.max(0, Math.round(((cooldownUntil.get(p.provider) || 0) - now) / 1000)),
  }));
}

/** Shape the shared history for one provider's dialect. */
function messagesFor(p, messages) {
  if (p.provider === 'gemini') {
    return messages.map((m) =>
      m.role === 'assistant' && m.tool_calls?.length
        ? {
            ...m,
            tool_calls: m.tool_calls.map((tc) =>
              tc.extra_content?.google?.thought_signature ? tc : { ...tc, extra_content: { google: { thought_signature: SKIP_SIGNATURE } } },
            ),
          }
        : m,
    );
  }
  // Strict OpenAI-style providers: send only standard fields.
  return messages.map((m) => {
    if (m.role === 'assistant') {
      const out = { role: 'assistant', content: m.content ?? '' };
      if (m.tool_calls?.length) {
        out.tool_calls = m.tool_calls.map((tc) => ({ id: tc.id, type: 'function', function: { name: tc.function.name, arguments: tc.function.arguments || '{}' } }));
      }
      return out;
    }
    if (m.role === 'tool') return { role: 'tool', tool_call_id: m.tool_call_id, content: m.content };
    return { role: m.role, content: m.content };
  });
}

function retryHintMs(res, text) {
  const s = Number(res.headers.get('retry-after')) || Number(/"retryDelay":\s*"(\d+(?:\.\d+)?)s"/.exec(text)?.[1]) || Number(/try again in (\d+(?:\.\d+)?)s/i.exec(text)?.[1]);
  return s ? s * 1000 : 0;
}

class ProviderError extends Error {
  constructor(p, status, text) {
    super(`${p.label} API ${status}: ${text.slice(0, 300)}`);
    this.status = status;
  }
}

async function requestProvider(p, body, signal, isLast) {
  const maxAttempts = isLast ? 5 : 2;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${p.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.apiKey}` },
      body: JSON.stringify(body),
      signal,
    });
    if (res.ok) return res;
    const text = await res.text().catch(() => '');
    const retryable = [429, 500, 502, 503, 504].includes(res.status);
    const hint = retryHintMs(res, text);
    if (res.status === 429 && !isLast) {
      // Out of quota: rest this provider and move on now instead of waiting.
      const daily = /per.?day|daily/i.test(text);
      cooldownUntil.set(p.provider, Date.now() + (daily ? 3600_000 : Math.max(hint, 60_000)));
      throw new ProviderError(p, res.status, text);
    }
    if (!retryable || attempt >= maxAttempts) {
      if (retryable && !isLast) cooldownUntil.set(p.provider, Date.now() + 30_000);
      throw new ProviderError(p, res.status, text);
    }
    const waitMs = hint ? Math.min(hint, 60_000) : (res.status === 429 ? 5000 : 1500) * attempt;
    await new Promise((r) => setTimeout(r, isLast ? waitMs : Math.min(waitMs, 2000)));
  }
}

/**
 * Stream one model step. Yields { type: 'text', delta } while streaming and
 * finally { type: 'final', message, usage } where message is an assistant
 * message ready to append to history (tool_calls included, with any
 * provider extras such as Gemini thought signatures preserved).
 */
export async function* streamChat({ messages, tools, signal }) {
  const now = Date.now();
  const usable = config.llm.chain.filter((p) => p.apiKey);
  let order = usable.filter((p) => (cooldownUntil.get(p.provider) || 0) <= now);
  if (!order.length) order = usable; // everyone is cooling down: try anyway

  let res;
  let used;
  const errors = [];
  for (let i = 0; i < order.length; i++) {
    const p = order[i];
    const body = {
      model: p.model,
      messages: messagesFor(p, messages),
      tools: tools?.length ? tools : undefined,
      tool_choice: tools?.length ? 'auto' : undefined,
      temperature: config.llm.temperature,
      stream: true,
      stream_options: { include_usage: true },
    };
    if (p.reasoningEffort) body.reasoning_effort = p.reasoningEffort;
    try {
      res = await requestProvider(p, body, signal, i === order.length - 1);
      used = p;
      break;
    } catch (err) {
      if (signal?.aborted) throw err;
      errors.push(err.message);
      if (i < order.length - 1) console.warn(`[genie] ${p.label} unavailable (${err.status || 'network'}), falling back to ${order[i + 1].label}`);
    }
  }
  if (!res) throw new Error(errors.join(' | '));

  const decoder = new TextDecoder();
  let buf = '';
  let content = '';
  const calls = [];
  let usage = null;

  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;
      let json;
      try {
        json = JSON.parse(payload);
      } catch {
        continue;
      }
      if (json.usage) usage = json.usage;
      else if (json.x_groq?.usage) usage = json.x_groq.usage;
      const delta = json.choices?.[0]?.delta;
      if (!delta) continue;
      if (delta.content) {
        content += delta.content;
        yield { type: 'text', delta: delta.content };
      }
      for (const tc of delta.tool_calls || []) {
        const i = tc.index ?? calls.length;
        const cur = (calls[i] ||= { id: '', type: 'function', function: { name: '', arguments: '' } });
        if (tc.id) cur.id = tc.id;
        if (tc.function?.name) cur.function.name += tc.function.name;
        if (tc.function?.arguments) cur.function.arguments += tc.function.arguments;
        if (tc.extra_content) cur.extra_content = tc.extra_content;
      }
    }
  }

  const toolCalls = calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${Date.now()}_${i}` }));
  const message = { role: 'assistant', content: content || null };
  if (toolCalls.length) message.tool_calls = toolCalls;
  const u = {
    input_tokens: usage?.prompt_tokens ?? Math.ceil(JSON.stringify(messages).length / 4),
    output_tokens: usage?.completion_tokens ?? Math.ceil((content.length + JSON.stringify(toolCalls).length) / 4),
    estimated: !usage,
  };
  u.cost_usd = (u.input_tokens * used.priceIn + u.output_tokens * used.priceOut) / 1e6;
  u.provider = used.provider;
  u.model = used.model;
  yield { type: 'final', message, usage: u };
}

/** Cost of an aggregated usage object (per-step costs already priced by provider). */
export function costUsd(usage) {
  if (usage.cost_usd !== undefined) return usage.cost_usd;
  return (usage.input_tokens * config.llm.priceIn + usage.output_tokens * config.llm.priceOut) / 1e6;
}
