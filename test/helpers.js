import os from 'node:os';
import path from 'node:path';

// Each test file gets its own throwaway database and a fast simulator.
process.env.DB_PATH = path.join(os.tmpdir(), `twiggy-test-${process.pid}-${Date.now()}.db`);
process.env.SIM_STAGE_SECONDS = '1';
// Never reach real LLM providers from tests, whatever keys .env holds.
process.env.LLM_PROVIDER ??= 'gemini';
process.env.LLM_FALLBACK ??= 'none';

export async function startServer(extraEnv = {}) {
  Object.assign(process.env, extraEnv);
  const { createApp } = await import('../src/app.js');
  const server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { server, base };
}

export async function api(base, method, p, token, body) {
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

export async function evalToken(base, profile) {
  const r = await api(base, 'POST', '/api/eval/token', null, profile);
  return r.body.token;
}

export async function chat(base, token, conversationId, message) {
  const res = await fetch(`${base}/api/genie/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ conversation_id: conversationId, message }),
  });
  const text = await res.text();
  const out = { text: '', events: [], done: null };
  for (const block of text.split('\n\n')) {
    const ev = /event: (.+)/.exec(block)?.[1];
    const data = /data: (.+)/s.exec(block)?.[1];
    if (!ev || !data) continue;
    const d = JSON.parse(data);
    out.events.push(d);
    if (ev === 'text') out.text += d.delta;
    if (ev === 'meta') out.conversation_id = d.conversation_id;
    if (ev === 'done') out.done = d;
  }
  return out;
}
