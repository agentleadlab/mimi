import { Events, PermissionFlagsBits } from "discord.js";
import { config } from "../config.js";
import { parseWin } from "./parse.js";
import { removeWin, upsertWins } from "./store.js";

const isWinsChannel = (channelId) => config.winsChannelIds.includes(channelId);
// On start, read back this far so wins posted while Mimi was offline still show.
const BACKFILL_PAGES = 3;
const BACKFILL_DAYS = 14;

async function backfill(channel) {
  const cutoff = Date.now() - BACKFILL_DAYS * 24 * 60 * 60 * 1000;
  let before;
  let found = 0;
  for (let page = 0; page < BACKFILL_PAGES; page++) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before && { before }) });
    if (!batch.size) break;
    const wins = [...batch.values()].map(parseWin).filter(Boolean);
    found += wins.length;
    upsertWins(wins);
    const oldest = batch.last();
    before = oldest.id;
    if (batch.size < 100 || oldest.createdTimestamp < cutoff) break;
  }
  return found;
}

/**
 * Watch the Ring the Bell channel(s): every win post is parsed and stored for the
 * landing-page widget. Edits re-parse the win, deletes take it off the feed. Runs for
 * every message in those channels, independently of whether Mimi replies.
 */
export function watchWins(client) {
  if (!config.winsChannelIds.length) return;

  client.once(Events.ClientReady, async (c) => {
    for (const id of config.winsChannelIds) {
      const channel = await c.channels.fetch(id).catch(() => null);
      if (!channel?.messages) {
        console.warn(`Wins feed: Mimi can't see channel ${id}. Add her to that server with View Channel + Read Message History.`);
        continue;
      }
      const perms = channel.permissionsFor?.(c.user);
      const missing = [
        [PermissionFlagsBits.ViewChannel, "View Channel"],
        [PermissionFlagsBits.ReadMessageHistory, "Read Message History"],
      ]
        .filter(([flag]) => perms && !perms.has(flag))
        .map(([, name]) => name);
      if (missing.length) {
        console.warn(`Wins feed: Mimi is missing ${missing.join(", ")} in #${channel.name}.`);
        continue;
      }
      backfill(channel)
        .then((n) => console.log(`Wins feed: watching #${channel.name} (${n} recent wins loaded).`))
        .catch((err) => console.error(`Wins feed: couldn't read #${channel.name}:`, err.message));
    }
  });

  client.on(Events.MessageCreate, (message) => {
    if (!isWinsChannel(message.channelId)) return;
    const win = parseWin(message);
    if (win) {
      upsertWins([win]);
      console.log(`Wins feed: ${win.agent} · $${win.ap} · ${win.carrier ?? "?"}`);
    }
  });

  client.on(Events.MessageUpdate, async (_old, message) => {
    if (!isWinsChannel(message.channelId)) return;
    const full = message.partial ? await message.fetch().catch(() => null) : message;
    if (!full) return;
    const win = parseWin(full);
    if (win) upsertWins([win]);
    else removeWin(full.id);
  });

  client.on(Events.MessageDelete, (message) => {
    if (isWinsChannel(message.channelId)) removeWin(message.id);
  });

  client.on(Events.MessageBulkDelete, (messages, channel) => {
    if (isWinsChannel(channel.id)) for (const id of messages.keys()) removeWin(id);
  });
}
