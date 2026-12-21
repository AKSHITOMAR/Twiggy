// Genie talks to Twiggy through the same remote MCP server external assistants use,
// authenticated with the signed-in user's bearer token.

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

export async function connectMcp(mcpUrl, token) {
  const client = new Client({ name: 'twiggy-genie', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  const { tools } = await client.listTools();

  return {
    tools,
    /** @returns {Promise<{ok: boolean, data?: any, error?: any}>} */
    async call(name, args) {
      const res = await client.callTool({ name, arguments: args || {} });
      if (res.isError) {
        let error;
        try {
          error = JSON.parse(res.content?.[0]?.text || '{}').error;
        } catch {
          error = { code: 'tool_error', message: res.content?.[0]?.text };
        }
        return { ok: false, error: error || { code: 'tool_error', message: 'Tool failed' } };
      }
      return { ok: true, data: res.structuredContent ?? JSON.parse(res.content?.[0]?.text || 'null') };
    },
    close: () => client.close().catch(() => {}),
  };
}

/** Convert MCP JSON Schemas into the subset Gemini function declarations accept. */
export function toGeminiSchema(schema) {
  const KEEP = new Set(['type', 'description', 'properties', 'required', 'enum', 'items', 'minimum', 'maximum', 'nullable', 'format']);
  const walk = (s) => {
    if (Array.isArray(s)) return s.map(walk);
    if (!s || typeof s !== 'object') return s;
    const out = {};
    for (const [k, v] of Object.entries(s)) {
      if (!KEEP.has(k)) continue;
      if (k === 'properties') out.properties = Object.fromEntries(Object.entries(v).map(([pk, pv]) => [pk, walk(pv)]));
      else if (k === 'items') out.items = walk(v);
      else out[k] = v;
    }
    if (out.type === 'integer' && out.minimum === undefined) delete out.minimum;
    if (out.required && !out.required.length) delete out.required;
    return out;
  };
  const out = walk(schema || { type: 'object', properties: {} });
  if (!out.type) out.type = 'object';
  if (!out.properties) out.properties = {};
  return out;
}
