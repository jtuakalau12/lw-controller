const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const DEFAULT_URLS = [
  "wss://broker.hivemq.com:8884/mqtt",
  "wss://broker.emqx.io:8084/mqtt",
];

function encodeRemainingLength(n) {
  const bytes = [];
  do {
    let encoded = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) {
      encoded |= 128;
    }
    bytes.push(encoded);
  } while (n > 0);
  return bytes;
}

function decodeRemainingLength(bytes, start) {
  let multiplier = 1;
  let value = 0;
  let i = start;
  for (let step = 0; step < 4; step += 1) {
    if (i >= bytes.length) {
      return null;
    }
    const encoded = bytes[i];
    i += 1;
    value += (encoded & 127) * multiplier;
    if ((encoded & 128) === 0) {
      return { value, next: i };
    }
    multiplier *= 128;
  }
  return null;
}

function mqttString(value) {
  const body = encoder.encode(value);
  const header = new Uint8Array(2 + body.length);
  header[0] = (body.length >> 8) & 0xff;
  header[1] = body.length & 0xff;
  header.set(body, 2);
  return header;
}

function concat(parts) {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function packet(typeFlags, variable) {
  return concat([new Uint8Array([typeFlags, ...encodeRemainingLength(variable.length)]), variable]);
}

function connectPacket(clientId) {
  const protocol = mqttString("MQTT");
  const preamble = new Uint8Array([4, 2, 0, 30]);
  const id = mqttString(clientId);
  return packet(0x10, concat([protocol, preamble, id]));
}

function subscribePacket(id, topic) {
  return packet(0x82, concat([new Uint8Array([(id >> 8) & 0xff, id & 0xff]), mqttString(topic), new Uint8Array([0])]));
}

function publishPacket(topic, message, retain) {
  const flags = 0x30 | (retain ? 1 : 0);
  return packet(flags, concat([mqttString(topic), encoder.encode(message)]));
}

function toBytes(data) {
  if (data instanceof Uint8Array) {
    return data;
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return new Uint8Array();
}

function parsePublish(firstByte, payload) {
  if (payload.length < 2) {
    return null;
  }
  const qos = (firstByte >> 1) & 3;
  const topicLen = (payload[0] << 8) | payload[1];
  if (payload.length < 2 + topicLen) {
    return null;
  }
  let offset = 2 + topicLen;
  if (qos > 0) {
    offset += 2;
  }
  return decoder.decode(payload.subarray(offset));
}

function connectLink({ url, urls, topic, clientId, onMessage, onReadyChange }) {
  const list = (urls && urls.length ? urls : [url]).filter(Boolean);
  let urlIndex = 0;
  let socket = null;
  let closed = false;
  let buffer = new Uint8Array(0);
  let packetId = 1;
  let ready = false;
  let pingTimer = 0;
  let reconnectTimer = 0;
  let attempt = 0;
  let lastRetain = null;
  const queued = [];

  function send(bytes) {
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(bytes);
    }
  }

  function setReady(next) {
    if (ready === next) {
      return;
    }
    ready = next;
    onReadyChange?.(ready);
  }

  function flush() {
    if (!ready) {
      return;
    }
    if (lastRetain != null) {
      send(publishPacket(topic, lastRetain, true));
    }
    while (queued.length) {
      const item = queued.shift();
      send(publishPacket(topic, item.message, item.retain));
    }
  }

  function handlePacket(firstByte, payload) {
    const type = firstByte >> 4;
    if (type === 2) {
      const code = payload[1] || 0;
      if (code !== 0) {
        socket?.close();
        return;
      }
      packetId = packetId >= 0xfffe ? 1 : packetId + 1;
      send(subscribePacket(packetId, topic));
      return;
    }
    if (type === 9) {
      attempt = 0;
      setReady(true);
      flush();
      return;
    }
    if (type === 3) {
      const message = parsePublish(firstByte, payload);
      if (message) {
        onMessage?.(message);
      }
    }
  }

  function consume() {
    let offset = 0;
    while (offset < buffer.length) {
      const remaining = decodeRemainingLength(buffer, offset + 1);
      if (!remaining) {
        break;
      }
      const end = remaining.next + remaining.value;
      if (end > buffer.length) {
        break;
      }
      handlePacket(buffer[offset], buffer.subarray(remaining.next, end));
      offset = end;
    }
    buffer = offset ? buffer.subarray(offset) : buffer;
  }

  function stopTimers() {
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = 0;
    }
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = 0;
    }
  }

  function scheduleReconnect() {
    if (closed) {
      return;
    }
    setReady(false);
    stopTimers();
    attempt += 1;
    urlIndex = nextUrlIndex(urlIndex, list.length);
    const wait = Math.min(12000, 800 * 2 ** Math.min(attempt, 4));
    reconnectTimer = setTimeout(connect, wait);
  }

  function connect() {
    if (closed) {
      return;
    }
    stopTimers();
    setReady(false);
    buffer = new Uint8Array(0);
    const currentUrl = list[urlIndex % Math.max(list.length, 1)];
    if (!currentUrl) {
      scheduleReconnect();
      return;
    }
    try {
      socket = new WebSocket(currentUrl, ["mqtt"]);
    } catch {
      scheduleReconnect();
      return;
    }
    socket.binaryType = "arraybuffer";
    socket.addEventListener("open", () => {
      send(connectPacket(clientId));
      pingTimer = setInterval(() => send(new Uint8Array([0xc0, 0])), 20000);
    });
    socket.addEventListener("message", (event) => {
      buffer = concat([buffer, toBytes(event.data)]);
      consume();
    });
    socket.addEventListener("close", scheduleReconnect);
    socket.addEventListener("error", () => {
      try {
        socket.close();
      } catch {
        /* already closed */
      }
    });
  }

  connect();

  return {
    publish(message, { retain = false } = {}) {
      if (retain) {
        lastRetain = message;
      }
      if (!ready) {
        if (!retain) {
          queued.push({ message, retain: false });
        }
        return;
      }
      send(publishPacket(topic, message, retain));
    },
    close() {
      closed = true;
      stopTimers();
      try {
        socket?.close();
      } catch {
        /* ignore */
      }
    },
  };
}

export function nextUrlIndex(index, length) {
  if (!length) {
    return 0;
  }
  return (Number(index) + 1) % length;
}

export function connectMqtt({
  urls = DEFAULT_URLS,
  topic,
  clientId,
  onMessage,
  onStatus,
} = {}) {
  const list = (urls || []).filter(Boolean);
  onStatus?.("connecting");
  const link = connectLink({
    urls: list,
    topic,
    clientId,
    onMessage,
    onReadyChange(ready) {
      onStatus?.(ready ? "online" : "connecting");
    },
  });

  return {
    publish(message, options) {
      link.publish(message, options);
    },
    close() {
      link.close();
    },
  };
}
