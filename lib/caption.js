// Optional caption writing. Bring your own model:
//   ANTHROPIC_API_KEY=sk-ant-…            uses the Claude API (model via CAPTION_MODEL, default claude-haiku-5-5)
//   OLLAMA_URL=http://localhost:11434     uses a local model via Ollama (model via CAPTION_MODEL, default llama3.2)
// Neither set → the Write button is hidden. Keys never leave the server.

export function captionConfigured() {
  return process.env.ANTHROPIC_API_KEY ? "claude" : process.env.OLLAMA_URL ? "ollama" : null;
}

const SYSTEM = `You write short-form video captions for a creator who posts the same vertical video to Instagram Reels, Facebook Reels, TikTok and YouTube Shorts.
Rules:
- First line: a hook under 90 characters, no hashtags. It doubles as the YouTube title.
- Then a blank line, then 1–3 short lines that add context or a call to action, in the creator's voice. Plain, specific, no corporate tone, no emojis unless the brief uses them.
- Last line: 3–6 relevant hashtags, lowercase, no spaces inside tags.
- Keep the whole thing under 500 characters. Never mention the platforms. Output only the caption.`;

export async function writeCaption({ brief, current = "", tone = "" }) {
  const provider = captionConfigured();
  if (!provider) throw new Error("No caption model configured. Add ANTHROPIC_API_KEY or OLLAMA_URL to .env.");
  const user = [
    `Video brief: ${brief.trim()}`,
    tone ? `Voice/tone notes: ${tone}` : "",
    current.trim() ? `The creator's current draft (improve it, keep what's good):\n${current.trim()}` : "",
  ].filter(Boolean).join("\n\n");

  if (provider === "claude") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: process.env.CAPTION_MODEL || "claude-haiku-5-5", max_tokens: 400, system: SYSTEM, messages: [{ role: "user", content: user }] }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`Claude API: ${data.error?.message || res.status}`);
    return (data.content || []).map((c) => c.text || "").join("").trim();
  }

  const base = process.env.OLLAMA_URL.replace(/\/$/, "");
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: process.env.CAPTION_MODEL || "llama3.2", stream: false, messages: [{ role: "system", content: SYSTEM }, { role: "user", content: user }] }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Ollama: ${data.error || res.status}`);
  return (data.message?.content || "").trim();
}
