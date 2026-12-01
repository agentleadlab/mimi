import crypto from "node:crypto";
import { config } from "../config.js";

// Read-only Google Drive access through a service account. The team shares each
// ad folder with the service account's email as Viewer; nothing else is reachable.

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://www.googleapis.com/drive/v3";
const SCOPE = "https://www.googleapis.com/auth/drive.readonly";

let token = null; // { value, expiresAt }

function serviceAccount() {
  const raw = config.googleServiceAccountJson?.trim();
  if (!raw) return null;
  try {
    const json = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
    return json.client_email && json.private_key ? json : null;
  } catch {
    return null;
  }
}

export const driveConfigured = () => Boolean(serviceAccount());
export const serviceAccountEmail = () => serviceAccount()?.client_email ?? null;

const b64url = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");

async function accessToken() {
  if (token && Date.now() < token.expiresAt - 60_000) return token.value;
  const sa = serviceAccount();
  if (!sa) throw new Error("Google Drive isn't set up (GOOGLE_SERVICE_ACCOUNT_JSON is missing or invalid).");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url({ alg: "RS256", typ: "JWT" })}.${b64url({ iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 })}`;
  const signature = crypto.createSign("RSA-SHA256").update(unsigned).sign(sa.private_key, "base64url");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) throw new Error(`Google sign-in failed: ${json.error_description ?? json.error ?? res.status}`);
  token = { value: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return token.value;
}

/** Folder ID from a Drive folder link (or a bare ID). */
export function driveFolderId(link) {
  const s = String(link ?? "").trim();
  if (!s) return null;
  const m = s.match(/\/folders\/([A-Za-z0-9_-]{10,})/) ?? s.match(/[?&]id=([A-Za-z0-9_-]{10,})/) ?? s.match(/^([A-Za-z0-9_-]{20,})$/);
  return m ? m[1] : null;
}

/** Video files directly inside a folder: [{ id, name, mimeType, createdTime, modifiedTime, size }]. */
export async function listFolderVideos(folderId) {
  const files = [];
  let pageToken;
  do {
    const url = new URL(`${API}/files`);
    url.searchParams.set("q", `'${folderId}' in parents and trashed = false and mimeType contains 'video/'`);
    url.searchParams.set("fields", "nextPageToken, files(id, name, mimeType, createdTime, modifiedTime, size)");
    url.searchParams.set("pageSize", "200");
    url.searchParams.set("supportsAllDrives", "true");
    url.searchParams.set("includeItemsFromAllDrives", "true");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${await accessToken()}` } });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const why = json.error?.message ?? res.status;
      throw new Error(res.status === 404 ? `Drive folder not found or not shared with ${serviceAccountEmail()}` : `Drive error: ${why}`);
    }
    files.push(...(json.files ?? []));
    pageToken = json.nextPageToken;
  } while (pageToken);
  return files;
}

/** Stream a file's bytes (passes a Range header through for video seeking). Returns the fetch Response. */
export async function fetchFile(fileId, range) {
  return fetch(`${API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${await accessToken()}`, ...(range && { Range: range }) },
  });
}

export const _resetDriveToken = () => (token = null);
