import { flashGames } from "./flash-games.js";

const runtime = "https://unpkg.com/@ruffle-rs/ruffle@0.8.0/";
const gameId = new URLSearchParams(location.search).get("game");
const game = flashGames.find(entry => entry.id === gameId);
const stage = document.querySelector("#flash-stage");
const status = document.querySelector("#flash-status");
const mute = document.querySelector("#flash-mute");
const restart = document.querySelector("#flash-restart");
const fullscreen = document.querySelector("#flash-fullscreen");
let player;
let muted = false;

async function loadRuntime() {
  if (window.RufflePlayer?.newest) return;
  await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = runtime + "ruffle.js";
    script.onload = resolve;
    script.onerror = () => reject(new Error("Ruffle could not be downloaded. Check your connection and retry."));
    document.head.append(script);
  });
}

async function start() {
  restart.disabled = mute.disabled = true;
  fullscreen.hidden = true;
  status.hidden = false;
  status.textContent = "Loading player…";
  stage.replaceChildren();
  try {
    await loadRuntime();
    player = window.RufflePlayer.newest().createPlayer();
    player.setAttribute("aria-label", game.title);
    stage.append(player);
    const api = player.ruffle();
    api.addFSCommandHandler(command => {
      if (command.toLowerCase() === "quit") location.assign("index.html#cards");
    });
    const url = new URL(game.movie, document.baseURI);
    const base = new URL(".", url);
    const urlRewriteRules = (game.redirects || []).map(([from, to]) =>
      [new URL(from, base).href, new URL(to, base).href]);
    status.textContent = "Loading game…";
    await api.load({
      url: url.href, base: base.href, publicPath: runtime,
      autoplay: "on", allowFullscreen: true, allowScriptAccess: false, urlRewriteRules,
    });
    api.volume = muted ? 0 : 1;
    status.hidden = true;
    mute.disabled = false;
    fullscreen.hidden = !api.fullscreenEnabled;
    restart.textContent = "Restart";
    player.focus();
  } catch (error) {
    stage.replaceChildren();
    player = null;
    status.textContent = error.message || "The game could not load.";
    restart.textContent = "Retry";
  } finally {
    restart.disabled = false;
  }
}

if (game) {
  document.body.dataset.game = game.id;
  document.title = game.title + " · Buki Revive";
  document.querySelector("#flash-title").textContent = game.title;
  document.querySelector("#flash-subtitle").textContent = game.tag;
  stage.style.setProperty("--movie-ratio", game.ratio);
  restart.addEventListener("click", start);
  mute.addEventListener("click", () => {
    muted = !muted;
    player.ruffle().volume = muted ? 0 : 1;
    mute.textContent = muted ? "Sound off" : "Sound on";
    mute.setAttribute("aria-pressed", String(muted));
  });
  fullscreen.addEventListener("click", () => player.ruffle().requestFullscreen());
  start();
} else {
  status.textContent = "Choose a game from the collection.";
  document.querySelector(".bar-actions").hidden = true;
}
