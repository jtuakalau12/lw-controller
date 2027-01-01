import { getLiveImage } from "./cache.js";
import { createSync, IDLE_STATE, mergeLiveState } from "./sync.js";

const screen = document.querySelector("#screen");
const logo = document.querySelector("#logo");
const slideImage = document.querySelector("#slide-image");
const kicker = document.querySelector("#kicker");
const title = document.querySelector("#title");
const lines = document.querySelector("#lines");
const footer = document.querySelector("#footer");
const sync = createSync("projector");
let awaitingRemote = !sync.readState();
let shown = sync.readState() || IDLE_STATE;

function render(state) {
  const live = state || IDLE_STATE;
  const hasImage = live.mode === "live" && Boolean(live.image);
  const imageStub = live.mode === "live" && live.hasImage && !live.image;
  screen.className = `screen ${live.mode || "logo"}${hasImage ? " has-image" : ""}`;
  const textLength = (live.lines || []).join(" ").length;
  screen.dataset.size = textLength > 320 ? "long" : textLength > 150 ? "medium" : "short";
  const showLogo = live.mode === "logo";
  logo.hidden = !showLogo;
  if (slideImage) {
    if (hasImage) {
      slideImage.hidden = false;
      if (slideImage.src !== live.image) {
        slideImage.src = live.image;
      }
      slideImage.alt = live.kicker || live.title || "Slide";
    } else {
      slideImage.hidden = true;
      slideImage.removeAttribute("src");
      slideImage.alt = "";
    }
  }
  kicker.textContent = live.kicker || "";
  title.textContent = live.mode === "live" || live.mode === "logo" ? live.title || "" : "";
  if (imageStub && !title.textContent) {
    title.textContent = live.kicker || "Image";
  }
  kicker.hidden = hasImage || live.mode === "blank" || live.mode === "black";
  title.hidden = hasImage || !title.textContent;
  lines.replaceChildren();
  if (live.mode === "live" && !hasImage) {
    if (imageStub) {
      const p = document.createElement("p");
      p.textContent = "Picture is on the church projector";
      lines.append(p);
    } else {
      for (const line of live.lines || []) {
        const p = document.createElement("p");
        p.textContent = line;
        lines.append(p);
      }
    }
  }
  if (hasImage) {
    footer.textContent = "";
  } else if (live.mode === "live") {
    footer.textContent = live.footer || "";
  } else if (awaitingRemote) {
    footer.textContent = "Waiting for live slides";
  } else {
    footer.textContent = "";
  }
}

async function resolveState(state) {
  let next = state || IDLE_STATE;
  if (next.hasImage && !next.image) {
    try {
      const image = await getLiveImage();
      if (image) {
        next = { ...next, image };
      }
    } catch {
      /* phones keep the text stub */
    }
  }
  shown = mergeLiveState(next, shown) || IDLE_STATE;
  return shown;
}

async function show(state) {
  render(await resolveState(state));
}

sync.onMessage((message) => {
  if (message?.type === "state") {
    awaitingRemote = false;
    show(message.state);
  }
});

sync.onStatus((status) => {
  if (awaitingRemote && status === "online") {
    footer.textContent = "Waiting for live slides";
  }
});

show(shown);
sync.hello();
const helloTimer = setInterval(() => {
  if (!awaitingRemote) {
    clearInterval(helloTimer);
    return;
  }
  sync.hello();
}, 2000);

document.addEventListener("keydown", (event) => {
  if (event.key === "f" || event.key === "F") {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.();
    } else {
      document.exitFullscreen?.();
    }
  }
});
