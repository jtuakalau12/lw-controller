import { handleRequest } from "../../../lib/app.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request) {
  return handleRequest(request);
}

export function POST(request) {
  return handleRequest(request);
}

export function HEAD(request) {
  return handleRequest(request);
}
