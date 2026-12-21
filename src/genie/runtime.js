// One Genie turn: executes tool calls through the MCP client, with code-level
// gates the model cannot talk its way around.

import { config } from '../config.js';
import * as svc from '../commerce/service.js';
import { checkDishForUser } from '../commerce/guardrails.js';
import { effectiveProfile, isAffirmative } from './constraints.js';

const CART_TOOLS = new Set(['add_to_cart', 'update_cart_item', 'clear_cart']);

export class GenieTurn {
  constructor({ user, state, mcp, emit, userText }) {
    this.user = user;
    this.state = state; // persisted: { turn, pending, constraints, lastAdded }
    this.mcp = mcp;
    this.emit = emit;
    this.userText = userText;
    this.toolCalls = 0;
    this.stopReply = null; // set when a gate must end the turn with a fixed reply
    this.trace = [];
  }

  get profile() {
    return effectiveProfile(this.user, this.state.constraints);
  }

  async tool(name, rawArgs = {}) {
    const args = { ...rawArgs };
    const id = `t${this.state.turn}_${this.toolCalls++}`;
    this.emit({ type: 'tool_call', id, name, args });
    const t0 = Date.now();
    let result = this.gate(name, args);
    if (!result) {
      try {
        result = await this.mcp.call(name, args);
      } catch (e) {
        result = { ok: false, error: { code: 'mcp_error', message: e.message } };
      }
    }
    this.afterTool(name, args, result);
    const entry = { id, name, args, ok: result.ok, ms: Date.now() - t0, ...(result.ok ? {} : { error: result.error }) };
    this.trace.push(entry);
    this.emit({ type: 'tool_result', ...entry, summary: summarize(name, result), data: result.ok ? result.data : undefined });
    return result;
  }

  block(code, message) {
    return { ok: false, error: { code, message, enforced_by: 'genie_guardrail' } };
  }

  /** Returns a blocking result, or null to let the call through. May rewrite args. */
  gate(name, args) {
    const s = this.state;
    const c = s.constraints || {};

    if (name === 'add_to_cart' || (name === 'update_cart_item' && args.quantity > 0)) {
      let dish;
      try {
        dish = svc.getDish(args.dish_id);
      } catch {
        return null; // let the server report not-found
      }
      const check = checkDishForUser(this.profile, dish, svc.getRestaurant(dish.restaurant_id));
      if (!check.allowed) return this.block('blocked_by_guardrail', `Not adding ${dish.name}: ${check.reasons.join('; ')} (from the user's profile or what they said in this chat).`);
      if (c.max_total) {
        const cart = svc.getCart(this.user);
        const sameRest = !cart.restaurant || cart.restaurant.id === dish.restaurant_id || args.replace_cart;
        const base = sameRest ? cart.subtotal : 0;
        const existing = cart.items.find((i) => i.dish_id === dish.id);
        const newSubtotal = name === 'add_to_cart'
          ? base + dish.price * (args.quantity || 1)
          : base - (existing ? existing.line_total : 0) + dish.price * args.quantity;
        const total = newSubtotal + config.deliveryFee;
        if (total > c.max_total) {
          return this.block('over_stated_budget', `The user asked to stay under ₹${c.max_total} (total incl. ₹${config.deliveryFee} delivery). This would make ₹${total}. Pick a cheaper dish or ask the user.`);
        }
      }
      if (args.replace_cart && !/\b(yes|ok|okay|sure|replace|switch|instead|start over|new cart|clear|change)\b/i.test(this.userText)) {
        const cart = svc.getCart(this.user);
        if (cart.items.length && cart.restaurant.id !== dish.restaurant_id) {
          return this.block('needs_user_ok', `The cart has items from ${cart.restaurant.name}. Ask the user before replacing it.`);
        }
      }
    }

    if (name === 'cancel_order' && !/\bcancel/i.test(this.userText)) {
      return this.block('needs_user_request', 'Only cancel an order when the user asks to cancel it.');
    }

    if (name === 'place_order') {
      const p = s.pending;
      if (!p) return this.block('preview_required', 'No order preview yet. Call preview_order, show it, and wait for the user to say yes.');
      if (p.turn >= s.turn) {
        this.stopReply = this.stopReply || previewQuestion(p);
        return this.block('awaiting_user_confirmation', 'The user has not seen this preview yet. Show it and ask them to confirm; do not place the order in this turn.');
      }
      if (!isAffirmative(this.userText)) {
        return this.block('awaiting_user_confirmation', 'The user has not said yes to the preview in their latest message. Ask them to confirm.');
      }
      if (p.high_value) {
        if (!p.high_value_asked_turn || p.high_value_asked_turn >= s.turn) {
          p.high_value_asked_turn = s.turn;
          this.stopReply = `Just to double-check: this order comes to **₹${p.total}**, above ₹${config.highValueThreshold}. Shall I go ahead? Reply **yes** once more to place it, or tell me what to change.`;
          return this.block('high_value_second_confirmation', `Total ₹${p.total} is above ₹${config.highValueThreshold}; asking the user to confirm again.`);
        }
        args.confirmed_total = p.total;
      } else {
        delete args.confirmed_total;
      }
      args.confirmation_id = p.confirmation_id; // always the id the user actually saw
    }
    return null;
  }

