import { Gm8Game } from "./engine.js";

import { flashGames } from "./flash-games.js?v=2";

const GAMES = [
  {
    id: "zmniswinebi",
    title: "ზმნის წინები",
    tag: "ქართული ენა",
    blurb: "იარე ეზოში და შეაგროვე ზმნისწინები. სწორი პასუხი 50 ქულას მოგიტანს, შეცდომა კი ერთ სიცოცხლეს დაგაკარგვინებს.",
    controls: "გადასაადგილებლად გამოიყენე ისრები.",
    thumb: "art/courtyard.webp",
    accent: "coral",
  },
  {
    id: "abo",
    title: "აბო",
    tag: "ისტორიული ქვიზი",
    blurb: "გაჰყევი აბოს გზას, დააწყვილე ადგილები, გაიარე მარშრუტი რუკაზე და უპასუხე კითხვებს.",
    controls: "აირჩიე პასუხი შეხებით ან დაწკაპებით. რუკაზე იმოძრავე ისრებით.",
    thumb: "art/abo.webp",
    accent: "gold",
  },
  ...flashGames,
];

const menuEl = document.getElementById("menu");
const cardsEl = document.getElementById("cards");
const gameEl = document.getElementById("game");
const canvas = document.getElementById("canvas");
const stageEl = document.getElementById("stage");
const scoreEl = document.getElementById("score");
const livesEl = document.getElementById("lives");
const titleEl = document.getElementById("game-title");
const roomEl = document.getElementById("room-label");
const hintEl = document.getElementById("hint");
const meterEl = document.getElementById("meter");
const meterLabel = document.getElementById("meter-label");
const meterFill = document.getElementById("meter-fill");
const flashEl = document.getElementById("hit-flash");
const overlayEl = document.getElementById("overlay");
const dialogEl = document.getElementById("dialog");
const dialogBg = document.getElementById("dialog-bg");
const dialogText = document.getElementById("dialog-text");
const dialogButton = document.getElementById("dialog-button");
const pauseOverlay = document.getElementById("pause-overlay");

let current = null;
let muted = false;

function syncMuteButton() {
  const button = document.getElementById("mute");
  button.textContent = muted ? "ხმა გამორთულია" : "ხმა ჩართულია";
  button.setAttribute("aria-pressed", String(muted));
}

/* ------------------------------------------------------------------ menu */

for (const g of GAMES) {
  const card = document.createElement("article");
  card.className = `card card--${g.accent}`;
  card.dataset.game = g.id;
  card.style.setProperty("--card-order", String(cardsEl.children.length));
  card.innerHTML = `
    <div class="card-art"><img src="${g.thumb}" alt="" /><span class="card-art-label">არქივის ჩანაწერი</span></div>
    <div class="card-body">
      <h2 lang="ka">${g.title}</h2>
      <p class="tag">${g.tag}</p>
      <p class="blurb">${g.blurb}</p>
      <p class="card-controls"><strong>მართვა:</strong> ${g.controls}</p>
    </div>`;
  const play = document.createElement(g.movie ? "a" : "button");
  play.setAttribute("aria-label", `თამაშის დაწყება — ${g.title}`);
  play.innerHTML = 'თამაშის დაწყება <span aria-hidden="true">↗</span>';
  if (g.movie) {
    play.className = "play-link";
    play.href = `flash.html?game=${g.id}`;
  } else {
    play.type = "button";
    play.addEventListener("click", () => startGame(g));
  }
  play.addEventListener("click", () => card.classList.add("is-launching"), { once: true });
  card.querySelector(".card-body").append(play);
  cardsEl.appendChild(card);
}

/* ------------------------------------------------------------------ views */

function show(view) {
  menuEl.hidden = view !== "menu";
  gameEl.hidden = view !== "game";
  document.body.classList.toggle("view-game", view === "game");
  document.body.classList.toggle("view-menu", view === "menu");
}

function roomLabel(name) {
  if (!name) return "—";
  const m = /^room(\d+)$/i.exec(name);
  if (m) return `ეტაპი ${m[1]}`;
  const names = { room: "დასაწყისი", start: "დასაწყისი", help: "დახმარება", tamashi: "თამაში", end: "დასასრული", "1 nacili": "პირველი ნაწილი" };
  return names[name] || name.replace(/ etapi$/, " ეტაპი").replace(/^test /, "კითხვა ").replace(/^end (\d+)$/, "ეტაპი $1 დასრულდა");

}

