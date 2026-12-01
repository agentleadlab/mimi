import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mimi-rotation-"));
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-01T12:00:00Z");
const ago = (d) => new Date(NOW - d * DAY).toISOString();

let rotation, lib, drive, links, page;
const realFetch = globalThis.fetch;
let folders = {}; // folderId -> files
let metaRows = [];
let metaCalls = 0;

before(async () => {
  process.env.MIMI_DATA_DIR = dataDir;
  process.env.PUBLIC_URL ??= "https://mimi.example";
  const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON = Buffer.from(
    JSON.stringify({ client_email: "mimi@test.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) }),
  ).toString("base64");
  process.env.META_ACCESS_TOKEN = "test-token";
  process.env.META_AD_ACCOUNT_IDS = "123";
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.hostname === "oauth2.googleapis.com") return Response.json({ access_token: "drive-token", expires_in: 3600 });
    if (url.hostname === "www.googleapis.com" && url.pathname === "/drive/v3/files") {
      const folder = url.searchParams.get("q").match(/'([^']+)' in parents/)[1];
      if (!folders[folder]) return Response.json({ error: { message: "not found" } }, { status: 404 });
      return Response.json({ files: folders[folder] });
    }
    if (url.hostname === "www.googleapis.com" && url.pathname.startsWith("/drive/v3/files/")) {
      const range = init.headers?.Range;
      return new Response("VIDEO", {
        status: range ? 206 : 200,
        headers: { "content-type": "video/mp4", "content-length": "5", ...(range && { "content-range": "bytes 0-4/5" }) },
      });
    }
    if (url.hostname === "graph.facebook.com") {
      metaCalls += 1;
      return Response.json({ data: metaRows });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  rotation = await import("../src/samples/rotation.js");
  lib = await import("../src/samples/library.js");
  drive = await import("../src/google/drive.js");
  links = await import("../src/samples/links.js");
  page = await import("../src/samples/page.js");
});
after(() => {
  globalThis.fetch = realFetch;
  fs.rmSync(dataDir, { recursive: true, force: true });
});
beforeEach(() => {
  folders = {};
  metaRows = [];
  metaCalls = 0;
});

const vet = { name: "VET PLUS", vertical: "Veterans", driveFolderId: "FOLDER_VET_0001", metaKeywords: ["vet", "-widow"], loomId: "aaaabbbbccccdddd1111" };

test("drive folder links and sheet columns are read", () => {
  assert.equal(drive.driveFolderId("https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp?usp=sharing"), "1AbCdEfGhIjKlMnOp");
  assert.equal(drive.driveFolderId(""), null);
  const rows = lib.parseCsv(`Sample Name,Vertical,Loom Link,Drive Folder,Meta Keywords
VET PLUS,Veterans,,https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp,"vet, -widow"
Trucker,Truckers,https://www.loom.com/share/45dfa883b17a4ea2abf42e217d2145cf,,
Nothing,IUL,,,
`);
  const samples = lib.rowsToSamples(rows);
  assert.deepEqual(samples.map((s) => s.name), ["VET PLUS", "Trucker"]);
  assert.equal(samples[0].driveFolderId, "1AbCdEfGhIjKlMnOp");
  assert.deepEqual(samples[0].metaKeywords, ["vet", "-widow"]);
  assert.equal(samples[0].loomId, null);
});

test("name similarity and keywords", () => {
  assert.equal(rotation.nameSimilarity("VET PLUS - Hook A", "vet_plus_hook_a_final.mp4"), 1);
  assert.ok(rotation.nameSimilarity("Trucker V3", "IUL Plus") < 0.6);
  assert.deepEqual(rotation.parseKeywords(["Vet", " -Widow ", ""]), { include: ["vet"], exclude: ["widow"] });
});

test("Meta's best ad from 30–40 days ago is matched to its Drive video", async () => {
  folders.FOLDER_VET_0001 = [
    { id: "f1", name: "VET PLUS Hook A.mp4", mimeType: "video/mp4", createdTime: ago(60) },
    { id: "f2", name: "VET PLUS Porch B.mp4", mimeType: "video/mp4", createdTime: ago(35) },
  ];
  metaRows = [
    { campaign_name: "VET PLUS", adset_name: "Broad", ad_name: "VET PLUS Porch B", spend: "100", actions: [{ action_type: "lead", value: "2" }] },
    { campaign_name: "VET PLUS", adset_name: "Broad", ad_name: "VET PLUS Hook A", spend: "200", actions: [{ action_type: "lead", value: "8" }] },
    { campaign_name: "VET Widows", adset_name: "Broad", ad_name: "VET widow Hook A", spend: "300", actions: [{ action_type: "lead", value: "20" }] },
  ];
  const pick = await rotation.pickAdForSample(vet, { now: NOW });
  assert.equal(pick.fileId, "f1");
  assert.equal(pick.reason, "meta");
  assert.match(pick.detail, /8 leads/);
  assert.equal(metaCalls, 1);
});

test("without a Meta match, the Drive video from 30–40 days ago is used", async () => {
  folders.FOLDER_VET_0001 = [
    { id: "new", name: "a.mp4", mimeType: "video/mp4", createdTime: ago(5) },
    { id: "win", name: "b.mp4", mimeType: "video/mp4", createdTime: ago(33) },
    { id: "old", name: "c.mp4", mimeType: "video/mp4", createdTime: ago(90) },
  ];
  const pick = await rotation.pickAdForSample(vet, { now: NOW });
  assert.equal(pick.fileId, "win");
  assert.equal(pick.reason, "drive-date");
});

test("nothing in the window → newest older one; nothing old enough → Loom", async () => {
  folders.FOLDER_VET_0001 = [
    { id: "new", name: "a.mp4", mimeType: "video/mp4", createdTime: ago(5) },
    { id: "old", name: "c.mp4", mimeType: "video/mp4", createdTime: ago(90) },
  ];
  assert.equal((await rotation.pickAdForSample(vet, { now: NOW })).fileId, "old");
  folders.FOLDER_VET_0001 = [{ id: "new", name: "a.mp4", mimeType: "video/mp4", createdTime: ago(5) }];
  assert.equal((await rotation.pickAdForSample(vet, { now: NOW })).none, true);
});

test("rotateAll stores picks, applyPicks overlays them, errors keep last month's", async () => {
  folders.FOLDER_VET_0001 = [{ id: "win", name: "b.mp4", mimeType: "video/mp4", createdTime: ago(33) }];
  const trucker = { name: "Trucker", vertical: "Truckers", driveFolderId: "MISSING_FOLDER_1", loomId: "45dfa883b17a4ea2abf42e217d2145cf" };
  const results = await rotation.rotateAll([vet, trucker], { now: NOW });
  assert.equal(results[0].pick.fileId, "win");
  assert.match(results[1].error, /not shared with mimi@test/);
  assert.match(rotation.rotationSummary(results), /VET PLUS\*\* → b\.mp4/);

  const [v, t] = rotation.applyPicks([vet, trucker]);
  assert.equal(v.driveFile.id, "win");
  assert.equal(t.driveFile, undefined);
  // Folder changed in the sheet → old pick no longer applies.
  assert.equal(rotation.applyPicks([{ ...vet, driveFolderId: "OTHER_FOLDER_1" }])[0].driveFile, undefined);
  assert.ok(rotation.lastRotation().lastRunAt);
});

test("the preview plays the Drive video, streamed only while the window is open", async () => {
  const sample = { ...vet, campaign: "", driveFile: { id: "win", name: "b.mp4", mimeType: "video/mp4" } };
  const { token } = links.createPreviewLink(sample, { requestedBy: "test" });

  const call = async (method, headers = {}) => {
    const out = { status: 0, headers: {}, body: "" };
    const res = {
      headersSent: false,
      writeHead(s, h) { out.status = s; out.headers = h ?? {}; this.headersSent = true; },
      write(chunk) { out.body += Buffer.from(chunk).toString(); return true; },
      end(chunk) { if (chunk) out.body += String(chunk); },
      once() {},
    };
    await page.serveVideo({ method, headers, on() {} }, res, token);
    return out;
  };

  assert.equal((await call("GET")).status, 410, "not before Watch");
  links.visitLink(token);
  const got = await call("GET", { range: "bytes=0-" });
  assert.equal(got.status, 206);
  assert.equal(got.body, "VIDEO");
  assert.equal(got.headers["Content-Range"], "bytes 0-4/5");

  let html = "";
  page.servePreview({ method: "GET" }, { writeHead() {}, end(h) { html = h; } }, token);
  assert.match(html, new RegExp(`<video src="/p/${token}/video"`));
  assert.doesNotMatch(html, /loom\.com\/embed/);

  links.visitLink(token, Date.now()); // still fine within the window
  const later = Date.now() + 10 * 60 * 1000;
  const realNow = Date.now;
  Date.now = () => later;
  try {
    assert.equal((await call("GET")).status, 410, "after the window");
  } finally {
    Date.now = realNow;
  }
});
