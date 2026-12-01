import "dotenv/config";
import fs from "node:fs";

function list(value) {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export const config = {
  discordToken: process.env.DISCORD_TOKEN,
  discordClientId: process.env.DISCORD_CLIENT_ID,
  // Optional: register slash commands to one server instantly instead of globally.
  discordGuildId: process.env.DISCORD_GUILD_ID,
  // Channels where Mimi replies to every message, not only @mentions.
  autoReplyChannelIds: list(process.env.MIMI_CHANNEL_IDS),
  // Reply when someone says "Mimi" in a message, no @mention needed (ignored in mention-only mode).
  replyToName: process.env.MIMI_REPLY_TO_NAME !== "false",
  // Mention-only (default): in servers Mimi answers only messages that @tag her (or her role),
  // from people and bots alike. Set MIMI_MENTION_ONLY=false for the older, chattier triggers.
  mentionOnly: process.env.MIMI_MENTION_ONLY !== "false",

  // Custom status under Mimi's name. Set MIMI_STATUS to an empty string to hide it.
  status: process.env.MIMI_STATUS ?? "💅 Always raising the standard",

  model: process.env.MIMI_MODEL || "claude-opus-5",
  effort: process.env.MIMI_EFFORT || "medium",
  maxTokens: Number(process.env.MIMI_MAX_TOKENS) || 16000,
  // How many earlier channel messages Mimi reads for context.
  historyLimit: Number(process.env.MIMI_HISTORY_LIMIT) || 20,

  // Canva Connect integration (canva.com/developers) for design production.
  canvaClientId: process.env.CANVA_CLIENT_ID,
  canvaClientSecret: process.env.CANVA_CLIENT_SECRET,
  // Public base URL of this deployment, e.g. https://mimi-production.up.railway.app
  // Falls back to the domain Railway generates for the service.
  publicUrl: (
    process.env.PUBLIC_URL ||
    (process.env.RAILWAY_PUBLIC_DOMAIN && `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`)
  )?.replace(/\/+$/, ""),
  port: Number(process.env.PORT) || 3000,

  // Ad sample library: a Google Sheet shared as "Anyone with the link can view".
  samplesSheetUrl: process.env.SAMPLES_SHEET_URL,
  // Clients get this long (seconds) from pressing Watch on a preview link.
  previewSeconds: Number(process.env.PREVIEW_SECONDS) || 150,
  // Links that are never opened stop working after this many days.
  unopenedLinkDays: Number(process.env.PREVIEW_LINK_DAYS) || 7,
  // Optional "Sample Log" tab: Apps Script web app URL + shared secret (scripts/sample-log.gs).
  samplesLogUrl: process.env.SAMPLES_LOG_URL,
  samplesLogSecret: process.env.SAMPLES_LOG_SECRET,
  // Shown on the client-facing preview page.
  brandName: process.env.BRAND_NAME || "Agent Lead Lab",
  // Gemini image generation (aistudio.google.com/apikey).
  geminiApiKey: process.env.GEMINI_API_KEY,
  geminiImageModel: process.env.GEMINI_IMAGE_MODEL || "gemini-nano-banana-2.1",
  // Used through the older generateContent API if the Interactions API isn't available.
  geminiLegacyImageModel: process.env.GEMINI_LEGACY_IMAGE_MODEL || "gemini-2.5-flash-image",
  // Meta Ads reporting (read-only): a system user token with ads_read, and the ad account(s).
  metaAccessToken: process.env.META_ACCESS_TOKEN,
  metaAdAccountIds: list(process.env.META_AD_ACCOUNT_IDS).map((id) => (id.startsWith("act_") ? id : `act_${id}`)),
  metaApiVersion: process.env.META_API_VERSION || "v23.0",
  // Which Meta action counts as a lead. Default: the first of the common lead actions that has data.
  metaLeadActions: list(process.env.META_LEAD_ACTION),
  // Campaigns/ad sets/ads whose names contain these are left out of numbers (e.g. MARTIN is dropped from reports).
  metaExcludeNames: list(process.env.META_EXCLUDE_NAMES ?? "MARTIN"),
  // The account's target CPL band (cheaper leads close worse on this account).
  cplBand: { low: Number(process.env.CPL_BAND_LOW) || 25, high: Number(process.env.CPL_BAND_HIGH) || 35, dead: Number(process.env.CPL_DEAD) || 45 },
  // Team members Mimi can tag, as "Name=DiscordUserID" pairs (e.g. "Jen=123,K2=456,Tre=789").
  // Names not listed here are looked up in the server by name.
  teamMentions: Object.fromEntries(
    list(process.env.TEAM_MENTIONS)
      .map((pair) => pair.split("=").map((x) => x.trim()))
      .filter(([name, id]) => name && /^\d{15,25}$/.test(id ?? ""))
      .map(([name, id]) => [name.toLowerCase(), id]),
  ),
  // Where announcements like the marketing brief go (channel ID). Default: a channel named like "marketing".
  marketingChannelId: process.env.MARKETING_CHANNEL_ID,
  // Client-facing channels (agents who bought leads). There Mimi only shares ad samples, by the
  // channel's lead type, once per channel, and has no access to internal tools or data.
  // CLIENT_CATEGORY_IDS: channel categories holding client channels (use this when client and
  // team channels share one server). CLIENT_GUILD_IDS: whole servers that are client-only.
  clientCategoryIds: list(process.env.CLIENT_CATEGORY_IDS),
  clientGuildIds: list(process.env.CLIENT_GUILD_IDS),
  // The team's own server(s): client mode never applies here, whatever the settings above say.
  teamGuildIds: list(process.env.TEAM_GUILD_IDS ?? "1262142521409142825"),
  // Other bots Mimi answers (e.g. Rook) when they @mention her: user IDs, or bot names if IDs aren't set.
  // Bots only get ad sample help.
  allowedBotIds: list(process.env.ALLOWED_BOT_IDS),
  allowedBotNames: list(process.env.ALLOWED_BOT_NAMES ?? "Rook").map((n) => n.toLowerCase()),
  // Channels where Mimi reads every message from those bots (no @mention needed) and answers
  // the ones about seeing ads / ad samples. "*" (default) = every channel and thread she can see.
  botWatchChannelIds: list(process.env.BOT_WATCH_CHANNEL_IDS ?? "*"),
  // Channels whose threads Rook relays to clients by SMS (anything not starting with "//" is texted).
  smsRelayChannelNames: list(process.env.SMS_RELAY_CHANNEL_NAMES ?? "rook-sms").map((n) => n.toLowerCase()),
  // Same rules by channel ID (the channel itself and its threads).
  smsRelayChannelIds: list(process.env.SMS_RELAY_CHANNEL_IDS ?? "1545452742527426601"),
  // Web API for the client profile's "See an ad example" button (POST /api/samples).
  // Off unless MIMI_API_TOKEN is set; the same value is pasted on the hub's Credentials page.
  apiToken: process.env.MIMI_API_TOKEN,
  // Requests for this client name are tests: real links, flagged test, never count as a client's sample.
  apiTestClientName: (process.env.API_TEST_CLIENT_NAME || "Test Client").trim(),
  // Optional: post a note here (channel ID) each time a profile sample is created, e.g. #📸│ad-samples.
  adSamplesChannelId: process.env.AD_SAMPLES_CHANNEL_ID,
  // One viewing per client: a renewal (request_id + "-r…") after the client already watched
  // returns their finished link instead of a fresh one. Set API_RENEW_AFTER_WATCH=true to allow re-watching.
  apiRenewAfterWatch: process.env.API_RENEW_AFTER_WATCH === "true",
  // Ring the Bell live wins feed: win posts in these channels feed the landing-page widget (/wins).
  winsChannelIds: list(process.env.WINS_CHANNEL_IDS ?? "1291897127882195059"),
  // "Wins Today" resets at midnight in this time zone.
  winsTimeZone: process.env.WINS_TIMEZONE || "America/New_York",
  // Footer of the widget: "Powered by …"
  winsPoweredBy: process.env.WINS_POWERED_BY || "Lead Lab",
  // Google Drive ad videos for the sample library (service account key JSON, raw or base64).
  // Share each lead type's Drive folder with the service account's email (Viewer).
  googleServiceAccountJson: process.env.GOOGLE_SERVICE_ACCOUNT_JSON,
  // Monthly rotation: each lead type's sample becomes a real ad that ran this many days ago.
  adRotationDays: Number(process.env.AD_ROTATION_DAYS) || 30,
  adAgeMinDays: Number(process.env.AD_AGE_MIN_DAYS) || 30,
  adAgeMaxDays: Number(process.env.AD_AGE_MAX_DAYS) || 40,
  // Where Mimi keeps state that must survive restarts (the Canva login).
  // On Railway, mount a volume here.
  dataDir: process.env.MIMI_DATA_DIR || (fs.existsSync("/data") ? "/data" : "./data"),
};

export function missingCanvaVars() {
  return [
    !config.canvaClientId && "CANVA_CLIENT_ID",
    !config.canvaClientSecret && "CANVA_CLIENT_SECRET",
    !config.publicUrl && "PUBLIC_URL",
  ].filter(Boolean);
}

export const canvaConfigured = missingCanvaVars().length === 0;

export function missingRequired() {
  const missing = [];
  if (!config.discordToken) missing.push("DISCORD_TOKEN");
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    missing.push("ANTHROPIC_API_KEY");
  }
  return missing;
}

