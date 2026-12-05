import { flashGames } from "./flash-games.js?v=3";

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
    script.onerror = () => reject(new Error("Ruffle ვერ ჩაიტვირთა. შეამოწმე ინტერნეტკავშირი და სცადე ხელახლა."));
    document.head.append(script);
  });
}

async function start() {
  restart.disabled = mute.disabled = true;
  fullscreen.hidden = true;
  status.hidden = false;
  status.textContent = "დამკვრელი იტვირთება…";
  stage.replaceChildren();
  try {
    await loadRuntime();
    player = window.RufflePlayer.newest().createPlayer();
    player.setAttribute("aria-label", game.title);
    stage.append(player);
    const api = player.ruffle();
    api.addFSCommandHandler(command => {
      if (command.toLowerCase() === "quit") location.assign("games.html#cards");
    });
    const url = new URL(game.movie, document.baseURI);
    const base = new URL(".", url);
    const urlRewriteRules = (game.redirects || []).map(([from, to]) =>
      [new URL(from, base).href, new URL(to, base).href]);
    // Kolkheti's editable labels use device fonts whose Georgian glyphs are absent in the default player.
    const fontOptions = game.id === "kolkheti" ? {
      fontSources: [new URL("fonts/BukiGeorgian-Regular.ttf", document.baseURI).href],
      defaultFonts: { sans: ["Buki Georgian Regular", "Noto Sans"], serif: ["Buki Georgian Regular", "Noto Sans"] },
    } : {};
    status.textContent = "თამაში იტვირთება…";
    await api.load({
      ...fontOptions, url: url.href, base: base.href, publicPath: runtime,
      autoplay: "on", allowFullscreen: true, allowScriptAccess: false, urlRewriteRules,
    });
    api.volume = muted ? 0 : 1;
    status.hidden = true;
    mute.disabled = false;
    fullscreen.hidden = !api.fullscreenEnabled;
    restart.textContent = "თავიდან დაწყება";
    player.focus();
  } catch (error) {
    stage.replaceChildren();
    player = null;
    status.textContent = `${error.message || "თამაში ვერ ჩაიტვირთა."} ხელახლა ცადე ან დაბრუნდი კოლექციაში.`;
    restart.textContent = "ხელახლა ცდა";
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
    if (!player) return;
    muted = !muted;
    player.ruffle().volume = muted ? 0 : 1;
    mute.textContent = muted ? "ხმა გამორთულია" : "ხმა ჩართულია";
    mute.setAttribute("aria-pressed", String(muted));
  });
  fullscreen.addEventListener("click", () => player.ruffle().requestFullscreen());
  start();
} else {
  status.textContent = "აირჩიე თამაში კოლექციიდან.";
  document.querySelector(".bar-actions").hidden = true;
}
