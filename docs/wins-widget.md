# Ring the Bell — live wins widget

A dark, compact feed of agent wins for the landing page. Mimi watches the Ring the Bell
channel (`1291897127882195059` in server `1291897127882195056`), parses every win post,
and pushes it to every open widget the moment it lands.

## Embedding

Open `https://mimi-production-952b.up.railway.app/wins/embed` — it shows every embed code with copy
buttons and live previews. They work in GHL (Custom HTML / Code element), WordPress (Custom HTML
block), Webflow (Embed element), or any page builder.

The widget picks its layout from the space it gets:

- **Wide (820 px and up, tuned for 1181 × 728):** header with today's date, the three stats tiles,
  the win feed with each agent's MTD, and a sidebar with the Top Agents leaderboard (as many of
  the top 10 by AP as fit, with win counts and bars) and the Biggest Win of the day.
- **Compact (phones, narrow columns, 420 × 600):** header, stats, feed.

```html
<iframe src="https://mimi-production-952b.up.railway.app/wins" title="Ring the Bell — live agent wins" width="100%" height="728" frameborder="0" loading="lazy" style="max-width:1181px;border-radius:12px;border:0;display:block;margin:0 auto;background:#0a0a0c;"></iframe>
```

```html
<script src="https://mimi-production-952b.up.railway.app/wins/embed.js" data-size="wide" async></script>
```

Without `data-size="wide"` the script tag gives the compact 420 × 600 window; `data-height="700"`
overrides the height. `/wins?demo` shows sample data with a gray **DEMO** badge instead of LIVE — for previews only.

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
name and profile picture), else a typed `@Name` line, else whoever posted.

Names and carriers are cleaned for the public page (`src/wins/clean.js`):

- Names: emoji dropped, the agency/team after `/`, `|`, ` - ` or ` I ` dropped, all-lowercase or
  ALL-CAPS words capitalised ("seth moler" → "Seth Moler", "HUNTER" → "Hunter"), mixed case left
  alone (DeShawn, McDonald), two-letter initials kept (TV).
- Carriers: shorthand and misspellings mapped to the proper name ("moo" → Mutual of Omaha,
  "Trans" → Transamerica, "Forresters" → Foresters, "GL" → Globe Life, "NLG Flex-Life" →
  National Life Group). Unknown carriers are just capitalised. Add aliases to the `CARRIERS` list.
- Pictures: the agent's server or Discord profile picture. Agents with the default Discord picture
  get coloured initials, as does anyone whose picture fails to load.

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

Each win: `{ id, agent, avatar, carrier, leadType, ap, agentMTD, timestamp }`. `stats` also has
`leaders` (top 10: `{ agent, avatar, ap, count }`) and `biggest` (a win).

`stats` covers today (midnight in `WINS_TIMEZONE`, `label: "today"`); before the first win of
the day it covers the last 7 days instead (`label: "week"`, tiles read "Wins This Week" /
"AP This Week") so the stats row isn't all zeros every morning. Top Agent is the first name of
whoever has the most AP in that window.

## Widget behavior

- Live via the event stream, with a 45-second poll as backup.
- New wins slide in from the top (0.5s), the newest card glows green, the bell rings, and the
  stats tiles count up.
- **Scrolling:** the feed scrolls back through the latest 50 wins, with a thin scrollbar and fades at
  the edges that only show when there's more that way. "That's the latest 50 wins" marks the end.
  Wins that land while someone is scrolled down wait behind an "↑ 2 new wins" button instead of
  shifting what they're reading; it slides them in once they're back at the top.
- **Hover (mouse):** cards lift with a green edge glow, tags brighten, the amount grows slightly and
  "5m ago" turns into the exact time. Stats tiles, leaderboard rows and the biggest-win card react too.
- **One agent's wins:** hovering a leaderboard row, the Top Agent tile or the biggest-win card lights
  up that agent's wins and dims the rest (scrolling to them if needed). Clicking or tapping any of
  those, or any win card, shows only that agent's wins with a "Show all" button. Keyboard: Tab to a
  card or row, Enter.
- **Idle replay:** with no win for 60+ minutes, the 15 most recent wins loop back through the top
  every 5 seconds with their real times. It pauses while someone hovers, scrolls, filters or has
  touched the feed in the last 20 seconds, and the list goes back into time order as soon as they
  start scrolling.
- Layout adapts to the window (phone column, tablet, board with sidebar; see above).
- `prefers-reduced-motion` turns off all motion.

## Setup checklist

1. Mimi is a member of the server that holds Ring the Bell, with **View Channel** and
   **Read Message History** in that channel (her log says `Wins feed: watching #…` on start,
   or names what's missing).
2. Mimi has a public URL (Railway domain or `PUBLIC_URL`) — the widget is served from it.
