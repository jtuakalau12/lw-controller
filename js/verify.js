const encoder = new TextEncoder();

function b64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function signedPayload(ts, state) {
  return encoder.encode(`v1|${ts}|${JSON.stringify(state)}`);
}

export async function importPresentKey(spkiB64) {
  return crypto.subtle.importKey(
    "spki",
    b64ToBytes(spkiB64),
    { name: "Ed25519" },
    false,
    ["verify"]
  );
}

export async function verifyStateMessage(message, key) {
  if (
    !message ||
    message.type !== "state" ||
    typeof message.ts !== "number" ||
    typeof message.sig !== "string" ||
    !message.state
  ) {
    return false;
  }
  try {
    return await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      b64ToBytes(message.sig),
      signedPayload(message.ts, message.state)
    );
  } catch {
    return false;
  }
}

export async function fetchPresentKey(url = "/api/present-key") {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("present key unavailable");
  }
  const payload = await response.json();
  if (payload?.alg !== "Ed25519" || typeof payload.spki !== "string") {
    throw new Error("present key invalid");
  }
  return importPresentKey(payload.spki);
}
