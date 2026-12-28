import { connectMqtt, DEFAULT_URLS } from "./mqtt.js";
import { fetchPresentKey, verifyStateMessage } from "./verify.js";

const CHANNEL = "lw-presentation";
const STATE_KEY = "lw-presentation-live";
const MQTT_TOPIC = "lwchurch/jtuakalau12/present";
const MQTT_URLS = DEFAULT_URLS;

export const IDLE_STATE = {
  mode: "logo",
  kind: "logo",
  kicker: "Living Water Church",
  title: "Welcome",
  lines: [],
  footer: "",
  slideIndex: 0,
  slideCount: 0,
};

function randomId(role) {
  const suffix = Math.random().toString(16).slice(2, 10);
  return `lw${role === "operator" ? "o" : "p"}${suffix}`;
}

export function createSync(role) {
  const channel = "BroadcastChannel" in window ? new BroadcastChannel(CHANNEL) : null;
  const listeners = new Set();
  const statusListeners = new Set();
  let lastTs = 0;
  let presentKey = null;
  let keyPromise = null;

  function emit(message) {
    for (const listener of listeners) {
      listener(message);
    }
  }

  function emitStatus(status) {
    for (const listener of statusListeners) {
      listener(status);
    }
  }

  function loadKey() {
    if (presentKey || keyPromise) {
      return keyPromise;
    }
    keyPromise = fetchPresentKey()
      .then((key) => {
        presentKey = key;
        return key;
      })
      .catch(() => {
        keyPromise = null;
        return null;
      });
    return keyPromise;
  }

  async function acceptSigned(raw) {
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    if (!message || typeof message !== "object") {
      return;
    }
    const key = presentKey || (await loadKey());
    if (!key) {
      return;
    }
    if (!(await verifyStateMessage(message, key))) {
      return;
    }
    if (typeof message.ts === "number") {
      if (message.ts < lastTs) {
        return;
      }
      lastTs = message.ts;
    }
    emit(message);
  }

  if (channel) {
    channel.addEventListener("message", (event) => emit(event.data));
  }

  window.addEventListener("storage", (event) => {
    if (event.key === STATE_KEY && event.newValue) {
      try {
        emit({ type: "state", state: JSON.parse(event.newValue) });
      } catch {
        /* ignore bad payloads */
      }
    }
  });

  const mqtt = connectMqtt({
    urls: MQTT_URLS,
    topic: MQTT_TOPIC,
    clientId: randomId(role),
    onMessage: (raw) => {
      acceptSigned(raw);
    },
    onStatus: emitStatus,
  });

  loadKey();

  return {
    role,
    publish(state) {
      const ts = Date.now();
      lastTs = ts;
      const message = { type: "state", state, ts };
      localStorage.setItem(STATE_KEY, JSON.stringify(state));
      channel?.postMessage(message);
      if (role !== "operator") {
        return Promise.resolve();
      }
      return fetch("/api/live", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ state }),
      }).then((response) => {
        if (response.status === 401) {
          window.location.href = "/login.html";
        }
      });
    },
    hello() {
      const message = { type: "hello", role, ts: Date.now() };
      channel?.postMessage(message);
    },
    onMessage(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onStatus(listener) {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    readState() {
      try {
        const raw = localStorage.getItem(STATE_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    },
    close() {
      mqtt.close();
    },
  };
}
