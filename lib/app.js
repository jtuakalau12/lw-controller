import { readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import {
  createSessionValue,
  hasSession,
  operatorPassword,
  passwordConfigured,
  passwordsMatch,
  sameOriginWrite,
  sessionCookieHeader,
} from "./auth.js";
import { publishLiveMessage } from "./mqtt-live.js";
import { CONTENT, CONTENT_JS, ROOT } from "./paths.js";
import { tooManyAttempts } from "./rate-limit.js";
import { presentKeyPayload, signedStateMessage } from "./sign.js";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
};

const PUBLIC_FILES = new Set([
  "/present.html",
  "/og.jpg",
  "/favicon.ico",
]);

const PUBLIC_DIRS = ["/js/", "/css/", "/assets/", "/data/"];

const operatorHtml = readFileSync(join(CONTENT, "operator.html"), "utf8");
const loginHtml = readFileSync(join(CONTENT, "login.html"), "utf8");

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
      ...headers,
    },
  });
}

function redirect(location, headers = {}) {
  return new Response(null, {
    status: 302,
    headers: { location, "cache-control": "private, no-store", ...headers },
  });
}

function clientKey(request) {
  const forwarded = request.headers.get("x-forwarded-for") || "";
  return forwarded.split(",")[0].trim() || request.headers.get("x-real-ip") || "local";
}

function isSafeState(state) {
  if (!state || typeof state !== "object" || Array.isArray(state)) {
    return false;
  }
  const mode = state.mode;
  if (!["logo", "blank", "black", "live"].includes(mode)) {
    return false;
  }
  if (state.lines && !Array.isArray(state.lines)) {
    return false;
  }
  return true;
}

function wantsHtml(request) {
  const accept = request.headers.get("accept") || "";
  return accept.includes("text/html") || accept === "" || accept.includes("*/*");
}

function sendOperator() {
  return new Response(operatorHtml, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
    },
  });
}

function sendLogin() {
  return new Response(loginHtml, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
    },
  });
}

function fileResponse(absPath) {
  const body = readFileSync(absPath);
  const type = MIME[extname(absPath).toLowerCase()] || "application/octet-stream";
  const cache =
    extname(absPath) === ".html"
      ? "no-store"
      : "public, max-age=300";
  return new Response(body, {
    headers: { "content-type": type, "cache-control": cache },
  });
}

function publicFilePath(pathname) {
  if (pathname.includes("\0")) {
    return null;
  }
  const relative = normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, "");
  if (!PUBLIC_FILES.has(relative) && !PUBLIC_DIRS.some((dir) => relative.startsWith(dir))) {
    return null;
  }
  if (relative.startsWith("/js/operator") || relative.startsWith("/content/")) {
    return null;
  }
  const abs = resolve(join(ROOT, relative.slice(1)));
  const root = ROOT.endsWith(sep) ? ROOT : ROOT + sep;
  if (abs !== ROOT && !abs.startsWith(root)) {
    return null;
  }
  try {
    const stat = statSync(abs);
    if (!stat.isFile()) {
      return null;
    }
  } catch {
    return null;
  }
  return abs;
}

function operatorJsPath(pathname) {
  const prefix = "/operator/js/";
  if (!pathname.startsWith(prefix)) {
    return null;
  }
  const file = pathname.slice(prefix.length);
  if (!file || file.includes("..") || file.includes("/") || file.includes("\\") || !file.endsWith(".js")) {
    return null;
  }
  const abs = resolve(join(CONTENT_JS, file));
  const dir = CONTENT_JS.endsWith(sep) ? CONTENT_JS : CONTENT_JS + sep;
  if (!abs.startsWith(dir)) {
    return null;
  }
  try {
    if (!statSync(abs).isFile()) {
      return null;
    }
  } catch {
    return null;
  }
  return abs;
}

async function handleLogin(request) {
  if (!sameOriginWrite(request)) {
    return json(403, { error: "forbidden" });
  }
  if (!passwordConfigured()) {
    return json(503, { error: "Operator password is not set." });
  }
  if (tooManyAttempts(`login:${clientKey(request)}`)) {
    return json(429, { error: "Too many attempts. Try again in a minute." });
  }
  const contentType = request.headers.get("content-type") || "";
  let password = "";
  if (contentType.includes("application/json")) {
    const body = await request.json().catch(() => null);
    password = body?.password || "";
  } else {
    const form = await request.formData();
    password = String(form.get("password") || "");
  }
  if (!passwordsMatch(password)) {
    if (wantsHtml(request) && !contentType.includes("application/json")) {
      return redirect("/login.html?error=1");
    }
    return json(401, { error: "Wrong password." });
  }
  const cookie = sessionCookieHeader(request, createSessionValue());
  if (wantsHtml(request) && !contentType.includes("application/json")) {
    return redirect("/", { "set-cookie": cookie });
  }
  return json(200, { ok: true }, { "set-cookie": cookie });
}

async function handleLogout(request) {
  if (request.method === "POST" && !sameOriginWrite(request)) {
    return json(403, { error: "forbidden" });
  }
  const cookie = sessionCookieHeader(request, "", { clear: true });
  if (request.method === "GET" || wantsHtml(request)) {
    return redirect("/login.html", { "set-cookie": cookie });
  }
  return json(200, { ok: true }, { "set-cookie": cookie });
}

async function handleLive(request) {
  if (!sameOriginWrite(request)) {
    return json(403, { error: "forbidden" });
  }
  if (!hasSession(request)) {
    return json(401, { error: "login required" });
  }
  if (!operatorPassword()) {
    return json(503, { error: "Operator password is not set." });
  }
  const body = await request.json().catch(() => null);
  if (!isSafeState(body?.state)) {
    return json(400, { error: "invalid state" });
  }
  const message = signedStateMessage(body.state);
  publishLiveMessage(message, { retain: true });
  return json(200, { ok: true });
}

export async function handleRequest(request) {
  const url = new URL(request.url);
  const path = url.pathname === "" ? "/" : url.pathname;

  if (path === "/api/login" && request.method === "POST") {
    return handleLogin(request);
  }
  if (path === "/api/logout" && (request.method === "POST" || request.method === "GET")) {
    return handleLogout(request);
  }
  if (path === "/api/live" && request.method === "POST") {
    return handleLive(request);
  }
  if (path === "/api/present-key" && request.method === "GET") {
    const payload = presentKeyPayload();
    if (!payload) {
      return json(503, { error: "Operator password is not set." });
    }
    return json(200, payload, { "cache-control": "public, max-age=60" });
  }

  if (path === "/login.html" && (request.method === "GET" || request.method === "HEAD")) {
    return sendLogin();
  }

  if (
    (path === "/" || path === "/index.html" || path === "/api/console") &&
    (request.method === "GET" || request.method === "HEAD")
  ) {
    if (!hasSession(request)) {
      return redirect("/login.html");
    }
    return sendOperator();
  }

  if (path.startsWith("/operator/js/") && (request.method === "GET" || request.method === "HEAD")) {
    if (!hasSession(request)) {
      return new Response("login required", { status: 401, headers: { "cache-control": "private, no-store" } });
    }
    const abs = operatorJsPath(path);
    if (!abs) {
      return new Response("Not found", { status: 404 });
    }
    return fileResponse(abs);
  }

  if (request.method === "GET" || request.method === "HEAD") {
    const abs = publicFilePath(path);
    if (abs) {
      return fileResponse(abs);
    }
  }

  return new Response("Not found", { status: 404 });
}
