import { getLiveImage, setLiveImage } from "./cache.js";
import { connectMqtt, DEFAULT_URLS } from "./mqtt.js";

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
  image: "",
  hasImage: false,
  slideIndex: 0,
  slideCount: 0,
};

export function remoteLiveState(state) {
  const image = String(state?.image || "");
  return {
    ...state,
    image: "",
    hasImage: Boolean(image || state?.hasImage),
  };
}

export function mergeLiveState(incoming, previous) {
  if (!incoming || typeof incoming !== "object") {
    return incoming;
  }
  if (incoming.image) {
    return incoming;
  }
  if (incoming.hasImage && previous?.image) {
    return { ...incoming, image: previous.image };
  }
  return incoming;
}

function randomId(role) {
  const suffix = Math.random().toString(16).slice(2, 10);
  return `lw${role === "operator" ? "o" : "p"}${suffix}`;
}

export function createSync(role) {
  const channel = "BroadcastChannel" in window ? new BroadcastChannel(CHANNEL) : null;
  const listeners = new Set();
  const statusListeners = new Set();
  let lastTs = 0;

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

  function acceptRemote(raw) {
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    if (!message || typeof message !== "object") {
      return;
    }
    if (message.type === "state" && typeof message.ts === "number") {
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
    onMessage: acceptRemote,
    onStatus: emitStatus,
  });

  return {
    role,
    publish(state) {
      const ts = Date.now();
      lastTs = ts;
      const localState = {
        ...state,
        hasImage: Boolean(state?.image || state?.hasImage),
      };
      const remoteState = remoteLiveState(localState);
      const localMessage = { type: "state", state: localState, ts };
      const remoteMessage = { type: "state", state: remoteState, ts };
      setLiveImage(localState.image || "").catch(() => {});
      try {
        localStorage.setItem(STATE_KEY, JSON.stringify(remoteState));
      } catch {
        /* quota: still send live over the channel */
      }
      channel?.postMessage(localMessage);
      mqtt.publish(JSON.stringify(remoteMessage), { retain: true });
    },
    hello() {
      const message = { type: "hello", role, ts: Date.now() };
      channel?.postMessage(message);
      mqtt.publish(JSON.stringify(message), { retain: false });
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
    async readLiveImage() {
      try {
        return await getLiveImage();
      } catch {
        return "";
      }
    },
  };
}
