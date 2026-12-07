import { config } from "../config.js";
import { describeMetaError, graph, metaConfigured } from "./api.js";

// Meta's ad account `account_status` codes.
const ACCOUNT_STATUS = {
  1: "active",
  2: "disabled",
  3: "unsettled (payment issue)",
  7: "pending risk review",
  8: "pending settlement",
  9: "in grace period",
  100: "pending closure",
  101: "closed",
  201: "any active",
  202: "any closed",
};

/**
 * Live check of Mimi's own Meta connection: token validity, then read access to
 * each configured ad account. Never throws; returns `{ ok, configured, token, accounts }`.
 */
export async function checkMetaHealth() {
  if (!metaConfigured()) {
    const missing = [!config.metaAccessToken && "META_ACCESS_TOKEN", !config.metaAdAccountIds.length && "META_AD_ACCOUNT_IDS"].filter(Boolean);
    return { ok: false, configured: false, missing, accounts: [] };
  }

  const result = { ok: true, configured: true, token: { ok: true }, accounts: [] };

  try {
    const me = await graph("/me", { fields: "id,name" });
    result.token.name = me.name;
  } catch (err) {
    result.ok = false;
    result.token = { ok: false, error: describeMetaError(err) };
  }

  // Best-effort: expiry and scopes. Not every token may inspect itself.
  if (result.token.ok) {
    try {
      const { data } = await graph("/debug_token", { input_token: config.metaAccessToken });
      if (data) {
        result.token.expiresAt = data.expires_at ? new Date(data.expires_at * 1000).toISOString() : null; // 0 = never expires
        result.token.scopes = data.scopes ?? [];
        if (data.is_valid === false) {
          result.ok = false;
          result.token = { ok: false, error: "Meta says this token is no longer valid. Generate a new system user token and update META_ACCESS_TOKEN in Railway." };
        } else if (data.scopes && !data.scopes.includes("ads_read")) {
          result.ok = false;
          result.token.error = "The token is missing the ads_read permission.";
        }
      }
    } catch {
      /* optional */
    }
  }

  for (const id of config.metaAdAccountIds) {
    try {
      const a = await graph(`/${id}`, { fields: "name,account_status,currency,timezone_name" });
      const status = ACCOUNT_STATUS[a.account_status] ?? `status ${a.account_status}`;
      const healthy = a.account_status === 1;
      if (!healthy) result.ok = false;
      result.accounts.push({ id, ok: true, name: a.name, status, healthy, currency: a.currency, timezone: a.timezone_name });
    } catch (err) {
      result.ok = false;
      result.accounts.push({ id, ok: false, error: describeMetaError(err) });
    }
  }
  return result;
}
