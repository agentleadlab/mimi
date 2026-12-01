// Turns a "NEW WIN 🔔" post from the Ring the Bell channel into a structured win.
//
//   NEW WIN 🔔
//   @AgentName
//   Carrier: Mutual of Omaha
//   Lead Type: Text Verified VET +
//   AP: $1,467.12
//   Agent MTD: $1,467.12

/** "$1,467.12" → 1467.12 (null when there's no number). */
export function parseMoney(text) {
  const m = String(text ?? "").replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  return m ? Math.round(Number(m[0]) * 100) / 100 : null;
}

/** Drop Discord markdown (bold, underline, italics, strikethrough, headings, quotes) from one line. */
const plain = (line) => line.replace(/[*_~`]+/g, "").replace(/^\s*(?:#{1,3}|>{1,3}|-#)\s+/, "").trim();

/** "Sawyer Wetzel/ American First" → "Sawyer Wetzel" (the part after / or | is the agency). */
export function cleanAgentName(name) {
  const first = String(name ?? "").replace(/^@/, "").split(/\s*[/|]\s*/)[0];
  return first.replace(/\s+/g, " ").trim();
}

/** All the text in a message: its content plus any embed (title, description, fields). */
export function messageText(message) {
  const parts = [message.content ?? ""];
  for (const e of message.embeds ?? []) {
    parts.push(e.title ?? "", e.description ?? "");
    for (const f of e.fields ?? []) parts.push(`${f.name}: ${f.value}`);
  }
  return parts.filter(Boolean).join("\n");
}

function field(lines, label) {
  const re = new RegExp(`^${label}\\s*[:\\-–]\\s*(.+)$`, "i");
  for (const line of lines) {
    const m = line.match(re);
    if (m) return m[1].trim();
  }
  return null;
}

/** The agent's display name: the @mention in the post, a typed "@Name" line, or whoever posted it. */
function agentName(message, text, lines) {
  const id = text.match(/<@!?(\d{15,25})>/)?.[1];
  if (id) {
    const member = message.mentions?.members?.get?.(id);
    const user = message.mentions?.users?.get?.(id);
    const name = member?.displayName ?? user?.globalName ?? user?.username;
    if (name) return name;
  }
  const typed = lines.find((l) => /^@\S/.test(l));
  if (typed) return typed.slice(1);
  return message.member?.displayName ?? message.author?.globalName ?? message.author?.username ?? null;
}

/**
 * A win from a Discord message (or anything shaped like one), or null if it isn't a win post.
 * Needs at least an AP amount, plus "NEW WIN" or a Carrier line.
 */
export function parseWin(message) {
  const text = messageText(message);
  const lines = text.split(/\r?\n/).map(plain).filter(Boolean);
  const isWin = /new\s+win/i.test(text);
  const carrier = field(lines, "carrier");
  const ap = parseMoney(field(lines, "(?:ap|annual(?:ized)?\\s+premium)"));
  if (ap === null || ap <= 0 || !(isWin || carrier)) return null;

  const mtd = field(lines, "(?:agent\\s+)?mtd");
  const created = message.createdAt instanceof Date ? message.createdAt : new Date(message.createdTimestamp ?? message.createdAt ?? Date.now());
  return {
    id: String(message.id),
    agent: cleanAgentName(agentName(message, text, lines)) || "An agent",
    carrier: carrier ?? null,
    leadType: field(lines, "lead\\s*type") ?? null,
    ap,
    agentMTD: mtd ? parseMoney(mtd) : null,
    timestamp: created.toISOString(),
  };
}
