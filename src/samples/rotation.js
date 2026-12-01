import { config } from "../config.js";
import { getState, setState } from "../store.js";
import { driveConfigured, listFolderVideos } from "../google/drive.js";
import { metaConfigured, graphAll } from "../meta/api.js";
import { pickLeadAction, summarizeRow } from "../meta/tools.js";

// Monthly rotation: each lead type's sample becomes one of our real ads that ran
// 30–40 days ago, taken from that lead type's Drive folder. Order of preference:
//   1. Meta: the lead type's best ad (most leads) in that window, matched to a Drive video by name
//   2. Drive: the video uploaded in that window (or the newest one older than it)
//   3. Nothing found: the sample keeps using its Loom
const PICKS_KEY = "driveAdPicks";
const RUN_KEY = "driveAdRotation";
const DAY = 24 * 60 * 60 * 1000;

export const rotationConfigured = () => driveConfigured();
export const getPicks = () => getState(PICKS_KEY) ?? {};
export const lastRotation = () => getState(RUN_KEY) ?? null;

const words = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,4}$/, "") // file extension
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((w) => w.length > 1);

/** How alike two names are (0–1): shared words over the smaller name's word count. */
export function nameSimilarity(a, b) {
  const A = new Set(words(a));
  const B = new Set(words(b));
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const w of A) if (B.has(w)) shared += 1;
  return shared / Math.min(A.size, B.size);
}

/** Keywords like ["vet", "-widow"] → { include: ["vet"], exclude: ["widow"] }. */
export function parseKeywords(list) {
  const include = [];
  const exclude = [];
  for (const k of list ?? []) {
    const t = String(k).trim().toLowerCase();
    if (!t) continue;
    if (t.startsWith("-")) exclude.push(t.slice(1).trim());
    else include.push(t);
  }
  return { include, exclude };
}

const ymd = (t) => new Date(t).toISOString().slice(0, 10);

/** The lead type's ads that ran in the window, best first (most leads, then cheapest lead). */
async function metaCandidates(sample, now) {
  const { include, exclude } = parseKeywords(sample.metaKeywords);
  if (!include.length) return [];
  const since = ymd(now - config.adAgeMaxDays * DAY);
  const until = ymd(now - config.adAgeMinDays * DAY);
  const rows = [];
  for (const account of config.metaAdAccountIds) {
    const raw = await graphAll(`/${account}/insights`, {
      level: "ad",
      fields:
        "campaign_name,adset_name,ad_name,ad_id,spend,impressions,inline_link_clicks,inline_link_click_ctr,cpm,frequency,actions",
      time_range: JSON.stringify({ since, until }),
      limit: 500,
    });
    const action = pickLeadAction(raw);
    for (const r of raw) {
      const names = [r.campaign_name, r.adset_name, r.ad_name].join(" ").toLowerCase();
      if (!include.some((k) => names.includes(k)) || exclude.some((k) => names.includes(k))) continue;
      rows.push(summarizeRow(r, "ad", action));
    }
  }
  return rows
    .filter((r) => Number(r.spend) > 0)
    .sort((a, b) => (b.leads ?? 0) - (a.leads ?? 0) || (a.cpl ?? Infinity) - (b.cpl ?? Infinity));
}

