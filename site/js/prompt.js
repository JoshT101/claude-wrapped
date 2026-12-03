// The prompt people paste into Claude Code or claude.ai. It defines every number exactly,
// so whatever short script Claude writes gives the same answer on any machine.
// Copy rules: Australian English, no em dashes, single JSON block back.

export const PROMPT = `Make my Claude wrapped for 2026. Reply with one JSON block and nothing else.

1. Use the best source you have.
- If you can read files and run commands here (Claude Code), count my real usage from Claude Code's own records and set "source" to "local-records". Find its config directory yourself. The CLAUDE_CONFIG_DIR environment variable can move it, and it differs on Windows, Mac and Linux. Use its stats file (stats-cache.json) if there is one, then add any days after its lastComputedDate by counting the session logs in its projects folder. If there is no stats file, count the session logs. Write one short script that only reads and counts, show it to me before you run it, and never change or delete anything. Don't read whole logs into this chat. For topics, read a sample of about 40 of my own messages.
- Otherwise use your memory of me, and search our past chats if you can. Set "source" to "chat-history" if you searched past chats, or "memory" if you didn't.
- If you can do neither, set "source" to "guess" and use null for every number.

2. Count exactly like this, for 2026 only. "from" is my first day of data in 2026 and "to" is today.
- messages and sessions: totals, counted the way the stats file counts them.
- activeDays: days with at least one message. longestStreakDays: the longest run of consecutive active days.
- hourCounts: my messages by local hour, 24 numbers starting at midnight. peakHour: the busiest hour.
- days: one digit per day from "from" to "to". 0 means no messages, otherwise round up 9 × that day's messages ÷ the busiest day's messages.
- The stats file's per-model totals (modelUsage) cover all time. For each model, work out its 2026 fraction: its daily tokens dated 2026 ÷ all its daily tokens (dailyModelTokens). Multiply its totals by that fraction, then add the extra days you counted from the logs.
- models: each model's share of 2026 output tokens, top three, with names like "Opus 5.5".
- tokens: 2026 input, output, cache-write and cache-read tokens added together. apiCostUSD: each model's costUSD times its 2026 fraction, added together. Use null if there is no stats file.
- longestSession: the session with the most active time. Add up the gaps between its messages but leave out any gap over 30 minutes, so a session reopened on a later day does not count the time away. Give those minutes and its number of messages.

3. Describe me.
- topTopics: my three biggest topics, each with a typical ask in my own words.
- personality: a playful title of 2 to 4 words for how I work with you, like "The Late-Night Builder", and why in one short line.
- signatureLine: something I say to you a lot, lightly paraphrased.

4. Keep it safe to share. Leave out health, relationships, money, other people's names, client, company and project names, file paths and anything confidential. Describe topics in general terms, like "web design".

5. Reply in exactly this shape. Use null for anything you don't know. Never invent numbers.
{
  "version": 1,
  "ai": "Claude",
  "surface": "claude-code | claude-ai",
  "source": "local-records | chat-history | memory | guess",
  "from": "YYYY-MM-DD", "to": "YYYY-MM-DD",
  "messages": 0, "sessions": 0, "activeDays": 0, "longestStreakDays": 0,
  "peakHour": 0,
  "hourCounts": [24 numbers],
  "days": "one digit per day from 'from' to 'to'",
  "models": [{"name": "Opus 5.5", "share": 0.62}],
  "tokens": 0,
  "apiCostUSD": 0,
  "longestSession": {"minutes": 0, "messages": 0},
  "topTopics": [{"topic": "", "typicalAsk": ""}],
  "personality": {"title": "", "why": ""},
  "signatureLine": ""
}
Limits: at most 3 topics (topic under 30 characters, typicalAsk under 60), at most 3 models, personality title 2 to 4 words, why under 90 characters, signatureLine under 60.`;
