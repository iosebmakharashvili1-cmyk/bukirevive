// Minimal GameMaker 8 (drag-and-drop + tiny GML subset) runtime.
//
// The games are not re-implemented by hand: this engine loads the exported
// data.json (sprites, backgrounds, sounds, objects with their event action
// lists, rooms with instance positions) and executes the original logic.

const EVENT = { CREATE: 0, DESTROY: 1, ALARM: 2, STEP: 3, COLLIDE: 4, KEY: 5, MOUSE: 6, OTHER: 7, DRAW: 8, KEY_PRESS: 9, KEY_RELEASE: 10 };

const COMPARE = [
  (a, b) => a === b,
  (a, b) => a < b,
  (a, b) => a > b,
  (a, b) => a <= b,
  (a, b) => a >= b,
  (a, b) => a !== b,
];

const GM_CONSTANTS = {
  c_white: 16777215, c_black: 0, c_red: 255, c_blue: 16711680, c_green: 65280,
  c_yellow: 65535, c_orange: 4235519, c_gray: 8421504, c_dkgray: 4210752,
  c_silver: 12632256, c_lime: 65280, c_purple: 8388736, c_teal: 8421376,
  c_maroon: 128, c_navy: 8388608, c_aqua: 16776960, c_fuchsia: 16711935,
};

// GM colours are stored BGR.
function cssColor(value) {
  const n = Number(value) || 0;
  return `rgb(${n & 0xff}, ${(n >> 8) & 0xff}, ${(n >> 16) & 0xff})`;
}

function keyOf(type, sub) {
  return `${type}:${sub}`;
}

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

const DIRS = [
  [-1, -1], [0, -1], [1, -1],
  [-1, 0], [0, 0], [1, 0],
  [-1, 1], [0, 1], [1, 1],
];

class Instance {
  constructor(game, obj, x, y, id) {
    this.game = game;
    this.obj = obj;
    this.name = obj.name;
    this.x = x;
    this.y = y;
    // Where the room placed the instance; "move to start" jumps back here.
    this.xstart = x;
    this.ystart = y;
    this.id = id;
    this.sprite = obj.sprite;
    this.image_index = 0;
    // GameMaker instances animate by default.
    this.image_speed = 1;
    this.hspeed = 0;
    this.vspeed = 0;
    this.direction = 0;
    this.speed = 0;
    this.visible = obj.visible;
    this.depth = obj.depth;
    this.tint = null;
    this.alpha = 1;
    this.vars = {};
    this.alarms = [];
    this.destroyed = false;
    this.mouseInside = false;
    this.image_xscale = 1;
    this.image_yscale = 1;
  }
}

