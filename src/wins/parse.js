import { cleanAgentName, cleanCarrier, cleanLeadType } from "./clean.js";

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

export { cleanAgentName } from "./clean.js";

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

/** Their Discord profile picture (server picture first), or null when they still have the default one. */
function avatarOf(member, user) {
  const opts = { extension: "webp", size: 128 };
  try {
    if (member?.avatar && member.avatarURL) return member.avatarURL(opts);
    if (user?.avatar && user.avatarURL) return user.avatarURL(opts);
  } catch {}
  return null;
}

/** The agent: the @mention in the post, a typed "@Name" line, or whoever posted it. */
function agentOf(message, text, lines) {
  const id = text.match(/<@!?(\d{15,25})>/)?.[1];
  if (id) {
    const member = message.mentions?.members?.get?.(id);
    const user = member?.user ?? message.mentions?.users?.get?.(id);
    const name = member?.displayName ?? user?.globalName ?? user?.username;
    if (name) return { name, avatar: avatarOf(member, user) };
  }
  const typed = lines.find((l) => /^@\S/.test(l));
  if (typed) return { name: typed.slice(1), avatar: null };
  // Posted by a person (not an app/webhook): use their picture too.
  const person = !message.author?.bot && !message.webhookId;
  return {
    name: message.member?.displayName ?? message.author?.globalName ?? message.author?.username ?? null,
    avatar: person ? avatarOf(message.member, message.author) : null,
  };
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
  const agent = agentOf(message, text, lines);
  const created = message.createdAt instanceof Date ? message.createdAt : new Date(message.createdTimestamp ?? message.createdAt ?? Date.now());
  return {
    id: String(message.id),
    agent: cleanAgentName(agent.name) || "An agent",
    avatar: agent.avatar,
    carrier: cleanCarrier(carrier),
    leadType: cleanLeadType(field(lines, "lead\\s*type")),
    ap,
    agentMTD: mtd ? parseMoney(mtd) : null,
    timestamp: created.toISOString(),
  };
}
