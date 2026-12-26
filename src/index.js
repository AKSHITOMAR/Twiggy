import { config, genieEngine } from './config.js';
import { createApp } from './app.js';
import { startSimulator } from './commerce/service.js';
import { ensureDemoUsers } from './auth.js';

const app = createApp();

if (process.env.DEMO_USERS !== '0') ensureDemoUsers();

startSimulator();

app.listen(config.port, () => {
  console.log(`Twiggy running on http://localhost:${config.port}`);
  console.log(`  MCP endpoint:  http://localhost:${config.port}/mcp  (Bearer token)`);
  console.log(
    `  Genie engine:  ${genieEngine()}${
      genieEngine() === 'llm'
        ? ` (${config.llm.chain.map((p) => `${p.label} ${p.model}`).join(' -> fallback ')})`
        : ' (offline rules; set GEMINI_API_KEY or GROQ_API_KEY for an LLM)'
    }`
  );
});