/** Pick this month's ad video for one sample. Returns a pick, { none, why }, or null (no folder). */
export async function pickAdForSample(sample, { now = Date.now() } = {}) {
  if (!sample.driveFolderId) return null;
  const videos = await listFolderVideos(sample.driveFolderId);
  if (!videos.length) return { none: true, why: "no videos in the Drive folder" };

  if (metaConfigured() && sample.metaKeywords?.length) {
    try {
      for (const ad of (await metaCandidates(sample, now)).slice(0, 15)) {
        const adName = ad.ad ?? ad.name ?? ad.ad_name;
        const best = videos
          .map((v) => ({ v, score: nameSimilarity(adName, v.name) }))
          .sort((a, b) => b.score - a.score)[0];
        if (best && best.score >= 0.6) {
          return {
            fileId: best.v.id,
            fileName: best.v.name,
            mimeType: best.v.mimeType,
            reason: "meta",
            detail: `top ad from ${config.adAgeMinDays}–${config.adAgeMaxDays} days ago: "${adName}" (${ad.leads ?? 0} leads${ad.cpl ? `, $${ad.cpl} CPL` : ""})`,
          };
        }
      }
    } catch (err) {
      console.warn(`Meta lookup for ${sample.name} failed (${err.message}); using Drive dates.`);
    }
  }

  // Drive dates: uploaded in the window, else the newest one older than the window.
  const from = now - config.adAgeMaxDays * DAY;
  const to = now - config.adAgeMinDays * DAY;
  const dated = videos
    .map((v) => ({ v, t: Date.parse(v.createdTime ?? v.modifiedTime) }))
    .filter((x) => Number.isFinite(x.t));
  const newestFirst = (a, b) => b.t - a.t;
  const inWindow = dated.filter((x) => x.t >= from && x.t <= to).sort(newestFirst)[0];
  const older = dated.filter((x) => x.t <= to).sort(newestFirst)[0];
  const chosen = inWindow ?? older;
  if (!chosen) return { none: true, why: `no video older than ${config.adAgeMinDays} days in the folder` };
  const age = Math.round((now - chosen.t) / DAY);
  return {
    fileId: chosen.v.id,
    fileName: chosen.v.name,
    mimeType: chosen.v.mimeType,
    reason: "drive-date",
    detail: `added to Drive ${age} days ago${inWindow ? "" : ` (nothing from ${config.adAgeMinDays}–${config.adAgeMaxDays} days ago)`}`,
  };
}

/** Re-pick every sample that has a Drive folder. Returns [{ sample, pick | none | error }]. */
export async function rotateAll(samples, { now = Date.now() } = {}) {
  const picks = { ...getPicks() };
  const results = [];
  for (const s of samples.filter((x) => x.driveFolderId)) {
    try {
      const pick = await pickAdForSample(s, { now });
      if (pick?.fileId) {
        picks[s.name] = { ...pick, folderId: s.driveFolderId, pickedAt: new Date(now).toISOString() };
        results.push({ sample: s.name, pick: picks[s.name] });
      } else {
        picks[s.name] = undefined; // back to the Loom
        results.push({ sample: s.name, none: pick?.why ?? "nothing found" });
      }
    } catch (err) {
      results.push({ sample: s.name, error: err.message }); // keep last month's pick
    }
  }
  setState(PICKS_KEY, Object.fromEntries(Object.entries(picks).filter(([, v]) => v)));
  setState(RUN_KEY, { lastRunAt: new Date(now).toISOString() });
  return results;
}

/** One line per sample, for Discord. */
export function rotationSummary(results) {
  if (!results.length) {
    return "No samples have a Drive folder yet. Paste each lead type's folder link in the sample sheet's **Drive Folder** column.";
  }
  return results
    .map((r) =>
      r.pick
        ? `🎞️ **${r.sample}** → ${r.pick.fileName}\n-# ${r.pick.detail}`
        : r.error
          ? `⚠️ **${r.sample}**: ${r.error} (kept last month's pick)`
          : `📼 **${r.sample}**: ${r.none}, so it stays on its Loom`,
    )
    .join("\n");
}

/** Overlay this month's picks onto samples from the sheet (only while the folder still matches). */
export function applyPicks(samples) {
  const picks = getPicks();
  return samples.map((s) => {
    const p = picks[s.name];
    if (!p || !s.driveFolderId || p.folderId !== s.driveFolderId) return s;
    return { ...s, driveFile: { id: p.fileId, name: p.fileName, mimeType: p.mimeType, reason: p.reason, detail: p.detail } };
  });
}

/**
 * Run the rotation when it's due (every adRotationDays), checking every 6 hours.
 * `loadSamples()` returns the sheet's samples; `notify(text)` posts the summary.
 */
export function startAdRotation({ loadSamples, notify }) {
  if (!rotationConfigured()) return null;
  let running = false;
  const check = async () => {
    if (running) return;
    running = true;
    try {
      const last = Date.parse(lastRotation()?.lastRunAt ?? "") || 0;
      if (Date.now() - last < config.adRotationDays * DAY) return;
      const results = await rotateAll(await loadSamples());
      console.log(`Ad rotation done: ${results.length} sample(s).`);
      await notify?.(`🔄 **Monthly ad sample rotation**\n${rotationSummary(results)}`);
    } catch (err) {
      console.error("Ad rotation failed:", err);
    } finally {
      running = false;
    }
  };
  check();
  return setInterval(check, 6 * 60 * 60 * 1000);
}