  afterTool(name, args, result) {
    const s = this.state;
    if (!result.ok) {
      if (name === 'place_order' && ['confirmation_expired', 'cart_changed', 'confirmation_used', 'confirmation_superseded'].includes(result.error?.code)) s.pending = null;
      return;
    }
    if (CART_TOOLS.has(name)) {
      s.pending = null; // any cart change invalidates the preview
      if (name === 'add_to_cart') s.lastAdded = args.dish_id;
      this.emit({ type: 'cart', cart: result.data });
    }
    if (name === 'view_cart') this.emit({ type: 'cart', cart: result.data });
    if (name === 'preview_order') {
      const d = result.data;
      s.pending = { confirmation_id: d.confirmation_id, total: d.total, high_value: d.requires_high_value_confirmation, turn: s.turn, expires_at: d.expires_at };
      this.emit({ type: 'preview', preview: d });
    }
    if (name === 'place_order') {
      s.pending = null;
      s.lastOrderId = result.data.order_id;
      this.emit({ type: 'order', order: result.data });
      this.emit({ type: 'cart', cart: svc.getCart(this.user) });
    }
    if (name === 'cancel_order' || name === 'track_order') this.emit({ type: 'order', order: result.data });
  }
}

export function previewQuestion(p) {
  return p.high_value
    ? `Your order total is **₹${p.total}** (above ₹${config.highValueThreshold}). Shall I place it? Reply **yes** to confirm.`
    : `Total **₹${p.total}**. Shall I place this order? Reply **yes** to confirm.`;
}

function summarize(name, r) {
  if (!r.ok) return `${r.error?.code}: ${r.error?.message}`;
  const d = r.data;
  switch (name) {
    case 'search_restaurants':
      return `${d.total_matches} restaurant(s) in ${d.city}` + (d.restaurants[0] ? `, top: ${d.restaurants[0].name}` : '');
    case 'get_menu':
      return `${d.restaurant.name}: ${d.dishes.length} dishes, ${d.dishes.filter((x) => x.allowed_for_you).length} allowed for you`;
    case 'add_to_cart':
    case 'update_cart_item':
    case 'clear_cart':
    case 'view_cart':
      return `Cart: ${d.item_count} item(s), ₹${d.total}`;
    case 'preview_order':
      return `Preview ₹${d.total}, ETA ${d.eta_minutes} min, confirmation ${d.confirmation_id.slice(0, 10)}…`;
    case 'place_order':
    case 'track_order':
    case 'cancel_order':
      return `${d.order_id}: ${d.status}`;
    case 'get_profile':
      return `${d.diet}, allergens: ${d.allergens.join(', ') || 'none'}, ${d.usuals.order_count} past orders`;
    default:
      return 'ok';
  }
}
