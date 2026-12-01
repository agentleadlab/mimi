import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mimi-wins-"));
let parse, store, widget, server, base;

before(async () => {
  process.env.MIMI_DATA_DIR = dataDir;
  process.env.PUBLIC_URL = "https://mimi.example";
  process.env.WINS_TIMEZONE = "America/New_York";
  parse = await import("../src/wins/parse.js");
  store = await import("../src/wins/store.js");
  widget = await import("../src/wins/widget.js");
  server = http.createServer((req, res) => {
    if (!widget.handleWins(req, res, new URL(req.url, "http://x"))) res.writeHead(404).end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const members = (id, displayName) => ({ members: new Map([[id, { displayName }]]), users: new Map() });

test("parses the Ring the Bell post format", () => {
  const win = parse.parseWin({
    id: "111",
    content:
      "__**NEW WIN**__ 🔔\n\n<@555555555555555555>\n\n**Carrier:** Baltimore Life\n**Lead Type:** Text Verified VET +\n" +
      "**AP:** $1,220\n**Agent MTD:** $1,467.12\n\n[LEADERBOARD](https://example.com)\n\n—",
    mentions: members("555555555555555555", "Sawyer Wetzel/ American First"),
    createdAt: new Date("2026-12-01T18:04:00Z"),
  });
  assert.deepEqual(win, {
    id: "111",
    agent: "Sawyer Wetzel",
    avatar: null,
    carrier: "Baltimore Life",
    leadType: "Text Verified VET +",
    ap: 1220,
    agentMTD: 1467.12,
    timestamp: "2026-12-01T18:04:00.000Z",
  });
});

test("falls back to a typed @name or the poster, and reads embeds", () => {
  const typed = parse.parseWin({
    id: "2",
    content: "NEW WIN 🔔\n@Payley Hendrickson\nCarrier: Mutual of Omaha\nLead Type: FEX Live Transfer\nAP: $1,467.12",
    createdAt: new Date(),
  });
  assert.equal(typed.agent, "Payley Hendrickson");
  assert.equal(typed.ap, 1467.12);
  assert.equal(typed.agentMTD, null);

  const embed = parse.parseWin({
    id: "3",
    content: "",
    author: { username: "Jo Doe | Team X" },
    embeds: [{ title: "NEW WIN 🔔", fields: [{ name: "Carrier", value: "Foresters" }, { name: "AP", value: "$900" }] }],
    createdAt: new Date(),
  });
  assert.equal(embed.agent, "Jo Doe");
  assert.equal(embed.carrier, "Foresters");
  assert.equal(embed.ap, 900);
});

test("cleans names and carriers for the public widget", async () => {
  const { cleanAgentName: name, cleanCarrier: carrier } = await import("../src/wins/clean.js");
  const names = {
    "seth moler": "Seth Moler",
    HUNTER: "Hunter",
    TV: "TV",
    "Payley Hendrickson👑": "Payley Hendrickson",
    "Aidan Moskovitz🇵🇱": "Aidan Moskovitz",
    "Jordan Gaines 🅿": "Jordan Gaines",
    "Eman.Nazco": "Eman Nazco",
    "Chris Nguyen I Wolfpack": "Chris Nguyen",
    "Sawyer Wetzel/ American First": "Sawyer Wetzel",
    "DeShawn McDonald": "DeShawn McDonald",
    "o'neil-SMITH jr.": "O'Neil-Smith Jr.",
  };
  for (const [raw, want] of Object.entries(names)) assert.equal(name(raw), want, raw);
  const carriers = {
    moo: "Mutual of Omaha",
    "Mutual Of Omaha": "Mutual of Omaha",
    Forresters: "Foresters",
    Trans: "Transamerica",
    GL: "Globe Life",
    INSTABRAIN: "InstaBrain",
    "NLG Flex-Life": "National Life Group",
    "some new carrier": "Some New Carrier",
    GTL: "Guarantee Trust Life",
  };
  for (const [raw, want] of Object.entries(carriers)) assert.equal(carrier(raw), want, raw);
});

test("keeps the agent's Discord picture, not the default one", () => {
  const withPic = parse.parseWin({
    id: "9",
    content: "NEW WIN 🔔\n<@555555555555555555>\nCarrier: moo\nAP: $500",
    mentions: {
      members: new Map([["555555555555555555", { displayName: "seth moler", avatar: null, user: { avatar: "abc", avatarURL: () => "https://cdn.discordapp.com/avatars/5/abc.webp?size=128" } }]]),
      users: new Map(),
    },
    createdAt: new Date(),
  });
  assert.equal(withPic.agent, "Seth Moler");
  assert.equal(withPic.carrier, "Mutual of Omaha");
  assert.equal(withPic.avatar, "https://cdn.discordapp.com/avatars/5/abc.webp?size=128");
  const noPic = parse.parseWin({
    id: "10",
    content: "NEW WIN\n<@555555555555555555>\nCarrier: x\nAP: $5",
    mentions: members("555555555555555555", "Jo"),
    createdAt: new Date(),
  });
  assert.equal(noPic.avatar, null);
});

test("ignores chatter in the channel", () => {
  assert.equal(parse.parseWin({ id: "4", content: "Congrats!! 🔥", createdAt: new Date() }), null);
  assert.equal(parse.parseWin({ id: "5", content: "Who has the AP: report?", createdAt: new Date() }), null);
});

test("today's totals, top agent, and the 7-day fallback", () => {
  const now = new Date("2026-12-01T20:00:00Z"); // 3 pm New York
  const win = (id, agent, ap, timestamp) => ({ id, agent, carrier: "C", leadType: "L", ap, agentMTD: null, timestamp });
  store.upsertWins([
    win("a", "Sawyer Wetzel", 1220, "2026-12-01T18:04:00Z"),
    win("b", "Payley Hendrickson", 900, "2026-12-01T15:00:00Z"),
    win("c", "Payley Hendrickson", 500, "2026-12-01T14:00:00Z"),
    win("d", "Old Timer", 9999, "2026-12-01T03:00:00Z"), // 10 pm the night before in New York
  ]);
  const f = store.feed({ now });
  assert.deepEqual(f.wins.map((w) => w.id), ["a", "b", "c", "d"]);
  assert.deepEqual(
    { ...f.stats, leaders: undefined, biggest: undefined },
    { label: "today", count: 3, ap: 2620, topAgent: "Payley", leaders: undefined, biggest: undefined },
  );
  assert.deepEqual(f.stats.leaders.map((l) => [l.agent, l.ap, l.count]), [["Payley Hendrickson", 1400, 2], ["Sawyer Wetzel", 1220, 1]]);
  assert.equal(f.stats.biggest.id, "a");

  const tomorrow = store.feed({ now: new Date("2026-12-02T14:00:00Z") });
  assert.equal(tomorrow.stats.label, "week");
  assert.equal(tomorrow.stats.count, 4);

  // Edits replace, deletes remove.
  store.upsertWins([win("a", "Sawyer Wetzel", 2000, "2026-12-01T18:04:00Z")]);
  store.removeWin("d");
  const after = store.feed({ now });
  assert.equal(after.wins.length, 3);
  assert.equal(after.stats.ap, 3400);
  assert.equal(after.stats.topAgent, "Sawyer");
});

test("serves the API, widget and embed codes", async () => {
  const api = await fetch(`${base}/wins/api?limit=2`);
  assert.equal(api.headers.get("access-control-allow-origin"), "*");
  const body = await api.json();
  assert.equal(body.wins.length, 2);
  assert.ok(body.stats && "latestAt" in body);

  const page = await (await fetch(`${base}/wins`)).text();
  assert.match(page, /Ring the Bell/);
  assert.match(page, /Powered by <b>Lead Lab<\/b>/);

  const js = await (await fetch(`${base}/wins/embed.js`)).text();
  assert.match(js, /https:\/\/mimi\.example\/wins/);
  const codes = widget.embedCodes("https://mimi.example");
  assert.match(codes.wide, /height="728"[^>]*max-width:1181px/);
  assert.match(codes.iframe, /^<iframe src="https:\/\/mimi\.example\/wins"/);
  assert.equal((await fetch(`${base}/wins/nope`)).status, 404);
});
