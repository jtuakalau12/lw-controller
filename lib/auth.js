import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./paths.js";

const COOKIE = "lw_operator";
const SESSION_HOURS = 12;
const LOCAL_PASSWORD_FILE = join(ROOT, ".local-admin-password");

let localPassword;

export function cookieName() {
  return COOKIE;
}

export function operatorPassword() {
  if (process.env.ADMIN_PASSWORD) {
    return process.env.ADMIN_PASSWORD;
  }
  if (process.env.NODE_ENV === "production") {
    return "";
  }
  if (localPassword) {
    return localPassword;
  }
  if (existsSync(LOCAL_PASSWORD_FILE)) {
    localPassword = readFileSync(LOCAL_PASSWORD_FILE, "utf8").trim();
    return localPassword;
  }
  const generated = randomBytes(18).toString("base64url");
  writeFileSync(LOCAL_PASSWORD_FILE, `${generated}\n`, { mode: 0o600 });
  console.log("Wrote a local operator password to .local-admin-password (gitignored).");
  localPassword = generated;
  return localPassword;
}

export function passwordConfigured() {
  return Boolean(operatorPassword());
}

function sessionSecret() {
  return createHash("sha256")
    .update(`lwchurch-session|${operatorPassword()}`)
    .digest();
}

function hexEqual(a, b) {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  if (left.length !== right.length || left.length === 0) {
    return false;
  }
  return timingSafeEqual(left, right);
}

export function passwordsMatch(given) {
  const expected = operatorPassword();
  if (!expected || typeof given !== "string") {
    return false;
  }
  const left = createHash("sha256").update(given, "utf8").digest();
  const right = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(left, right);
}

export function createSessionValue() {
  const exp = Math.floor(Date.now() / 1000) + SESSION_HOURS * 3600;
  const hmac = createHmac("sha256", sessionSecret()).update(`v1|${exp}`).digest("hex");
  return `${exp}.${hmac}`;
}

export function sessionValueOk(value) {
  if (!value || typeof value !== "string" || !operatorPassword()) {
    return false;
  }
  const dot = value.indexOf(".");
  if (dot < 1) {
    return false;
  }
  const exp = Number(value.slice(0, dot));
  const hmac = value.slice(dot + 1);
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) {
    return false;
  }
  const expected = createHmac("sha256", sessionSecret()).update(`v1|${exp}`).digest("hex");
  return hexEqual(hmac, expected);
}

export function readSessionCookie(request) {
  const header = request.headers.get("cookie") || "";
  const parts = header.split(/;\s*/);
  const prefix = `${COOKIE}=`;
  for (const part of parts) {
    if (part.startsWith(prefix)) {
      return decodeURIComponent(part.slice(prefix.length));
    }
  }
  return "";
}

export function hasSession(request) {
  return sessionValueOk(readSessionCookie(request));
}

export function isHttps(request) {
  const url = new URL(request.url);
  if (url.protocol === "https:") {
    return true;
  }
  const forwarded = request.headers.get("x-forwarded-proto") || "";
  return forwarded.split(",")[0].trim() === "https";
}

export function sessionCookieHeader(request, value, { clear = false } = {}) {
  const attrs = [
    `${COOKIE}=${clear ? "" : encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (clear) {
    attrs.push("Max-Age=0");
  } else {
    attrs.push(`Max-Age=${SESSION_HOURS * 3600}`);
  }
  if (isHttps(request)) {
    attrs.push("Secure");
  }
  return attrs.join("; ");
}

export function sameOriginWrite(request) {
  const site = (request.headers.get("sec-fetch-site") || "").toLowerCase();
  if (site === "same-origin" || site === "none") {
    return true;
  }
  if (site) {
    return false;
  }
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") {
    return false;
  }
  return origin === new URL(request.url).origin;
}