export class Gm8Game {
  constructor(canvas, data, ui, basePath) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.data = data;
    this.ui = ui;
    this.base = basePath;
    this.sprites = {};
    this.backgrounds = {};
    this.sounds = {};
    this.objects = {};
    this.scripts = {};
    this.fonts = {};
    this.instances = [];
    this.room = null;
    this.running = false;
    this.ended = false;
    this.paused = false;
    this.sleepPromise = null;
    this.userPaused = false;
    this.muted = false;
    this.oneShots = new Set();
    this.looping = {};
    this.roomToken = 0;
    this.popups = [];
    this.collectiblesTotal = 0;
    this.pendingRoom = null;
    this.pendingRestart = false;
    this.score = 0;
    this.lives = 0;
    this.health = 0;
    this.mouseX = 0;
    this.mouseY = 0;
    this.mouseHeld = false;
    this.mousePressed = false;
    this.mouseReleased = false;
    this.keys = new Set();
    this.keyPressed = new Set();
    this.keyReleased = new Set();
    this.captionParts = null;
    this.drawColor = cssColor(16777215);
    this.drawFont = "16px sans-serif";
    this.highscoreShown = false;
    this.stepAccumulator = 0;
    this.lastTime = 0;
    this.frameHandler = null;
  }

  async load() {
    const d = this.data;
    const jobs = [];
    for (const sp of d.sprites) {
      const frames = [];
      jobs.push(
        Promise.all(sp.frames.map((f) => (f.file ? loadImage(`${this.base}/${f.file}`) : Promise.resolve(null))))
          .then((imgs) => {
            this.sprites[sp.i] = { ...sp, frames: imgs };
            frames.push(...imgs);
          })
      );
    }
    for (const bg of d.backgrounds) {
      jobs.push(
        (bg.file ? loadImage(`${this.base}/${bg.file}`) : Promise.resolve(null)).then((img) => {
          this.backgrounds[bg.i] = { ...bg, img };
        })
      );
    }
    for (const sd of d.sounds) {
      const audio = sd.path ? new Audio(`${this.base}/${sd.path}`) : null;
      if (audio) {
        audio.preload = "auto";
        // data.json carries a measured gain that evens out the loud exports.
        audio.volume = Math.max(0, Math.min(1, (sd.volume ?? 1) * (sd.gain ?? 1)));
      }
      this.sounds[sd.i] = { ...sd, audio };
    }
    for (const f of d.fonts) this.fonts[f.i] = f;
    for (const sc of d.scripts) this.scripts[sc.i] = sc;

    for (const o of d.objects) {
      const ev = new Map();
      for (const e of o.events) {
        ev.set(keyOf(e.t, e.sub), this.compile(e.actions));
      }
      // Instances that remove themselves are what the HUD counts as "picked up".
      const clickEvent = o.events.find((e) => e.actions.some((a) => a.fn === "action_kill_object"));
      const collectible = !!clickEvent;
      // Decoys look identical but cost a life or points; the rooms that count
      // progress only require the real ones, so the HUD must not count them.
      const decoy = clickEvent
        ? clickEvent.actions.some(
            (a) =>
              (a.fn === "action_set_life" || a.fn === "action_set_score") &&
              Number(a.args?.[0]) < 0
          )
        : false;
      // Draggable pieces (the pick-and-place rooms) carry the drop point in a
      // "distance to point" condition of their mouse-release event.
      let dragTarget = null;
      for (const e of o.events) {
        if (e.t !== EVENT.MOUSE) continue;
        for (const a of e.actions) {
          if (a.id === 94 && a.args.length >= 3) dragTarget = { x: Number(a.args[0]), y: Number(a.args[1]) };
        }
      }
      this.objects[o.i] = { ...o, ev, collectible, decoy, goal: collectible && !decoy, dragTarget };
    }

    await Promise.all(jobs);
  }

  // ---- action list -> node tree -------------------------------------------
  compile(actions) {
    let i = 0;
    const parseSeq = () => {
      const nodes = [];
      let closed = false;
      while (i < actions.length) {
        const a = actions[i];
        if (a.id === 424) {
          i += 1;
          closed = true;
          break;
        }
        if (a.id === 421) {
          i += 1;
          closed = "else";
          break;
        }
        if (a.id === 422) {
          i += 1;
          const body = parseSeq();
          nodes.push({ type: "block", body: body.nodes });
          continue;
        }
        if (a.cond) {
          const conds = [];
          while (i < actions.length && actions[i].cond) {
            conds.push(actions[i]);
            i += 1;
          }
          if (i < actions.length && actions[i].id === 422) {
            i += 1;
            const thenRes = parseSeq();
            let elseNodes = null;
            if (thenRes.closed === "else") {
              if (i < actions.length && actions[i].id === 422) i += 1;
              elseNodes = parseSeq().nodes;
            } else if (i < actions.length && actions[i].id === 421) {
              // The else marker follows the block it belongs to.
              i += 1;
              if (i < actions.length && actions[i].id === 422) i += 1;
              elseNodes = parseSeq().nodes;
            }
            nodes.push({ type: "if", conds, then: thenRes.nodes, else: elseNodes });
          } else {
            nodes.push({ type: "if", conds, then: parseSeq().nodes, else: null });
          }
          continue;
        }
        nodes.push({ type: "stmt", a });
        i += 1;
      }
      return { nodes, closed };
    };
    return parseSeq().nodes;
  }

  // ---- game / room lifecycle ---------------------------------------------
  start() {
    this.running = true;
    this.reset();
    this.lastTime = performance.now();
    this.loop = (t) => {
      this.frameHandler = requestAnimationFrame(this.loop);
      const dt = t - this.lastTime;
      this.lastTime = t;
      if (!this.running) return;
      if (this.sleepTimer && !this.userPaused && !this.paused) {
        this.sleepTimer.remaining -= Math.min(dt, 100);
        if (this.sleepTimer.remaining <= 0) this.finishSleep();
      }
      this.stepAccumulator += Math.min(dt, 100);
      const frame = 1000 / (this.room?.speed || 30);
      let guard = 0;
      while (this.stepAccumulator >= frame && guard < 5) {
        this.stepAccumulator -= frame;
        this.tick();
        guard += 1;
      }
      this.render();
    };
    this.frameHandler = requestAnimationFrame(this.loop);
  }

  reset() {
    this.score = 0;
    this.lives = 0;
    this.health = 0;
    this.popups = [];
    this.userPaused = false;
    this.paused = false;
    this.ended = false;
    this.noLives = false;
    this.pendingRoom = null;
    this.pendingRestart = false;
    this.highscoreShown = false;
    this.stepAccumulator = 0;
    this.keys.clear();
    this.keyPressed.clear();
    this.keyReleased.clear();
    this.mouseHeld = false;
    this.mousePressed = false;
    this.mouseReleased = false;
    this.stopAllSounds();
    const first = this.data.roomOrder.length ? this.data.roomOrder[0] : 0;
    this.changeRoom(first);
  }

  changeRoom(index) {
    const room = this.data.rooms.find((r) => r.i === Number(index)) || this.data.rooms[0];
    if (!room) return;
    // Bumping the token abandons any action list still waiting on a sleep, so
    // a timer from the previous room can't keep firing into the new one.
    this.roomToken += 1;
    this.finishSleep();
    this.clearInput();
    this.popups = [];
    this.instances = [];
    this.room = room;
    this.routeStep = 0;
    this.canvas.width = room.w;
    this.canvas.height = room.h;
    for (const ins of room.instances) {
      this.spawn(ins.obj, ins.x, ins.y, ins.id);
    }
    const goals = this.instances.filter((i) => i.obj.goal).length;
    this.meterGoals = goals > 0;
    this.collectiblesTotal = this.meterGoals ? goals : this.instances.filter((i) => i.obj.collectible).length;
    this.ui?.onRoom?.(room);
    for (const inst of [...this.instances]) {
      if (!inst.destroyed) this.fire(inst, EVENT.CREATE, 0);
    }
    this.updateCaption();
    this.ui?.onStats?.(this.stats());
  }

  stats() {
    let left = 0;
    for (const i of this.instances) {
      if (i.destroyed) continue;
      if (this.meterGoals ? i.obj.goal : i.obj.collectible) left += 1;
    }
    return {
      score: this.score,
      lives: this.lives,
      health: this.health,
      room: this.room?.name || "",
      left: this.room?.route ? this.room.route.length - this.routeStep : left,
      total: this.room?.route?.length ?? this.collectiblesTotal,
      route: !!this.room?.route,
    };
  }

  addPopup(x, y, text, positive) {
    this.popups.push({ x, y, text, positive, born: performance.now() });
  }

  spawn(objIndex, x, y, id) {
    const obj = this.objects[objIndex];
    if (!obj) return null;
    const inst = new Instance(this, obj, x, y, id);
    this.instances.push(inst);
    return inst;
  }

  destroy(inst) {
    if (inst.destroyed) return;
    this.fire(inst, EVENT.DESTROY, 0);
    inst.destroyed = true;
    const idx = this.instances.indexOf(inst);
    if (idx >= 0) this.instances.splice(idx, 1);
  }

  objectsOf(index) {
    return this.instances.filter((i) => i.obj.i === index && !i.destroyed);
  }

  countObject(index) {
    let n = 0;
    for (const i of this.instances) if (i.obj.i === index && !i.destroyed) n += 1;
    return n;
  }

  // ---- frame --------------------------------------------------------------
  tick() {
    if (!this.running || this.ended || this.paused || this.userPaused) return;
    if (this.sleepPromise) return;

    if (this.pendingRestart) return this.reset();
    if (this.pendingRoom !== null) {
      const room = this.pendingRoom;
      this.pendingRoom = null;
      return this.changeRoom(room);
    }
    const snapshot = [...this.instances];
    for (const inst of snapshot) if (!inst.destroyed) this.fire(inst, EVENT.STEP, 1);

    for (const inst of [...this.instances]) {
      if (inst.destroyed) continue;
      for (let a = 0; a < inst.alarms.length; a += 1) {
        if (inst.alarms[a] > 0) {
          inst.alarms[a] -= 1;
          if (inst.alarms[a] === 0) {
            inst.alarms[a] = -1;
            this.fire(inst, EVENT.ALARM, a);
          }
        }
      }
    }

    this.fireInput();

    for (const inst of [...this.instances]) if (!inst.destroyed) this.fire(inst, EVENT.STEP, 0);

    this.applyMotion();

    for (const inst of [...this.instances]) {
      if (inst.destroyed) continue;
      this.fireCollisions(inst);
    }

    for (const inst of [...this.instances]) if (!inst.destroyed) this.fire(inst, EVENT.STEP, 2);

    for (const inst of this.instances) {
      const sp = this.sprites[inst.sprite];
      if (sp && inst.image_speed) {
        const n = sp.frames.length || 1;
        inst.image_index = (inst.image_index + inst.image_speed) % n;
      }
    }

    // image_index reset on sprite change is handled in action_sprite_set.
    this.updateCaption();
    this.ui?.onStats?.(this.stats());

    if (this.pendingRestart) {
      this.pendingRestart = false;
      this.reset();
      return;
    }
    if (this.pendingRoom !== null) {
      const next = this.pendingRoom;
      this.pendingRoom = null;
      this.changeRoom(next);
    }
  }

  clearInput() {
    this.keys.clear();
    this.keyPressed.clear();
    this.keyReleased.clear();
    this.mouseHeld = this.mousePressed = this.mouseReleased = false;
    this.pressPoint = null;
    for (const inst of this.instances) {
      if (inst.dragStart) {
        inst.vars.a = false;
        this.endDrag(inst);
      }
    }
  }

  fireInput() {
    const heldKeys = [...this.keys];
    const pressed = [...this.keyPressed];
    const released = [...this.keyReleased];
    const mouse = { x: this.mouseX, y: this.mouseY };
    for (const inst of [...this.instances]) {
      if (inst.destroyed) continue;
      const ev = inst.obj.ev;
      for (const key of heldKeys) if (ev.has(keyOf(EVENT.KEY, key))) this.fire(inst, EVENT.KEY, key);
      for (const key of pressed) if (ev.has(keyOf(EVENT.KEY_PRESS, key))) this.fire(inst, EVENT.KEY_PRESS, key);
      for (const key of released) if (ev.has(keyOf(EVENT.KEY_RELEASE, key))) this.fire(inst, EVENT.KEY_RELEASE, key);

      const inside = this.pointInside(inst, mouse);
      if (inside && !inst.mouseInside && ev.has(keyOf(EVENT.MOUSE, 10))) this.fire(inst, EVENT.MOUSE, 10);
      if (!inside && inst.mouseInside && ev.has(keyOf(EVENT.MOUSE, 11))) this.fire(inst, EVENT.MOUSE, 11);
      inst.mouseInside = inside;
      if (this.mousePressed && this.pointInside(inst, this.pressPoint || mouse) && ev.has(keyOf(EVENT.MOUSE, 4))) {
        this.beginDrag(inst);
        this.fire(inst, EVENT.MOUSE, 4);
      }
      if (inside || inst.dragStart) {
        if (this.mouseHeld && ev.has(keyOf(EVENT.MOUSE, 0))) this.fire(inst, EVENT.MOUSE, 0);
        if (this.mouseReleased && (!inst.obj.dragTarget || inst.dragStart) && ev.has(keyOf(EVENT.MOUSE, 7))) {
          this.snapDrag(inst);
          this.fire(inst, EVENT.MOUSE, 7);
          this.endDrag(inst);
        }
      }
    }
    this.keyPressed.clear();
    this.keyReleased.clear();
    this.mousePressed = false;
    this.mouseReleased = false;
  }

  // ---- collisions ---------------------------------------------------------
  rect(inst) {
    const sp = this.sprites[inst.sprite];
    if (!sp || !sp.frames.length) return null;
    const f = sp.frames[0];
    const w = f ? f.width : sp.frames[0]?.width || 0;
    let l = inst.x - sp.ox;
    let t = inst.y - sp.oy;
    let r = l + (f?.width || 0);
    let b = t + (f?.height || 0);
    if (sp.bbox && sp.bbox[1] > sp.bbox[0]) {
      l = inst.x - sp.ox + sp.bbox[0];
      r = inst.x - sp.ox + sp.bbox[1] + 1;
      t = inst.y - sp.oy + sp.bbox[2];
      b = inst.y - sp.oy + sp.bbox[3] + 1;
    }
    return { l, t, r, b };
  }

  overlaps(a, b) {
    const ra = this.rect(a);
    const rb = this.rect(b);
    if (!ra || !rb) return false;
    return ra.l < rb.r && ra.r > rb.l && ra.t < rb.b && ra.b > rb.t;
  }

  pointInside(inst, p) {
    const r = this.rect(inst);
    if (!r) return false;
    return p.x >= r.l && p.x <= r.r && p.y >= r.t && p.y <= r.b;
  }

  fireCollisions(inst) {
    const ev = inst.obj.ev;
    for (const [key] of ev) {
      const [type, sub] = key.split(":").map(Number);
      if (type !== EVENT.COLLIDE) continue;
      if (this.countObject(sub) === 0) continue;
      const hit = this.instances.find(
        (o) => o !== inst && o.obj.i === sub && !o.destroyed && this.overlaps(inst, o)
      );
      if (hit) {
        if (this.room.route?.[this.routeStep] === inst.obj.i && !this.sleepPromise && !this.paused) this.routeStep++;
        this.fire(inst, EVENT.COLLIDE, sub, hit);
      }
    }
  }

  solidOverlap(inst) {
    return this.instances.find(
      (o) => o !== inst && !o.destroyed && o.obj.solid && this.overlaps(inst, o)
    );
  }

  overlapsSolid(inst) {
    return !!this.solidOverlap(inst);
  }

  applyMotion() {
    for (const inst of [...this.instances]) {
      if (inst.destroyed) continue;
      if (inst.obj.solid) continue;
      if (!inst.hspeed && !inst.vspeed) continue;
      const fromX = inst.x;
      const fromY = inst.y;
      inst.x += inst.hspeed;
      inst.y += inst.vspeed;
      const hit = this.solidOverlap(inst);
      if (!hit) continue;
      // Report the contact, like the runner does, so a collision event can
      // stop the instance or bounce it away.
      this.fire(inst, EVENT.COLLIDE, hit.obj.i, hit);
      if (inst.destroyed) continue;
      // Still inside the solid afterwards means the move was blocked.
      if (this.overlaps(inst, hit)) {
        inst.x = fromX;
        inst.y = fromY;
      }
    }
  }

  // ---- dragging -----------------------------------------------------------
  // The original rooms want the piece dropped within 10 px of the slot centre.
  // Keep that rule, but help the player: a piece released over the right frame
  // clicks into place, and a piece released anywhere else returns home.
  beginDrag(inst) {
    if (!inst.obj.dragTarget) return;
    inst.dragStart = { x: inst.x, y: inst.y, depth: inst.depth };
    inst.depth = -1000;
  }

  snapDrag(inst) {
    const target = inst.obj.dragTarget;
    if (!target) return;
    inst.x = this.mouseX;
    inst.y = this.mouseY;
    const r = this.rect(inst);
    const radius = r ? Math.min(r.r - r.l, r.b - r.t) / 2 : 40;
    if (Math.hypot(this.mouseX - target.x, this.mouseY - target.y) <= radius) {
      inst.x = target.x;
      inst.y = target.y;
    }
  }

  endDrag(inst) {
    const start = inst.dragStart;
    if (!start) return;
    inst.dragStart = null;
    if (!inst.destroyed) {
      inst.x = start.x;
      inst.y = start.y;
      inst.depth = start.depth;
    }
  }

  // ---- events -------------------------------------------------------------
  fire(inst, type, sub, other = null) {
    const nodes = inst.obj.ev.get(keyOf(type, sub));
    if (!nodes || this.paused || this.sleepPromise || this.pendingRestart || this.pendingRoom !== null) return;
    const actions = this.run(inst, nodes, other, this.roomToken);
    const advance = () => {
      const next = actions.next();
      if (!next.done) next.value.then(advance);
    };
    advance();
  }

  actionTargets(inst, a, other) {
    if (!a.applies) return [inst];
    const t = a.appliesTo;
    if (t === -1 || t === null || t === undefined) return [inst];
    if (t === -2) return other ? [other] : [];
    if (t >= 100000) {
      const byId = this.instances.filter((i) => i.id === t && !i.destroyed);
      return byId;
    }
    return this.instances.filter((i) => i.obj.i === t && !i.destroyed);
  }

  *run(inst, nodes, other, token) {
    for (const node of nodes) {
      if (!this.running || this.ended || this.pendingRestart || token !== this.roomToken) return;
      if (node.type === "block") {
        yield* this.run(inst, node.body, other, token);
      } else if (node.type === "if") {
        const branch = node.conds.every(c => this.test(inst, c)) ? node.then : node.else;
        if (branch) yield* this.run(inst, branch, other, token);
      } else if (node.a.fn === "action_sleep") {
        yield this.sleep(Number(node.a.args[0]));
      } else {
        for (const target of this.actionTargets(inst, node.a, other)) {
          const wait = this.applySync(target, node.a);
          if (wait) yield wait;
        }
      }
    }
  }

  runSync(inst, nodes) {
    for (const node of nodes) {
      if (node.type === "block") this.runSync(inst, node.body);
      else if (node.type === "if") {
        let ok = true;
        for (const c of node.conds) {
          if (!this.test(inst, c)) {
            ok = false;
            break;
          }
        }
        if (ok) this.runSync(inst, node.then);
        else if (node.else) this.runSync(inst, node.else);
      } else {
        this.applySync(inst, node.a);
      }
    }
  }

  // ---- conditions ---------------------------------------------------------
  test(inst, a) {
    let result = true;
    const arg = (n) => this.value(a.args?.[n] ?? "0");
    switch (a.id) {
      case 404: { // if number of instances
        const count = this.countObject(Number(arg(0)));
        result = (COMPARE[Number(arg(2))] || COMPARE[0])(count, Number(arg(1)));
        break;
      }
      case 712: { // if lives
        result = (COMPARE[Number(arg(1))] || COMPARE[0])(this.lives, Number(arg(0)));
        break;
      }
      case 612: { // if variable
        const name = a.args[0];
        const v = inst.vars[name] ?? 0;
        result = (COMPARE[Number(a.args[2])] || COMPARE[0])(Number(v), Number(a.args[1]));
        break;
      }
      case 94: { // custom "if distance to point" library action
        result = this.execGml(inst, a.code, a.args) === true;
        break;
      }
      default:
        if (a.code) result = this.execGml(inst, a.code, a.args) === true;
        else result = true;
    }
    return a.inv ? !result : result;
  }

  value(v) {
    if (v === "true") return true;
    if (v === "false") return false;
    const n = Number(v);
    return Number.isNaN(n) ? v : n;
  }

  // ---- actions ------------------------------------------------------------
  applySync(inst, a) {
    switch (a.id) {
      case 611: // set variable
        inst.vars[a.args[0]] = this.value(a.args[1] ?? "0");
        return;
      case 603: // execute code
        this.execGml(inst, a.args[0] || "", []);
        return;
      case 107: // custom "set visible"
        inst.visible = this.value(a.args[0]) !== 0;
        return;
      default:
        break;
    }
    if (a.exec === 2 && a.code) {
      this.execGml(inst, a.code, a.args);
      return;
    }
    const fn = a.fn;
    const args = a.args || [];
    switch (fn) {
      case "action_move": {
        const mask = String(args[0] ?? "000010000");
        const speed = Number(args[1] || 0);
        const choices = [];
        for (let i = 0; i < 9; i += 1) if (mask[i] === "1") choices.push(DIRS[i]);
        const pick = choices.length > 1 ? choices[Math.floor(Math.random() * choices.length)] : choices[0] || [0, 0];
        if (pick[0] === 0 && pick[1] === 0) {
          inst.hspeed = 0;
          inst.vspeed = 0;
        } else {
          const angle = Math.atan2(-pick[1], pick[0]);
          inst.hspeed = Math.cos(angle) * speed;
          inst.vspeed = -Math.sin(angle) * speed;
          inst.direction = ((angle * 180) / Math.PI + 360) % 360;
        }
        inst.speed = speed;
        break;
      }
      case "action_move_to": {
        // The runner places the instance at the point (or offset when the
        // action is relative). Solid instances still block the step, which is
        // what keeps the walking games inside their walls.
        const rel = !!a.rel;
        const nx = rel ? inst.x + Number(args[0] || 0) : Number(args[0] || 0);
        const ny = rel ? inst.y + Number(args[1] || 0) : Number(args[1] || 0);
        const fromX = inst.x;
        const fromY = inst.y;
        inst.x = nx;
        inst.y = ny;
        const hit = this.solidOverlap(inst);
        if (hit && this.overlaps(inst, hit)) {
          inst.x = fromX;
          inst.y = fromY;
        }
        break;
      }
      case "action_move_start":
        inst.x = inst.xstart;
        inst.y = inst.ystart;
        break;
      case "action_bounce": {
        // reflect along the axis of least penetration and step out of the wall
        const solids = this.instances.filter(
          (o) => o !== inst && !o.destroyed && o.obj.solid && this.overlaps(inst, o)
        );
        const r = this.rect(inst);
        let best = null;
        for (const s of solids) {
          const rs = this.rect(s);
          if (!r || !rs) continue;
          const ox = Math.min(r.r, rs.r) - Math.max(r.l, rs.l);
          const oy = Math.min(r.b, rs.b) - Math.max(r.t, rs.t);
          if (ox <= 0 || oy <= 0) continue;
          if (!best || Math.min(ox, oy) > Math.min(best.ox, best.oy)) best = { s, ox, oy };
        }
        if (!best) break;
        if (best.ox < best.oy) {
          inst.hspeed = -inst.hspeed;
          inst.x += inst.x <= best.s.x ? -(best.ox + 1) : best.ox + 1;
        } else {
          inst.vspeed = -inst.vspeed;
          inst.y += inst.y <= best.s.y ? -(best.oy + 1) : best.oy + 1;
        }
        break;
      }
      case "action_sprite_set": {
        const idx = Number(args[0]);
        const sub = Number(args[1] ?? -1);
        const speed = Number(args[2] ?? 1);
        if (idx >= 0) inst.sprite = idx;
        // A subimage or speed of -1 keeps the current value, as in the runner;
        // resetting the frame here froze walk animations on every key step.
        if (sub >= 0) inst.image_index = sub;
        if (speed >= 0) inst.image_speed = speed;
        break;
      }
      case "action_sprite_color": {
        const color = cssColor(Number(args[0]));
        inst.tint = color === "rgb(255, 255, 255)" ? null : color;
        inst.alpha = Math.min(1, Math.max(0, Number(args[1] ?? 1)));
        break;
      }
      case "action_set_score": {
        const before = this.score;
        this.score = a.rel ? this.score + Number(args[0] || 0) : Number(args[0] || 0);
        const delta = this.score - before;
        if (delta) {
          this.addPopup(inst.x, inst.y - 12, `${delta > 0 ? "+" : ""}${delta}`, delta > 0);
          this.ui?.onStats?.(this.stats());
        }
        break;
      }
      case "action_set_life": {
        const before = this.lives;
        this.setLives(a.rel ? this.lives + Number(args[0] || 0) : Number(args[0] || 0));
        this.ui?.onStats?.(this.stats());
        if (this.lives < before) this.ui?.onHit?.(before - this.lives);
        break;
      }
      case "action_set_health":
        this.health = a.rel ? this.health + Number(args[0] || 0) : Number(args[0] || 0);
        break;
      case "action_if_life":
      case "action_if_number":
      case "action_if_variable":
        break;
      case "action_sound":
        this.playSound(Number(args[0]), Number(args[1]) !== 0);
        break;
      case "action_end_sound":
        this.stopSound(Number(args[0]));
        break;
      case "action_kill_object":
        this.destroy(inst);
        break;
      case "action_change_object": {
        const target = this.objects[Number(args[0])];
        if (target) {
          inst.obj = target;
          inst.name = target.name;
          inst.sprite = target.sprite;
          inst.depth = target.depth;
          inst.visible = target.visible;
          inst.image_index = 0;
          if (Number(args[1])) this.fire(inst, EVENT.CREATE, 0);
        }
        break;
      }
      case "action_next_room": {
        const order = this.data.roomOrder;
        const pos = order.indexOf(this.room.i);
        const next = pos >= 0 && pos + 1 < order.length ? order[pos + 1] : order[order.length - 1];
        this.pendingRoom = next;
        break;
      }
      case "action_another_room":
        this.pendingRoom = Number(args[0]);
        break;
      case "action_current_room":
        this.pendingRoom = this.room.i;
        break;
      case "action_restart_game":
        // Applied at the end of the step: a timer here would stall the game
        // while the tab is in the background.
        this.pendingRestart = true;
        break;
      case "action_end_game":
        this.ended = true;
        this.running = false;
        this.stopAllSounds();
        this.ui?.onGameOver?.("თამაში დასრულდა", this.score);
        break;
      case "action_sleep":
        // handled in apply()
        break;
      case "action_highscore_show": {
        const list = this.loadHighscores();
        list.push(this.score);
        list.sort((x, y) => y - x);
        const top = list.slice(0, 10);
        try { localStorage.setItem(this.highscoreKey(), JSON.stringify(top)); } catch { /* storage unavailable */ }
        return this.message({
          title: "საუკეთესო შედეგები",
          text: top.map((v, i) => `${i + 1}. ${v}`).join("\n"),
          buttonText: "კარგი",
        });
      }
      case "action_set_caption":
        this.captionParts = args;
        this.updateCaption();
        break;
      case "action_execute_script": {
        const script = this.scripts[Number(args[0])];
        if (script) return this.runScript(inst, script.source);
        break;
      }
      case "action_color":
        this.drawColor = cssColor(Number(args[0]));
        break;
      case "action_font": {
        const f = this.fonts[Number(args[0])];
        this.drawFont = `${f?.size || 16}px "Trebuchet MS", sans-serif`;
        break;
      }
      case "action_draw_score":
        this.drawText(String(this.score), Number(args[0]), Number(args[1]));
        break;
      case "action_draw_life":
        this.drawText(String(this.lives), Number(args[0]), Number(args[1]));
        break;
      case "action_draw_life_images": {
        const sp = this.sprites[Number(args[2])];
        if (!sp) break;
        const f = sp.frames[0];
        const w = (f?.width || 16) + 2;
        for (let i = 0; i < this.lives; i += 1) {
          this.drawSprite(Number(args[2]), 0, Number(args[0]) + i * w, Number(args[1]));
        }
        break;
      }
      case "action_draw_variable": {
        const v = inst.vars[args[0]] ?? 0;
        this.drawText(String(v), Number(args[1]), Number(args[2]));
        break;
      }
      default:
        if (a.code) this.execGml(inst, a.code, a.args);
        break;
    }
  }

  sleep(ms) {
    this.sleepPromise = new Promise(resolve => { this.sleepTimer = { remaining: ms, resolve }; });
    return this.sleepPromise;
  }

  finishSleep() {
    this.sleepTimer?.resolve();
    this.sleepTimer = null;
    this.sleepPromise = null;
  }

  message(options) {
    const token = this.roomToken;
    this.clearInput();
    this.paused = true;
    return Promise.resolve(this.ui?.showDialog?.(options)).then(() => {
      if (this.roomToken === token) this.paused = false;
    });
  }

  setLives(value) {
    this.lives = value;
    if (this.lives <= 0 && !this.noLives) {
      this.noLives = true;
      for (const inst of [...this.instances]) {
        if (!inst.destroyed) this.fire(inst, EVENT.OTHER, 6);
      }
    }
    if (this.lives > 0) this.noLives = false;
  }

  highscoreKey() {
    return `gm8.highscores.${this.data.game || "game"}`;
  }

  loadHighscores() {
    try {
      const scores = JSON.parse(localStorage.getItem(this.highscoreKey()) || "[]");
      return Array.isArray(scores) ? scores.filter(Number.isFinite) : [];
    } catch {
      return [];
    }
  }

  updateCaption() {
    if (!this.captionParts) return;
    const [f0, t0, f1, t1, f2, t2] = [
      this.captionParts[0], this.captionParts[1], this.captionParts[2],
      this.captionParts[3], this.captionParts[4], this.captionParts[5],
    ];
    // GM builds the caption by concatenating label/value pairs; keep the
    // values live and separate the pairs so the HUD stays readable.
    const segments = [
      `${t0 || ""}${Number(f0) ? this.score : ""}`.trim(),
      `${t1 || ""}${Number(f1) ? this.lives : ""}`.trim(),
      `${t2 || ""}${Number(f2) ? this.health : ""}`.trim(),
    ].filter(Boolean);
    this.ui?.setCaption?.(segments.length ? segments.join("   ") : "");
  }

  playSound(index, loop) {
    const s = this.sounds[index];
    if (!s || !s.audio) return;
    if (loop) {
      if (this.looping[index]) return;
      this.looping[index] = s.audio;
      s.audio.loop = true;
      s.audio.currentTime = 0;
      if (!this.muted) s.audio.play().catch(() => {});
      return;
    }
    if (this.muted) return;
    const node = s.audio.cloneNode();
    node.loop = false;
    node.volume = s.audio.volume;
    node.soundIndex = index;
    this.oneShots.add(node);
    const release = () => this.oneShots.delete(node);
    node.addEventListener("ended", release, { once: true });
    node.play().catch(release);
  }

  stopSound(index) {
    const loop = this.looping[index];
    if (loop) {
      loop.pause();
      loop.currentTime = 0;
      delete this.looping[index];
    }
    for (const node of this.oneShots) {
      if (node.soundIndex === index) {
        node.pause();
        this.oneShots.delete(node);
      }
    }
  }

  setMuted(muted) {
    this.muted = !!muted;
    for (const track of Object.values(this.looping)) {
      if (muted) track.pause();
      else track.play().catch(() => {});
    }
    if (muted) {
      for (const node of this.oneShots) node.pause();
      this.oneShots.clear();
    }
  }

  stopAllSounds() {
    for (const index of Object.keys(this.sounds)) this.stopSound(Number(index));
  }

  // ---- GML subset ---------------------------------------------------------
  // The ported games embed a handful of GML lines in "execute code" actions.
  // Scope is a Proxy so `x`, `visible`, `a`, `argument0`, `alarm[0]`... all work.
  execGml(inst, code, args) {
    if (!code) return true;
    const src = gmlToJs(code);
    const scope = this.makeScope(inst, args);
    try {
      const fn = new Function("$scope", `with ($scope) {\n${src}\n}`);
      return fn(scope);
    } catch (err) {
      this.gmlErrors = this.gmlErrors || new Set();
      if (!this.gmlErrors.has(code)) {
        this.gmlErrors.add(code);
        console.warn("GML action failed:", code, err);
      }
      return false;
    }
  }

  makeScope(inst, args) {
    const game = this;
    const builtins = {
      point_distance: (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1),
      string: (v) => String(v),
      real: (v) => Number(v),
      random: (n) => Math.random() * n,
      floor: Math.floor,
      ceil: Math.ceil,
      abs: Math.abs,
      sign: Math.sign,
      show_message: (t) => game.ui?.showDialog?.({ text: String(t), buttonText: "კარგი" }),
    };
    const specials = {
      x: [() => inst.x, (v) => { inst.x = v; }],
      y: [() => inst.y, (v) => { inst.y = v; }],
      visible: [() => inst.visible, (v) => { inst.visible = !!v; }],
      sprite_index: [() => inst.sprite, (v) => { inst.sprite = v; }],
      image_index: [() => inst.image_index, (v) => { inst.image_index = v; }],
      image_speed: [() => inst.image_speed, (v) => { inst.image_speed = v; }],
      hspeed: [() => inst.hspeed, (v) => { inst.hspeed = v; }],
      vspeed: [() => inst.vspeed, (v) => { inst.vspeed = v; }],
      direction: [() => inst.direction, (v) => { inst.direction = v; }],
      speed: [() => inst.speed, (v) => { inst.speed = v; }],
      depth: [() => inst.depth, (v) => { inst.depth = v; }],
      score: [() => game.score, (v) => { game.score = v; }],
      lives: [() => game.lives, (v) => { game.setLives(v); }],
      health: [() => game.health, (v) => { game.health = v; }],
      mouse_x: [() => game.mouseX],
      mouse_y: [() => game.mouseY],
      alarm: [() => inst.alarms],
      room_speed: [() => game.room?.speed || 30],
      room_width: [() => game.room?.w || 0],
      room_height: [() => game.room?.h || 0],
      argument_count: [() => args.length],
    };
    const target = {};
    return new Proxy(target, {
      has: () => true,
      get(_, prop) {
        if (typeof prop !== "string") return undefined;
        if (prop === "then") return undefined;
        if (prop in GM_CONSTANTS) return GM_CONSTANTS[prop];
        if (prop in builtins) return builtins[prop];
        if (prop === "$args") return args.map((v) => game.value(v));
        if (specials[prop]) return specials[prop][0]();
        if (prop in inst.vars) return inst.vars[prop];
        const m = /^argument(\d+)$/.exec(prop);
        if (m) return game.value(args[Number(m[1])] ?? "0");
        // asset identifiers used as arguments (backgrounds, sprites, fonts)
        if (game.sprites[prop] || game.backgrounds[prop]) return prop;
        return undefined;
      },
      set(_, prop, v) {
        if (specials[prop]?.[1]) {
          specials[prop][1](v);
          return true;
        }
        inst.vars[prop] = v;
        return true;
      },
    });
  }

  // ---- scripts (message boxes) -------------------------------------------
  runScript(inst, source) {
    const cfg = { bg: null, size: [320, 160], button: null, textColor: "rgb(255,255,255)", fontSize: 16, alpha: 1 };
    const calls = parseCalls(source);
    for (const call of calls) {
      switch (call.name) {
        case "message_background":
          cfg.bg = this.backgrounds[this.backgroundIndexByName(call.args[0])];
          break;
        case "message_size":
          cfg.size = [Number(call.args[0]) || 320, Number(call.args[1]) || 160];
          break;
        case "message_text_font":
          cfg.fontSize = Number(call.args[1]) || 16;
          cfg.textColor = cssColor(this.constValue(call.args[2]));
          break;
        case "message_button":
          cfg.button = this.spriteIndexByName(call.args[0]);
          break;
        case "message_alpha":
          cfg.alpha = Number(call.args[0]) || 1;
          break;
        case "show_message": {
          const text = String(call.args[0] ?? "").replace(/\r\n/g, "\n");
          const bg = cfg.bg;
          const button = cfg.button !== null ? this.sprites[cfg.button] : null;
          return this.message({
              title: this.data.game === "abo" ? "abo" : "",
              text,
              background: bg?.img || null,
              size: cfg.size,
              color: cfg.textColor,
              fontSize: cfg.fontSize,
              buttonImage: button?.frames?.[0] || null,
              buttonText: button ? "" : "კარგი",
            });
        }
        default:
          break;
      }
    }
  }

  constValue(v) {
    if (typeof v === "number") return v;
    if (typeof v === "string" && v in GM_CONSTANTS) return GM_CONSTANTS[v];
    return 0;
  }

  backgroundIndexByName(name) {
    const found = Object.values(this.backgrounds).find((b) => b.name === name);
    return found ? found.i : -1;
  }

  spriteIndexByName(name) {
    const found = Object.values(this.sprites).find((s) => s.name === name);
    return found ? found.i : null;
  }

  // ---- rendering ----------------------------------------------------------
  render() {
    if (!this.room) return;
    const ctx = this.ctx;
    const room = this.room;
    if (room.clear !== false) {
      const [r, g, b] = room.bg || [0, 0, 0, 255];
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(0, 0, room.w, room.h);
    }

    for (const layer of room.backgrounds) {
      if (!layer.visible || layer.foreground) continue;
      this.drawBackgroundLayer(layer);
    }
    for (const tile of room.tiles) {
      this.drawTile(tile);
    }

    const drawables = [...this.instances].sort((a, b) => b.depth - a.depth || a.id - b.id);
    for (const inst of drawables) {
      // Invisible instances are neither drawn nor given their Draw event.
      if (inst.destroyed || !inst.visible) continue;
      const nodes = inst.obj.ev.get(keyOf(EVENT.DRAW, 0));
      if (nodes) {
        this.runSync(inst, nodes);
      } else {
        this.drawInstance(inst);
      }
    }

    for (const layer of room.backgrounds) {
      if (!layer.visible || !layer.foreground) continue;
      this.drawBackgroundLayer(layer);
    }

    this.drawPopups();
    this.drawDropHint();
  }

  // While a piece is being dragged, outline the frame it would snap into.
  drawDropHint() {
    const ctx = this.ctx;
    for (const inst of this.instances) {
      if (!inst.dragStart || inst.destroyed) continue;
      const target = inst.obj.dragTarget;
      if (!target) continue;
      const r = this.rect(inst);
      if (!r) continue;
      const halfW = (r.r - r.l) / 2;
      const halfH = (r.b - r.t) / 2;
      const dist = Math.hypot(this.mouseX - target.x, this.mouseY - target.y);
      if (dist > Math.min(halfW, halfH)) continue;
      ctx.save();
      ctx.strokeStyle = "rgba(255, 214, 102, 0.95)";
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(target.x - halfW, target.y - halfH, halfW * 2, halfH * 2);
      ctx.restore();
    }
  }

  drawPopups() {
    const now = performance.now();
    this.popups = this.popups.filter((p) => now - p.born < 900);
    if (!this.popups.length) return;
    const ctx = this.ctx;
    for (const p of this.popups) {
      const t = (now - p.born) / 900;
      const y = p.y - 34 * t;
      ctx.save();
      ctx.globalAlpha = 1 - t * t;
      ctx.font = 'bold 22px "Trebuchet MS", sans-serif';
      ctx.textAlign = "center";
      ctx.lineWidth = 5;
      ctx.strokeStyle = "rgba(0, 0, 0, 0.6)";
      ctx.fillStyle = p.positive ? "#ffe27a" : "#ff9b9b";
      ctx.strokeText(p.text, p.x, y);
      ctx.fillText(p.text, p.x, y);
      ctx.restore();
    }
    ctx.textAlign = "start";
  }

  drawBackgroundLayer(layer) {
    const bg = this.backgrounds[layer.bg];
    if (!bg || !bg.img) return;
    const ctx = this.ctx;
    const room = this.room;
    const w = layer.stretch ? room.w : bg.w;
    const h = layer.stretch ? room.h : bg.h;
    if (layer.tile_h || layer.tile_v) {
      const stepX = layer.tile_h ? w : room.w + w;
      const stepY = layer.tile_v ? h : room.h + h;
      for (let y = layer.y; y < room.h; y += stepY) {
        for (let x = layer.x; x < room.w; x += stepX) {
          ctx.drawImage(bg.img, x, y, w, h);
          if (!layer.tile_h) break;
        }
        if (!layer.tile_v) break;
      }
      return;
    }
    ctx.drawImage(bg.img, layer.x, layer.y, w, h);
  }

  drawTile(tile) {
    const bg = this.backgrounds[tile.bg];
    if (!bg || !bg.img) return;
    this.ctx.drawImage(
      bg.img,
      tile.tx, tile.ty, tile.w, tile.h,
      tile.x, tile.y, tile.w * (tile.xs || 1), tile.h * (tile.ys || 1)
    );
  }

  drawInstance(inst) {
    this.drawSprite(inst.sprite, inst.image_index, inst.x, inst.y, inst.tint, inst.alpha, inst);
  }

  drawSprite(spriteIndex, frame, x, y, tint = null, alpha = 1, inst = null) {
    const sp = this.sprites[spriteIndex];
    if (!sp) return;
    const img = sp.frames[Math.floor(frame) % Math.max(1, sp.frames.length)] || sp.frames[0];
    if (!img) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = alpha ?? 1;
    const dx = x - sp.ox;
    const dy = y - sp.oy;
    if (tint) {
      ctx.drawImage(this.tintImage(img, tint), dx, dy);
    } else {
      ctx.drawImage(img, dx, dy);
    }
    ctx.restore();
  }

  tintImage(img, color) {
    this.tintCache = this.tintCache || new Map();
    const key = `${img.src}|${color}`;
    if (this.tintCache.has(key)) return this.tintCache.get(key);
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = "multiply";
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = "destination-in";
    g.drawImage(img, 0, 0);
    this.tintCache.set(key, c);
    return c;
  }

  drawText(text, x, y) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = this.drawColor;
    ctx.font = this.drawFont;
    ctx.textBaseline = "top";
    ctx.fillText(text, x, y);
    ctx.restore();
  }
}