/** The preview window in words, e.g. "2 min 30 sec". */
export function previewLength() {
  const m = Math.floor(config.previewSeconds / 60);
  const sec = config.previewSeconds % 60;
  return [m && `${m} min`, sec && `${sec} sec`].filter(Boolean).join(" ") || "0 sec";
}

/** A whole server that's client-only. */
export const isTeamGuild = (guildId) => Boolean(guildId) && config.teamGuildIds.includes(guildId);

export const isClientGuild = (guildId) => Boolean(guildId) && !isTeamGuild(guildId) && config.clientGuildIds.includes(guildId);

/** Is this channel (or thread) client-facing? By server, or by the category it sits in. */
export function isClientChannel(channel) {
  if (!channel?.guildId || isTeamGuild(channel.guildId)) return false;
  if (isClientGuild(channel.guildId)) return true;
  const category = channel.isThread?.() ? channel.parent?.parentId : channel.parentId;
  return Boolean(category) && config.clientCategoryIds.includes(category);
}

/** A bot Mimi is allowed to answer (e.g. Rook). */
export function isAllowedBot(user) {
  if (!user?.bot) return false;
  if (config.allowedBotIds.includes(user.id)) return true;
  return [user.username, user.globalName].some((n) => n && config.allowedBotNames.includes(n.toLowerCase()));
}

