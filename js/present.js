import { createSync, IDLE_STATE } from "./sync.js";

const screen = document.querySelector("#screen");
const logo = document.querySelector("#logo");
const slideImage = document.querySelector("#slide-image");
const kicker = document.querySelector("#kicker");
const title = document.querySelector("#title");
const lines = document.querySelector("#lines");
const footer = document.querySelector("#footer");
const sync = createSync("projector");
let awaitingRemote = !sync.readState();

function render(state) {
  const live = state || IDLE_STATE;
  const hasImage = live.mode === "live" && Boolean(live.image);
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
  kicker.hidden = hasImage || live.mode === "blank" || live.mode === "black";
  title.hidden = hasImage || !title.textContent;
  lines.replaceChildren();
  if (live.mode === "live" && !hasImage) {
    for (const line of live.lines || []) {
      const p = document.createElement("p");
      p.textContent = line;
      lines.append(p);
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

sync.onMessage((message) => {
  if (message?.type === "state") {
    awaitingRemote = false;
    render(message.state);
  }
});

sync.onStatus((status) => {
  if (awaitingRemote && status === "online") {
    footer.textContent = "Waiting for live slides";
  }
});

render(sync.readState() || IDLE_STATE);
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
