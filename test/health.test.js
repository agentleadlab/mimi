import { test, before, after } from "node:test";
import assert from "node:assert/strict";

let checkMetaHealth;
const realFetch = globalThis.fetch;
let routes = {};

before(async () => {
  process.env.META_ACCESS_TOKEN = "tok";
  process.env.META_AD_ACCOUNT_IDS = "123,456";
  globalThis.fetch = async (url) => {
    const path = new URL(String(url)).pathname.replace(/^\/v[\d.]+/, "");
    const h = routes[path];
    if (!h) return new Response(JSON.stringify({ error: { message: "nope", code: 100 } }), { status: 400 });
    const r = h();
    return new Response(JSON.stringify(r), { status: r.error ? 400 : 200 });
  };
  ({ checkMetaHealth } = await import("../src/meta/health.js"));
});
after(() => (globalThis.fetch = realFetch));

test("healthy token and accounts", async () => {
  routes = {
    "/me": () => ({ id: "1", name: "Mimi SU" }),
    "/debug_token": () => ({ data: { is_valid: true, expires_at: 0, scopes: ["ads_read"] } }),
    "/act_123": () => ({ name: "A", account_status: 1, currency: "USD", timezone_name: "UTC" }),
    "/act_456": () => ({ name: "B", account_status: 1, currency: "USD", timezone_name: "UTC" }),
  };
  const h = await checkMetaHealth();
  assert.equal(h.ok, true);
  assert.equal(h.token.expiresAt, null);
  assert.equal(h.accounts.length, 2);
});

test("revoked token is reported, not thrown", async () => {
  routes = { "/me": () => ({ error: { message: "bad", code: 190 } }) };
  const h = await checkMetaHealth();
  assert.equal(h.ok, false);
  assert.match(h.token.error, /expired or revoked/);
});

test("unassigned or disabled accounts flag the check", async () => {
  routes = {
    "/me": () => ({ id: "1", name: "x" }),
    "/act_123": () => ({ name: "A", account_status: 2, currency: "USD", timezone_name: "UTC" }),
    "/act_456": () => ({ error: { message: "no", code: 200 } }),
  };
  const h = await checkMetaHealth();
  assert.equal(h.ok, false);
  assert.equal(h.accounts[0].healthy, false);
  assert.equal(h.accounts[1].ok, false);
});