// Cheap first pass before asking Claude: does a bot message mention ads or samples at all?
const AD_WORDS = /\b(ads?|advert(isement)?s?|ad[- ]?samples?|samples?|creatives?|commercials?|videos?|marketing)\b/i;
export const mentionsAds = (text) => AD_WORDS.test(String(text ?? ""));

/** Is a bot watched in this channel (or the channel a thread belongs to)? */
export function isWatchedChannel(channel) {
  const ids = config.botWatchChannelIds;
  if (ids.includes("*")) return true;
  return ids.includes(channel?.id) || (channel?.isThread?.() && ids.includes(channel.parentId));
}

/** A client SMS thread: Rook texts anything posted there that doesn't start with "//". */
export function isSmsRelay(channel) {
  const home = channel?.isThread?.() ? channel.parent : channel;
  const homeId = channel?.isThread?.() ? channel.parentId : channel?.id;
  if (homeId && config.smsRelayChannelIds.includes(homeId)) return true;
  const name = String(home?.name ?? "").toLowerCase();
  return Boolean(name) && config.smsRelayChannelNames.some((n) => name.includes(n));
}

/**
 * Turn Mimi's reply into what goes in an SMS thread. "CLIENT:" replies are texted
 * to the client as plain text; everything else becomes an internal "//" note.
 */
export function smsRelayText(reply) {
  const text = String(reply ?? "").trim();
  const client = text.match(/^CLIENT:\s*([\s\S]*)$/i);
  if (client) {
    // Plain text for SMS: drop markdown headings and bold/italics, keep links and line breaks.
    return { toClient: true, text: client[1].replace(/^#+\s*/gm, "").replace(/\*\*|__|\*|_(?=\S)/g, "").trim() };
  }
  const internal = text.replace(/^\/\/\s*/, "");
  return { toClient: false, text: internal.split("\n").map((l) => (l.trim() ? `// ${l.replace(/^\/\/\s*/, "")}` : l)).join("\n") };
}
