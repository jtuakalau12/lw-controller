import { connectMqtt, DEFAULT_URLS } from "../js/mqtt.js";

const MQTT_TOPIC = "lwchurch/jtuakalau12/present";

let client = null;
let online = false;
let lastMessage = null;

export function mqttOnline() {
  return online;
}

export function lastPublishedMessage() {
  return lastMessage;
}

export function publishLiveMessage(message, { retain = true } = {}) {
  lastMessage = message;
  if (process.env.NODE_ENV === "test") {
    return;
  }
  if (!client) {
    client = connectMqtt({
      urls: DEFAULT_URLS,
      topic: MQTT_TOPIC,
      clientId: `lwserver${Math.random().toString(16).slice(2, 10)}`,
      onStatus(status) {
        online = status === "online";
      },
    });
  }
  client.publish(JSON.stringify(message), { retain });
}
