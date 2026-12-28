import { createServer } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { handleRequest } from "./lib/app.js";

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "127.0.0.1";

function headersFromNode(req) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) {
      continue;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        headers.append(name, item);
      }
    } else {
      headers.set(name, value);
    }
  }
  return headers;
}

async function toWebRequest(req) {
  const host = req.headers.host || `${HOST}:${PORT}`;
  const proto = req.headers["x-forwarded-proto"] || "http";
  const url = `${proto}://${host}${req.url}`;
  const method = req.method || "GET";
  const headers = headersFromNode(req);
  if (method === "GET" || method === "HEAD") {
    return new Request(url, { method, headers });
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  return new Request(url, { method, headers, body });
}

async function writeResponse(res, response) {
  const headers = {};
  for (const [name, value] of response.headers.entries()) {
    if (name === "set-cookie") {
      continue;
    }
    headers[name] = value;
  }
  const cookies = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [];
  res.writeHead(response.status, {
    ...headers,
    ...(cookies.length ? { "set-cookie": cookies } : {}),
  });
  if (response.body) {
    const buf = Buffer.from(await response.arrayBuffer());
    res.end(buf);
  } else {
    res.end();
  }
}

export const server = createServer(async (req, res) => {
  try {
    const request = await toWebRequest(req);
    const response = await handleRequest(request);
    await writeResponse(res, response);
  } catch (error) {
    console.error(error);
    res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    res.end("Server error");
  }
});

const startedDirectly =
  process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (startedDirectly) {
  server.listen(PORT, HOST, () => {
    console.log(`Living Water operator at http://${HOST}:${PORT}/`);
    console.log(`Projector (public) at http://${HOST}:${PORT}/present.html`);
  });
}