// Translate the small GML dialect used by these games to JavaScript:
// newline-separated statements, brace-style `if` without parentheses, and
// `=` as equality inside conditions.
function gmlToJs(code) {
  let src = String(code).replace(/\r\n/g, "\n");
  // two statements on one line: "x=mouse_x y=mouse_y"
  src = src.replace(/([A-Za-z_]\w*(?:\[[^\]]+\])?)\s*=\s*([^=;{}\n]+?)\s+(?=[A-Za-z_]\w*\s*(?:[-+*/]?=))/g, "$1 = $2; ");
  src = src.replace(/\belse\s*\n\s*\{/g, "else {").replace(/\}\s*\n\s*else\b/g, "} else");
  src = fixIfConditions(src);
  src = src.replace(/\n/g, ";\n");
  src = src.replace(/\{;/g, "{");
  src = src.replace(/\}\s*;\s*else\b/g, "} else");
  src = src.replace(/;{2,}/g, ";");
  src = src.replace(/argument(\d+)/g, "$args[$1]");
  return src;
}

function matchParen(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === "(") depth += 1;
    else if (src[i] === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return src.length - 1;
}

function fixIfConditions(src) {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const isIf = src.startsWith("if", i) && !/[A-Za-z0-9_]/.test(src[i - 1] || " ") && !/[A-Za-z0-9_]/.test(src[i + 2] || " ");
    if (!isIf) {
      out += src[i];
      i += 1;
      continue;
    }
    out += "if";
    let j = i + 2;
    while (j < src.length && /\s/.test(src[j])) j += 1;
    let cond;
    let resume;
    if (src[j] === "(") {
      const close = matchParen(src, j);
      cond = src.slice(j + 1, close);
      resume = close + 1;
    } else {
      const brace = src.indexOf("{", j);
      cond = src.slice(j, brace < 0 ? src.length : brace);
      resume = brace < 0 ? src.length : brace;
    }
    cond = cond.replace(/\s+/g, " ").trim();
    // in GML a lone `=` is equality inside a condition
    cond = cond.replace(/(^|[^=!<>])=(?!=)/g, "$1==");
    out += `(${cond})`;
    // keep the branch block attached to the condition
    let k = resume;
    while (k < src.length && /\s/.test(src[k])) k += 1;
    if (src[k] === "{") {
      out += " {";
      i = k + 1;
    } else {
      i = k;
    }
  }
  return out;
}

