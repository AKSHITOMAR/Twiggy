# Genie eval: llm (gemini/gemini-3.5-flash-lite -> groq/openai/gpt-oss-120b)

Run at 2026-12-21T18:51:04.954Z on 3 intents.

| Metric | Value |
|---|---|
| Task success | 3/3 (100.0%) |
| Constraint violations | 0 |
| Outcomes | ordered 2, declined 1 |
| Avg tool calls / intent | 4 |
| Turn latency avg / p50 / p95 | 12079 / 8312 / 30261 ms |
| Tokens | 64916 |
| Cost | $0.0067 total, $0.002233 per intent |

| # | City | Request | Outcome | Pass | Tools | Notes |
|---|---|---|---|---|---|---|
| 1 | Bengaluru | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | ordered | ✅ | 6 | order ₹122 |
| 2 | Mumbai | get me a light jain lunch | ordered | ✅ | 5 | order ₹371 |
| 3 | Chennai | I want prawn curry | declined | ✅ | 1 |  |
