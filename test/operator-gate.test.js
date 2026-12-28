import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { after, before, test } from "node:test";
import { importPresentKey, verifyStateMessage } from "../js/verify.js";
import { lastPublishedMessage } from "../lib/mqtt-live.js";
import { presentKeyPayload, signedStateMessage } from "../lib/sign.js";

process.env.NODE_ENV = "test";
process.env.ADMIN_PASSWORD = "unit-test-operator-password";

const { handleRequest } = await import("../lib/app.js");

const origin = "http://127.0.0.1";

function req(path, { method = "GET", headers = {}, body } = {}) {
  return new Request(`${origin}${path}`, {
    method,
    headers: {
      origin,
      "sec-fetch-site": "same-origin",
      ...headers,
    },
    body,
  });
}

async function login() {
  const response = await handleRequest(
    req("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ password: process.env.ADMIN_PASSWORD }),
    })
  );
  const cookie = response.headers.get("set-cookie");
  assert.equal(response.status, 200);
  assert.match(cookie, /lw_operator=/);
  return cookie.split(";", 1)[0];
}

before(() => {
  process.env.ADMIN_PASSWORD = "unit-test-operator-password";
  process.env.NODE_ENV = "test";
});

after(() => {
  delete process.env.ADMIN_PASSWORD;
});

test("unauthenticated operator redirects to login", async () => {
  const response = await handleRequest(req("/"));
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "/login.html");
  const html = await response.text();
  assert.doesNotMatch(html, /Service order/);
});

test("unauthenticated operator JavaScript is withheld", async () => {
  const response = await handleRequest(req("/operator/js/operator.js"));
  assert.equal(response.status, 401);
  const body = await response.text();
  assert.doesNotMatch(body, /createSync/);
});

test("login page explains forgotten password has no email reset", async () => {
  const response = await handleRequest(req("/login.html"));
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Forgot the password\?/);
  assert.match(html, /no email reset/);
  assert.match(html, /ADMIN_PASSWORD/);
});

test("projector stays public without login", async () => {
  const page = await handleRequest(req("/present.html"));
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /present\.js/);
  const script = await handleRequest(req("/js/present.js"));
  assert.equal(script.status, 200);
});

test("wrong password is rejected", async () => {
  const response = await handleRequest(
    req("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ password: "not-the-password" }),
    })
  );
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("set-cookie"), null);
});

test("login cookie can open the operator", async () => {
  const cookie = await login();
  const response = await handleRequest(req("/", { headers: { cookie } }));
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Service order/);
  const js = await handleRequest(req("/operator/js/operator.js", { headers: { cookie } }));
  assert.equal(js.status, 200);
  assert.match(await js.text(), /createSync/);
});

test("live publish requires login", async () => {
  const response = await handleRequest(
    req("/api/live", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state: { mode: "logo" } }),
    })
  );
  assert.equal(response.status, 401);
});

test("signed live messages verify and unsigned MQTT payloads do not", async () => {
  const cookie = await login();
  const state = {
    mode: "live",
    kind: "song",
    kicker: "Song",
    title: "Doxology",
    lines: ["Praise God"],
    footer: "",
    slideIndex: 0,
    slideCount: 1,
  };
  const response = await handleRequest(
    req("/api/live", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ state }),
    })
  );
  assert.equal(response.status, 200);
  const published = lastPublishedMessage();
  assert.equal(published.type, "state");
  const keyJson = presentKeyPayload();
  const key = await importPresentKey(keyJson.spki);
  assert.equal(await verifyStateMessage(published, key), true);

  const forged = { type: "state", ts: Date.now(), state, sig: "AAAA" };
  assert.equal(await verifyStateMessage(forged, key), false);

  const unsigned = { type: "state", ts: Date.now(), state };
  assert.equal(await verifyStateMessage(unsigned, key), false);

  const hmacForged = signedStateMessage(state);
  hmacForged.sig = createHmac("sha256", "guess").update("nope").digest("base64");
  assert.equal(await verifyStateMessage(hmacForged, key), false);
});