function renderHearts(lives) {
  if (!lives || lives < 1) return "—";
  const n = Math.min(lives, 6);
  return "♥".repeat(n) + (lives > n ? ` +${lives - n}` : "");
}

function syncStats(s) {
  scoreEl.textContent = String(s.score ?? 0);
  livesEl.textContent = renderHearts(s.lives);
  if (s.room) roomEl.textContent = roomLabel(s.room);
  if (s.total > 0) {
    meterEl.hidden = false;
    const collected = Math.max(0, s.total - s.left);
    meterLabel.textContent = `${collected} / ${s.total} ${s.route ? "გავლილი გაჩერება" : "შეგროვებული"}`;
    meterFill.style.width = `${Math.round((collected / s.total) * 100)}%`;
  } else {
    meterEl.hidden = true;
  }
}

const ui = {
  setCaption() {
    /* the HUD above replaces the original window caption */
  },
  onStats: syncStats,
  onRoom(room) {
    const usesArrows = room.instances.some(i => current?.game?.objects[i.obj]?.events.some(e => e.t === 5));
    document.getElementById("pad").hidden = !usesArrows;
    roomEl.textContent = roomLabel(room.name);
    hintEl.textContent = usesArrows ? "გადასაადგილებლად გამოიყენე ისრები." : current.id === "abo" && room.i === 0 ? "გადაიტანე თითოეული ადგილი შესაბამის ჩარჩოში." : "აირჩიე პასუხი ან თამაშის ღილაკი.";
    stageEl.classList.remove("fade");
    void stageEl.offsetWidth;
    stageEl.classList.add("fade");
    fitCanvas();
  },
  onHit() {
    flashEl.classList.remove("hit");
    void flashEl.offsetWidth;
    flashEl.classList.add("hit");
    document.body.classList.remove("shake");
    void document.body.offsetWidth;
    document.body.classList.add("shake");
    setTimeout(() => document.body.classList.remove("shake"), 320);
  },
  showDialog,
  onGameOver(text, score) {
    showDialog({ text: `${text}\nსაბოლოო ქულა: ${score}`, buttonText: "დახურვა" });
  },
};

/* ------------------------------------------------------------------- game */

let startToken = 0;

async function startGame(g) {
  if (current) teardown();
  const token = ++startToken;
  document.body.dataset.game = g.id;
  document.body.classList.remove("shake");
  show("game");
  titleEl.textContent = g.title;
  hintEl.textContent = g.controls;
  roomEl.textContent = "იტვირთება…";
  scoreEl.textContent = "0";
  livesEl.textContent = "—";
  meterEl.hidden = true;
  current = { id: g.id, resolveDialog: null };

  try {
    const res = await fetch(`data/${g.id}/data.json`);
    if (token !== startToken) return;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const game = new Gm8Game(canvas, data, ui, `data/${g.id}`);
    await game.load();
    // A second game was started while this one was loading: drop it.
    if (token !== startToken) return;
    current.game = game;
    window.__gm = game; // handy for debugging from the console
    game.setMuted(muted);
    syncMuteButton();
    bindInput(game);
    game.start();
    fitCanvas();
  } catch (err) {
    if (token !== startToken) return;
    roomEl.textContent = "თამაში ვერ ჩაიტვირთა";
    hintEl.textContent = "რესურსი ვერ მოიძებნა. დააჭირე „თავიდან დაწყება“ ან დაბრუნდი თამაშების სიაში და ხელახლა სცადე.";
    console.error(err);
  }
}

function teardown() {
  ++startToken;
  document.getElementById("pause").textContent = "პაუზა";
  document.querySelector(".bar").inert = false;
  document.getElementById("pad").hidden = true;
  if (current?.game) {
    const game = current.game;
    game.running = false;
    game.ended = true;
    game.roomToken++;
    game.finishSleep();
    if (game.frameHandler) cancelAnimationFrame(game.frameHandler);
    game.stopAllSounds();
    unbindInput(game);
  }
  closeDialog();
  current = null;
  window.__gm = null;
  pauseOverlay.classList.remove("active");
  delete document.body.dataset.game;
}

