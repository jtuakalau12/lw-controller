import { loadCatalogJson, memoryStore, putMediaSlides, getMediaSlides } from "../js/cache.js";
import { nextUrlIndex } from "../js/mqtt.js";
import { mergeLiveState, remoteLiveState } from "../js/sync.js";

const errors = [];

function fail(message) {
  errors.push(message);
}

function assert(condition, message) {
  if (!condition) {
    fail(message);
  }
}

assert(nextUrlIndex(0, 2) === 1, "failover 0 -> 1");
assert(nextUrlIndex(1, 2) === 0, "failover 1 -> 0");
assert(nextUrlIndex(0, 1) === 0, "single broker stays");
assert(nextUrlIndex(3, 0) === 0, "empty broker list");

const withImage = {
  mode: "live",
  kicker: "Welcome slides",
  title: "",
  lines: [],
  image: "data:image/jpeg;base64,abc",
  hasImage: true,
};
const stub = remoteLiveState(withImage);
assert(stub.image === "", "MQTT stub strips image");
assert(stub.hasImage === true, "MQTT stub keeps hasImage");
assert(
  mergeLiveState(stub, withImage).image === withImage.image,
  "same-machine projector keeps BroadcastChannel image"
);
assert(mergeLiveState({ ...stub, hasImage: false }, withImage).image === "", "text slide clears image");

const store = memoryStore();
let fetches = 0;
const body = JSON.stringify({ songs: [{ id: "a", title: "A" }] });
const fetchV1 = async () => {
  fetches += 1;
  return {
    ok: true,
    status: 200,
    headers: { get: () => '"v1"' },
    text: async () => body,
  };
};
const first = await loadCatalogJson("data/songs.json", { key: "songs", store, fetchFn: fetchV1 });
assert(first.songs[0].id === "a", "catalog fetch");
assert(fetches === 1, "first load hits network");

let updates = 0;
const cached = await loadCatalogJson("data/songs.json", {
  key: "songs",
  store,
  fetchFn: async () => {
    fetches += 1;
    return {
      ok: false,
      status: 304,
      headers: { get: () => '"v1"' },
      text: async () => "",
    };
  },
  onUpdate: () => {
    updates += 1;
  },
});
assert(cached.songs[0].id === "a", "catalog cache-first");
assert(updates === 0, "304 does not onUpdate");

const v2 = JSON.stringify({ songs: [{ id: "b", title: "B" }] });
await new Promise((resolve, reject) => {
  loadCatalogJson("data/songs.json", {
    key: "songs",
    store,
    fetchFn: async () => ({
      ok: true,
      status: 200,
      headers: { get: () => '"v2"' },
      text: async () => v2,
    }),
    onUpdate: (data) => {
      try {
        assert(data.songs[0].id === "b", "background revalidate");
        resolve();
      } catch (error) {
        reject(error);
      }
    },
  }).catch(reject);
});

await putMediaSlides("item-1", [{ name: "Slide 1", image: "data:image/jpeg;base64,x" }], store);
const media = await getMediaSlides("item-1", store);
assert(media[0].name === "Slide 1", "media slides persist in store");

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log("perf checks passed");
