import { config } from "../config.js";
import { getState, setState } from "../store.js";

// Parsed wins, newest first, kept across restarts in Mimi's state file.
const KEY = "ringTheBellWins";
const KEEP = 500;

let cache = null;
const listeners = new Set();

function all() {
  cache ??= getState(KEY) ?? [];
  return cache;
}

function save(list) {
  cache = list.sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, KEEP);
  setState(KEY, cache);
  for (const fn of listeners) {
    try {
      fn();
    } catch (err) {
      console.error("Wins listener failed:", err);
    }
  }
}

/** Called whenever the wins change (new, edited, deleted). Returns an unsubscribe function. */
export function onWinsChanged(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Add or replace wins (by message ID). Returns how many were new. */
export function upsertWins(wins) {
  const list = all().slice();
  let added = 0;
  let changed = false;
  for (const win of wins) {
    const i = list.findIndex((w) => w.id === win.id);
    if (i === -1) {
      list.push(win);
      added++;
      changed = true;
    } else if (JSON.stringify(list[i]) !== JSON.stringify(win)) {
      list[i] = win;
      changed = true;
    }
  }
  if (changed) save(list);
  return added;
}

export function removeWin(id) {
  const list = all();
  if (!list.some((w) => w.id === id)) return false;
  save(list.filter((w) => w.id !== id));
  return true;
}

export const listWins = () => all().slice();

/** Calendar day (YYYY-MM-DD) of a time in the feed's time zone. */
function dayOf(date, timeZone) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function totals(wins, label) {
  const byAgent = new Map();
  for (const w of wins) {
    const a = byAgent.get(w.agent) ?? { agent: w.agent, avatar: null, ap: 0, count: 0 };
    a.ap += w.ap;
    a.count++;
    a.avatar ??= w.avatar ?? null; // wins are newest first, so this is their latest picture
    byAgent.set(w.agent, a);
  }
  const leaders = [...byAgent.values()]
    .sort((a, b) => b.ap - a.ap)
    .slice(0, 10)
    .map((a) => ({ ...a, ap: Math.round(a.ap * 100) / 100 }));
  const biggest = wins.reduce((best, w) => (!best || w.ap > best.ap ? w : best), null);
  return {
    label,
    count: wins.length,
    ap: Math.round(wins.reduce((s, w) => s + w.ap, 0) * 100) / 100,
    topAgent: leaders[0] ? leaders[0].agent.split(" ")[0] : null,
    leaders,
    biggest,
  };
}

/**
 * What the widget shows: the newest wins plus running totals for today.
 * Before the first win of the day the totals cover the last 7 days instead (labelled so),
 * so the stats row isn't all zeros every morning.
 */
export function feed({ limit = 20, now = new Date(), timeZone = config.winsTimeZone } = {}) {
  const wins = all();
  const today = dayOf(now, timeZone);
  const todays = wins.filter((w) => dayOf(new Date(w.timestamp), timeZone) === today);
  const weekAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  const stats = todays.length
    ? totals(todays, "today")
    : totals(wins.filter((w) => Date.parse(w.timestamp) >= weekAgo), "week");
  return {
    wins: wins.slice(0, limit),
    stats,
    latestAt: wins[0]?.timestamp ?? null,
    serverTime: now.toISOString(),
  };
}

/** Tests only. */
export function _resetWins() {
  cache = null;
}