function fitCanvas() {
  if (!canvas.width) return;
  const availW = Math.min(window.innerWidth - 40, 1180);
  const top = stageEl.getBoundingClientRect().top + window.scrollY;
  const pad = document.getElementById("pad");
  const controlsHeight = pad.offsetHeight ? pad.offsetHeight + 14 : 0;
  const availH = Math.max(240, window.innerHeight - top - controlsHeight - 56);
  const scale = Math.min(availW / canvas.width, availH / canvas.height, 2.2);
  canvas.style.width = `${Math.round(canvas.width * scale)}px`;
  canvas.style.height = `${Math.round(canvas.height * scale)}px`;
}

window.addEventListener("resize", fitCanvas);

/* ------------------------------------------------------------------ pause */

function setPaused(paused) {
  if (!current?.game || current.game.ended) return;
  if (!dialogEl.hidden) return;
  current.game.userPaused = paused;
  current.game.clearInput();
  document.querySelector(".bar").inert = paused;
  document.getElementById("pad").inert = paused;
  current.game.setMuted(muted || paused);
  pauseOverlay.classList.toggle("active", paused);
  document.getElementById("pause").textContent = paused ? "გაგრძელება" : "პაუზა";
  if (paused) {
    document.getElementById("resume").focus();
  } else document.getElementById("pause").focus();
}

document.getElementById("pause").addEventListener("click", () => {
  if (!current?.game) return;
  setPaused(!current.game.userPaused);
});

document.getElementById("resume").addEventListener("click", () => setPaused(false));

document.getElementById("pause-controls").textContent =
  "ეზოში ისრებით გადაადგილდები. ქვიზში პასუხს შეხებით ან დაწკაპებით ირჩევ.";

document.getElementById("mute").addEventListener("click", () => {
  muted = !muted;
  syncMuteButton();
  current?.game?.setMuted(muted);
});

document.getElementById("restart").addEventListener("click", () => {
  if (!current?.game) return;
  // Closing the dialog first clears the engine's paused flag; otherwise a
  // restart made while a message box was open left the game frozen.
  closeDialog();
  setPaused(false);
  current.game.reset();
  current.game.running = true;
  current.game.lastTime = performance.now();
  fitCanvas();
});

document.getElementById("pause-restart").addEventListener("click", () => {
  document.getElementById("restart").click();
  setPaused(false);
});

document.getElementById("pause-quit").addEventListener("click", () => {
  teardown();
  show("menu");
});

document.getElementById("back").addEventListener("click", () => {
  teardown();
  show("menu");
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && current?.game && dialogEl.hidden) {
    if (!e.repeat) setPaused(!current.game.userPaused);
  }
  if (e.key === "Enter" && !dialogEl.hidden) {
    e.preventDefault();
    closeDialog();
  }
});

/* ----------------------------------------------------------------- dialog */

function closeDialog() {
  document.querySelector(".bar").inert = false;
  document.getElementById("pad").inert = false;
  dialogEl.hidden = true;
  overlayEl.classList.remove("active");
  if (current?.resolveDialog) {
    const resolve = current.resolveDialog;
    current.resolveDialog = null;
    resolve();
  }
}

dialogButton.addEventListener("click", closeDialog);

function showDialog(opts) {
  return new Promise((resolve) => {
    if (!current) {
      resolve();
      return;
    }
    current.resolveDialog = resolve;
    dialogText.textContent = opts.title === "საუკეთესო შედეგები" ? `საუკეთესო შედეგები\n${opts.text}` : opts.text ?? "";
    dialogText.style.color = opts.color || "";
    dialogText.style.fontSize = `${opts.fontSize || 16}px`;
    if (opts.background) {
      dialogBg.src = opts.background.src;
      dialogBg.hidden = false;
      const [w, h] = opts.size || [dialogBg.naturalWidth, dialogBg.naturalHeight];
      dialogEl.style.width = `${w}px`;
      dialogEl.style.height = `${h}px`;
      dialogText.classList.add("on-background");
    } else {
      dialogBg.hidden = true;
      dialogEl.style.width = "";
      dialogEl.style.height = "";
      dialogText.classList.remove("on-background");
    }
    if (opts.buttonImage) {
      dialogButton.replaceChildren();
      const img = document.createElement("img");
      img.src = opts.buttonImage.src;
      img.alt = "კარგი";
      dialogButton.appendChild(img);
      dialogButton.classList.add("image-button");
    } else {
      dialogButton.textContent = opts.buttonText || "კარგი";
      dialogButton.classList.remove("image-button");
    }
    dialogEl.hidden = false;
    overlayEl.classList.add("active");
    document.querySelector(".bar").inert = true;
    document.getElementById("pad").inert = true;
    dialogButton.focus();
  });
}

