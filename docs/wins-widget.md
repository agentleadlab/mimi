# Ring the Bell — live wins widget

A dark, compact feed of agent wins for the landing page. Mimi watches the Ring the Bell
channel (`1291897127882195059` in server `1291897127882195056`), parses every win post,
and pushes it to every open widget the moment it lands.

## Embedding

Open `https://<your Mimi domain>/wins/embed` — it shows both embed codes with your real URL,
copy buttons, and a live preview. Either one works in GHL (Custom HTML / Code element),
WordPress (Custom HTML block), Webflow (Embed element), or any page builder:

```html
<iframe src="https://<your Mimi domain>/wins" title="Ring the Bell — live agent wins" width="100%" height="600" frameborder="0" loading="lazy" style="max-width:420px;border-radius:12px;border:0;display:block;margin:0 auto;background:#0a0a0c;"></iframe>
```

```html
<script src="https://<your Mimi domain>/wins/embed.js" async></script>
```

The script tag drops in the same iframe; `data-height="700"` on it changes the height.
`/wins?demo` shows sample data with a gray **DEMO** badge instead of LIVE — for previews only.

## What gets parsed

```
NEW WIN 🔔
@AgentName
Carrier: Mutual of Omaha
Lead Type: Text Verified VET +
AP: $1,467.12
Agent MTD: $1,467.12
```

Bold/underline markdown and embeds are fine. The agent is the @mention (their server display
name), else a typed `@Name` line, else whoever posted. Anything after `/` or `|` in the name is
treated as the agency and dropped ("Sawyer Wetzel/ American First" → "Sawyer Wetzel").
A message counts as a win when it has an AP amount plus "NEW WIN" or a Carrier line, so
chatter and congrats in the channel are ignored. Edited posts are re-parsed; deleted posts
leave the feed.

On start Mimi reads back up to 300 messages / 14 days, so wins posted while she was offline
show up. Wins are kept (last 500) in her state file on the `/data` volume.

## Endpoints (public, CORS open)

| Path | What |
| --- | --- |
| `GET /wins` | The widget page |
| `GET /wins/api?limit=20` | `{ wins: [...newest first], stats: { label, count, ap, topAgent }, latestAt, serverTime }` |
| `GET /wins/stream` | Server-sent events: the same JSON each time a win is added, edited or deleted |
| `GET /wins/embed.js` | Script-tag embed |
| `GET /wins/embed` | Embed codes + preview |

Each win: `{ id, agent, carrier, leadType, ap, agentMTD, timestamp }`.

`stats` covers today (midnight in `WINS_TIMEZONE`, `label: "today"`); before the first win of
the day it covers the last 7 days instead (`label: "week"`, tiles read "Wins This Week" /
"AP This Week") so the stats row isn't all zeros every morning. Top Agent is the first name of
whoever has the most AP in that window.

## Widget behavior

- Live via the event stream, with a 45-second poll as backup.
- New wins slide in from the top (0.5s), the newest card glows green, the bell rings, and the
  stats tiles count up.
- No win for 60+ minutes: the 15 most recent wins loop back through the top, one every
  5 seconds, with their real "2h ago" times, so the feed keeps moving without faking anything.
- At most 12 cards in the page; older ones are removed as new ones push in.
- `prefers-reduced-motion` turns off all motion.

## Setup checklist

1. Mimi is a member of the server that holds Ring the Bell, with **View Channel** and
   **Read Message History** in that channel (her log says `Wins feed: watching #…` on start,
   or names what's missing).
2. Mimi has a public URL (Railway domain or `PUBLIC_URL`) — the widget is served from it.