// Parse GML calls from the message-box scripts: message_background(back),
// message_size(380,200), show_message('...') ...
function parseCalls(source) {
  const calls = [];
  let i = 0;
  const src = String(source);
  const skip = () => {
    while (i < src.length && /\s/.test(src[i])) i += 1;
  };
  while (i < src.length) {
    skip();
    const m = /^[A-Za-z_]\w*/.exec(src.slice(i));
    if (!m) {
      i += 1;
      continue;
    }
    const name = m[0];
    let j = i + name.length;
    while (j < src.length && /[ \t]/.test(src[j])) j += 1;
    if (src[j] !== "(") {
      i = j;
      continue;
    }
    let depth = 0;
    let k = j;
    const args = [];
    let cur = "";
    let inStr = null;
    for (; k < src.length; k += 1) {
      const ch = src[k];
      if (inStr) {
        if (ch === inStr) inStr = null;
        else cur += ch;
        continue;
      }
      if (ch === "'" || ch === '"') {
        inStr = ch;
        continue;
      }
      if (ch === "(") {
        depth += 1;
        if (depth === 1) continue;
      }
      if (ch === ")") {
        depth -= 1;
        if (depth === 0) {
          if (cur.trim()) args.push(parseValue(cur.trim()));
          k += 1;
          break;
        }
      }
      if (ch === "," && depth === 1) {
        args.push(parseValue(cur.trim()));
        cur = "";
        continue;
      }
      cur += ch;
    }
    calls.push({ name, args });
    i = k;
  }
  return calls;
}

function parseValue(token) {
  if (!token) return "";
  const n = Number(token);
  return Number.isNaN(n) ? token : n;
}
