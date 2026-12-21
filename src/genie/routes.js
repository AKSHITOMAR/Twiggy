import express from 'express';
import crypto from 'node:crypto';
import { requireUser } from '../auth.js';
import { getDb, now } from '../db.js';
import { config, genieEngine } from '../config.js';
import * as svc from '../commerce/service.js';
import { connectMcp } from './mcpClient.js';
import { GenieTurn } from './runtime.js';
import { runLlmTurn, compactHistory } from './agent.js';
import { runRulesTurn } from './rules.js';
import { costUsd } from './llm.js';
import { extractConstraints, mergeConstraints } from './constraints.js';

const busy = new Set();

function loadConversation(userId, id) {
  const db = getDb();
  if (id) {
    const row = db.prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?').get(id, userId);
    if (row) return { id: row.id, messages: JSON.parse(row.messages), state: JSON.parse(row.state) };
  }
  const convo = { id: `c_${crypto.randomBytes(8).toString('hex')}`, messages: [], state: { turn: 0, constraints: { allergens: [] }, display: [] } };
  db.prepare('INSERT INTO conversations (id,user_id,messages,state,created_at,updated_at) VALUES (?,?,?,?,?,?)')
    .run(convo.id, userId, '[]', JSON.stringify(convo.state), now(), now());
  return convo;
}

function saveConversation(convo) {
  getDb().prepare('UPDATE conversations SET messages = ?, state = ?, updated_at = ? WHERE id = ?')
    .run(JSON.stringify(compactHistory(convo.messages)), JSON.stringify(convo.state), now(), convo.id);
}

export function genieRouter() {
  const r = express.Router();

  r.get('/conversations/latest', requireUser, (req, res) => {
    const row = getDb().prepare('SELECT * FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1').get(req.user.id);
    if (!row) return res.json({ conversation: null });
    const state = JSON.parse(row.state);
    res.json({ conversation: { id: row.id, display: state.display || [] } });
  });

  r.post('/chat', requireUser, async (req, res) => {
    const text = String(req.body?.message || '').trim().slice(0, 2000);
    if (!text) return res.status(400).json({ error: 'empty_message', message: 'message is required' });
    const convo = loadConversation(req.user.id, req.body?.conversation_id);
    if (busy.has(convo.id)) return res.status(409).json({ error: 'busy', message: 'Genie is still answering the previous message' });
    busy.add(convo.id);

    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const emit = (ev) => res.write(`event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`);
    const engine = req.body?.engine === 'rules' ? 'rules' : genieEngine();
    const started = Date.now();
    emit({ type: 'meta', conversation_id: convo.id, engine, model: engine === 'llm' ? config.llm.model : 'rules' });

    let reply = '';
    const events = [];
    const emitAndRecord = (ev) => {
      if (ev.type === 'text') reply += ev.delta;
      else if (['tool_call', 'tool_result', 'preview', 'order'].includes(ev.type)) events.push(ev);
      emit(ev);
    };

    const state = convo.state;
    state.turn = (state.turn || 0) + 1;
    state.constraints = mergeConstraints(state.constraints, extractConstraints(text));
    let mcp;
    let usage = { input_tokens: 0, output_tokens: 0, llm_calls: 0 };
    let turn;
    try {
      mcp = await connectMcp(process.env.MCP_URL || `http://127.0.0.1:${req.socket.localPort}/mcp`, req.token);
      turn = new GenieTurn({ user: req.user, state, mcp, emit: emitAndRecord, userText: text });
      if (engine === 'llm') usage = await runLlmTurn(turn, convo, { usuals: svc.getUsuals(req.user) });
      else await runRulesTurn(turn, convo);
    } catch (e) {
      console.error('[genie]', e);
      const msg = engine === 'llm' ? `Sorry, I hit a problem talking to the model (${e.message.slice(0, 160)}). Please try again.` : 'Sorry, something went wrong. Please try again.';
      emitAndRecord({ type: 'text', delta: (reply ? '\n\n' : '') + msg });
      emit({ type: 'error', message: e.message });
    } finally {
      mcp?.close();
    }

    state.display = [...(state.display || []), { role: 'user', text }, { role: 'assistant', text: reply, events: events.map(slimEvent) }].slice(-60);
    saveConversation(convo);
    busy.delete(convo.id);

    emit({
      type: 'done',
      conversation_id: convo.id,
      engine,
      latency_ms: Date.now() - started,
      tool_calls: turn?.trace.length || 0,
      trace: turn?.trace || [],
      constraints: state.constraints,
      awaiting_confirmation: !!state.pending,
      usage,
      cost_usd: engine === 'llm' ? Number(costUsd(usage).toFixed(6)) : 0,
    });
    res.end();
  });

  return r;
}

function slimEvent(ev) {
  if (ev.type === 'tool_call') return { type: ev.type, name: ev.name, args: ev.args };
  if (ev.type === 'tool_result') return { type: ev.type, name: ev.name, ok: ev.ok, summary: ev.summary };
  if (ev.type === 'preview') return { type: ev.type, preview: ev.preview };
  if (ev.type === 'order') return { type: ev.type, order: { order_id: ev.order.order_id, status: ev.order.status, total: ev.order.total, restaurant: ev.order.restaurant } };
  return ev;
}