/* ------------------------------------------------------------------ input */

function bindInput(game) {
  const blocked = () => game.userPaused || game.paused || game.ended || game.sleepPromise;
  const keydown = (e) => {
    if (blocked() || (e.key === " " && e.target.closest?.("button"))) return;
    if ([37, 38, 39, 40, 32].includes(e.keyCode)) e.preventDefault();
    if (!e.repeat) game.keyPressed.add(e.keyCode);
    game.keys.add(e.keyCode);
  };
  const keyup = (e) => {
    game.keys.delete(e.keyCode);
    if (!blocked()) game.keyReleased.add(e.keyCode);
  };
  const move = (e) => {
    if (!e.isPrimary || blocked()) return;
    const r = canvas.getBoundingClientRect();
    game.mouseX = ((e.clientX - r.left) * canvas.width) / r.width;
    game.mouseY = ((e.clientY - r.top) * canvas.height) / r.height;
  };
  const down = (e) => {
    if (!e.isPrimary || e.button !== 0 || blocked()) return;
    canvas.setPointerCapture(e.pointerId);
    move(e);
    game.mouseHeld = true;
    game.mousePressed = true;
    game.pressPoint = { x: game.mouseX, y: game.mouseY };
  };
  const up = (e) => {
    if (!e.isPrimary || e.button !== 0 || !game.mouseHeld) return;
    move(e);
    game.mouseHeld = false;
    game.mouseReleased = true;
  };
  // Alt-tabbing away while holding a key must not leave the player walking.
  const blur = () => game.clearInput();
  // Some browsers require another gesture after the asynchronous asset load.
  const resumeAudio = () => {
    if (!game.muted && !game.userPaused) {
      for (const track of Object.values(game.looping)) {
        if (track.paused) track.play().catch(() => {});
      }
    }
  };
  canvas.addEventListener("pointerup", resumeAudio);
  window.addEventListener("keydown", resumeAudio);
  game._handlers = { keydown, keyup, move, down, up, blur, resumeAudio };
  window.addEventListener("blur", blur);
  window.addEventListener("keydown", keydown);
  window.addEventListener("keyup", keyup);
  // Track the pointer on the window so a drag keeps following the cursor
  // after it leaves the canvas.
  window.addEventListener("pointermove", move);
  canvas.addEventListener("pointercancel", blur);
  canvas.addEventListener("pointerdown", down);
  window.addEventListener("pointerup", up);
}

function unbindInput(game) {
  const h = game._handlers;
  if (!h) return;
  canvas.removeEventListener("pointerup", h.resumeAudio);
  window.removeEventListener("keydown", h.resumeAudio);
  window.removeEventListener("keydown", h.keydown);
  window.removeEventListener("keyup", h.keyup);
  window.removeEventListener("blur", h.blur);
  window.removeEventListener("pointermove", h.move);
  canvas.removeEventListener("pointercancel", h.blur);
  canvas.removeEventListener("pointerdown", h.down);
  window.removeEventListener("pointerup", h.up);
}

for (const button of document.querySelectorAll("#pad button")) {
  const key = Number(button.dataset.key);
  button.onpointerdown = e => {
    const game = current?.game;
    if (!game || game.paused || game.userPaused) return;
    e.preventDefault();
    button.setPointerCapture(e.pointerId);
    game.keys.add(key);
    game.keyPressed.add(key);
  };
  button.onlostpointercapture = () => {
    const game = current?.game;
    if (game?.keys.delete(key)) game.keyReleased.add(key);
  };
}
show("menu");
