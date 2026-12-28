import {
  createPrivateKey,
  createPublicKey,
  hkdfSync,
  sign as nodeSign,
} from "node:crypto";
import { operatorPassword } from "./auth.js";

const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

let cached = null;

function keys() {
  const password = operatorPassword();
  if (!password) {
    return null;
  }
  if (cached && cached.password === password) {
    return cached;
  }
  const seed = Buffer.from(hkdfSync("sha256", password, "lwchurch-present", "ed25519-seed", 32));
  const pkcs8 = Buffer.concat([PKCS8_PREFIX, seed]);
  const privateKey = createPrivateKey({ key: pkcs8, format: "der", type: "pkcs8" });
  const publicKey = createPublicKey(privateKey);
  const spkiDer = publicKey.export({ type: "spki", format: "der" });
  cached = {
    password,
    privateKey,
    spkiB64: spkiDer.toString("base64"),
  };
  return cached;
}

export function presentKeyPayload() {
  const pair = keys();
  if (!pair) {
    return null;
  }
  return { alg: "Ed25519", spki: pair.spkiB64 };
}

export function signedStateMessage(state) {
  const pair = keys();
  if (!pair) {
    throw new Error("signing key unavailable");
  }
  const ts = Date.now();
  const payload = Buffer.from(`v1|${ts}|${JSON.stringify(state)}`, "utf8");
  const sig = nodeSign(null, payload, pair.privateKey).toString("base64");
  return { type: "state", ts, state, sig };
}
