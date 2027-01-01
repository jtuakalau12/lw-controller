const DB_NAME = "lw-controller";
const DB_VERSION = 1;
const LIVE_IMAGE_KEY = "live-image";

export function memoryStore() {
  const data = new Map();
  return {
    async get(store, key) {
      return data.get(`${store}:${key}`);
    },
    async set(store, key, value) {
      data.set(`${store}:${key}`, value);
    },
    async delete(store, key) {
      data.delete(`${store}:${key}`);
    },
  };
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
  });
}

function createIdbStore(indexedDBImpl) {
  let dbPromise;
  function open() {
    dbPromise ||= new Promise((resolve, reject) => {
      const request = indexedDBImpl.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const name of ["catalog", "media", "kv"]) {
          if (!db.objectStoreNames.contains(name)) {
            db.createObjectStore(name);
          }
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return dbPromise;
  }
  async function withStore(store, mode, fn) {
    const db = await open();
    const tx = db.transaction(store, mode);
    const done = transactionDone(tx);
    const result = await fn(tx.objectStore(store));
    await done;
    return result;
  }
  return {
    async get(store, key) {
      return withStore(store, "readonly", (objectStore) => requestToPromise(objectStore.get(key)));
    },
    async set(store, key, value) {
      await withStore(store, "readwrite", (objectStore) =>
        requestToPromise(objectStore.put(value, key))
      );
    },
    async delete(store, key) {
      await withStore(store, "readwrite", (objectStore) => requestToPromise(objectStore.delete(key)));
    },
  };
}

let defaultStore;

export async function getStore() {
  if (defaultStore) {
    return defaultStore;
  }
  const indexedDBImpl = globalThis.indexedDB;
  if (indexedDBImpl) {
    try {
      defaultStore = createIdbStore(indexedDBImpl);
      return defaultStore;
    } catch {
      /* fall through */
    }
  }
  defaultStore = memoryStore();
  return defaultStore;
}

export async function loadCatalogJson(
  url,
  { key, store, fetchFn = fetch, onUpdate } = {}
) {
  const cache = store || (await getStore());
  const cached = await cache.get("catalog", key);
  const network = (async () => {
    const headers = {};
    if (cached?.etag) {
      headers["If-None-Match"] = cached.etag;
    }
    let response;
    try {
      response = await fetchFn(url, { headers });
    } catch (error) {
      if (cached?.text) {
        return { data: JSON.parse(cached.text), updated: false };
      }
      throw error;
    }
    if (response.status === 304 && cached?.text) {
      return { data: JSON.parse(cached.text), updated: false };
    }
    if (!response.ok) {
      if (cached?.text) {
        return { data: JSON.parse(cached.text), updated: false };
      }
      throw new Error(`Could not load ${url}`);
    }
    const text = await response.text();
    const etag =
      response.headers?.get?.("ETag") || response.headers?.get?.("etag") || "";
    const updated = !cached || cached.text !== text;
    await cache.set("catalog", key, { etag, text, url, savedAt: Date.now() });
    return { data: JSON.parse(text), updated };
  })();

  if (cached?.text) {
    network
      .then((result) => {
        if (result.updated) {
          onUpdate?.(result.data);
        }
      })
      .catch(() => {});
    return JSON.parse(cached.text);
  }
  const result = await network;
  return result.data;
}

export async function putMediaSlides(id, slides, store) {
  const cache = store || (await getStore());
  await cache.set("media", id, slides);
}

export async function getMediaSlides(id, store) {
  const cache = store || (await getStore());
  return (await cache.get("media", id)) || null;
}

export async function deleteMediaSlides(id, store) {
  const cache = store || (await getStore());
  await cache.delete("media", id);
}

export async function setLiveImage(image, store) {
  const cache = store || (await getStore());
  const value = String(image || "");
  if (!value) {
    await cache.delete("kv", LIVE_IMAGE_KEY);
    return;
  }
  await cache.set("kv", LIVE_IMAGE_KEY, value);
}

export async function getLiveImage(store) {
  const cache = store || (await getStore());
  return (await cache.get("kv", LIVE_IMAGE_KEY)) || "";
}
