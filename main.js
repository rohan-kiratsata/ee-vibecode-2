// Engineering Space Shooter - Core Scaffold
// Implements: game loop, player movement/shooting, basic enemies, collisions, scoring, HUD, start/restart

(() => {
  /** Canvas setup */
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  function resizeCanvas() {
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resizeCanvas);
  resizeCanvas();

  /** Simple audio engine (Web Audio) with optional sample playback */
  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.buffers = {};
      this.volume = 0.35;
    }
    init() {
      try {
        if (!this.ctx) {
          this.ctx = new (window.AudioContext || window.webkitAudioContext)();
          this.master = this.ctx.createGain();
          this.master.gain.value = this.volume;
          this.master.connect(this.ctx.destination);
        }
        if (this.ctx.state === "suspended") this.ctx.resume();
      } catch (_) {}
    }
    setVolume(v) {
      this.volume = Math.max(0, Math.min(1, v));
      if (this.master) this.master.gain.value = this.volume;
    }
    async loadSamples(map) {
      this.init();
      if (!this.ctx) return;
      const entries = Object.entries(map || {});
      await Promise.all(
        entries.map(async ([name, url]) => {
          try {
            const res = await fetch(url);
            const arr = await res.arrayBuffer();
            const buffer = await this.ctx.decodeAudioData(arr);
            this.buffers[name] = buffer;
          } catch (_) {}
        })
      );
    }
    playBuffer(name) {
      const buffer = this.buffers[name];
      if (!buffer || !this.ctx || !this.master) return false;
      const src = this.ctx.createBufferSource();
      const g = this.ctx.createGain();
      g.gain.value = 1;
      src.buffer = buffer;
      src.connect(g).connect(this.master);
      src.start();
      return true;
    }
    tone({
      freq = 440,
      type = "square",
      duration = 0.09,
      gain = 0.08,
      attack = 0.005,
      release = 0.08,
    } = {}) {
      if (!this.ctx || !this.master) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      g.gain.value = 0;
      g.gain.linearRampToValueAtTime(gain, now + attack);
      g.gain.linearRampToValueAtTime(0.0001, now + attack + duration + release);
      osc.connect(g).connect(this.master);
      osc.start(now);
      osc.stop(now + attack + duration + release + 0.02);
    }
    shoot() {
      if (!this.playBuffer("shoot"))
        this.tone({ freq: 720, type: "square", duration: 0.05, gain: 0.06 });
    }
    hit() {
      if (!this.playBuffer("hit"))
        this.tone({ freq: 200, type: "triangle", duration: 0.07, gain: 0.08 });
    }
    powerup() {
      if (!this.playBuffer("powerup")) {
        this.tone({ freq: 520, type: "sine", duration: 0.07, gain: 0.08 });
        setTimeout(
          () =>
            this.tone({ freq: 680, type: "sine", duration: 0.07, gain: 0.08 }),
          70
        );
      }
    }
    levelUp() {
      if (!this.playBuffer("levelup")) {
        this.tone({ freq: 440, type: "triangle", duration: 0.07, gain: 0.07 });
        setTimeout(
          () =>
            this.tone({
              freq: 660,
              type: "triangle",
              duration: 0.07,
              gain: 0.07,
            }),
          90
        );
        setTimeout(
          () =>
            this.tone({
              freq: 880,
              type: "triangle",
              duration: 0.07,
              gain: 0.07,
            }),
          180
        );
      }
    }
    gameOver() {
      if (!this.playBuffer("gameover"))
        this.tone({
          freq: 180,
          type: "sawtooth",
          duration: 0.22,
          gain: 0.1,
          release: 0.22,
        });
    }
  }
  const audio = new AudioEngine();

  // Broad user-gesture activation for audio
  let audioSamplesLoaded = false;
  function preloadUserAudio() {
    if (audioSamplesLoaded) return;
    audioSamplesLoaded = true;
    audio.loadSamples({
      shoot: "./shoot.mp3",
      hit: "./explosion.mp3",
    });
  }
  window.addEventListener("pointerdown", () => {
    audio.init();
    preloadUserAudio();
  });
  window.addEventListener("keydown", () => {
    audio.init();
    preloadUserAudio();
  });

  // Audio engine is defined above and instantiated as `audio`.

  /** Sprite loading and drawing */
  class SpriteStore {
    constructor() {
      this.images = {};
      this.loaded = false;
      this.loadAttempted = false;
    }
    loadOne(name, urls) {
      return new Promise((resolve) => {
        const list = Array.isArray(urls) ? urls : [urls];
        let idx = 0;
        const tryNext = () => {
          if (idx >= list.length) return resolve(false);
          const url = list[idx++];
          const img = new Image();
          img.onload = () => {
            this.images[name] = img;
            resolve(true);
          };
          img.onerror = () => tryNext();
          img.src = url;
        };
        tryNext();
      });
    }
    async loadMap(map) {
      if (this.loadAttempted) return this.loaded;
      this.loadAttempted = true;
      const entries = Object.entries(map);
      const results = await Promise.all(
        entries.map(([n, u]) => this.loadOne(n, u))
      );
      this.loaded = results.some(Boolean);
      return this.loaded;
    }
    has(name) {
      return !!this.images[name];
    }
    draw(name, ctx, x, y, w, h, alpha = 1) {
      const img = this.images[name];
      if (!img) return false;
      ctx.save();
      if (alpha !== 1) ctx.globalAlpha = alpha;
      ctx.drawImage(img, x, y, w, h);
      ctx.restore();
      return true;
    }
  }
  const sprites = new SpriteStore();

  const SPRITE_SOURCES = {
    player: ["./player.png", "./assets/sprites/player.png"],
    basic_bug: [
      "./bug.png",
      "./basic_bug.png",
      "./assets/sprites/basic_bug.png",
    ],
    circuit_overload: [
      "./circuit_overload.png",
      "./assets/sprites/circuit_overload.png",
    ],
    equation_swarm: [
      "./equation_swarm.png",
      "./assets/sprites/equation_swarm.png",
    ],
    powerup_triple: [
      "./powerup_triple.png",
      "./powerup_icon.png",
      "./assets/sprites/powerup_triple.png",
    ],
    powerup_speed: [
      "./powerup_speed.png",
      "./powerup_icon.png",
      "./assets/sprites/powerup_speed.png",
    ],
    powerup_shield: [
      "./powerup_shield.png",
      "./powerup_icon.png",
      "./assets/sprites/powerup_shield.png",
    ],
    flare: ["./flare.png", "./assets/sprites/flare.png"],
    shield_wing: ["./angelwing.png", "./assets/sprites/angelwing.png"],
    explosion: [
      "./explosion.png",
      "./explosion_ring.png",
      "./assets/sprites/explosion.png",
      "./assets/sprites/explosion_ring.png",
    ],
    meteor: ["./meteor.png", "./assets/sprites/meteor.png"],
  };

  (async () => {
    try {
      await sprites.loadMap(SPRITE_SOURCES);
    } catch (_) {}
  })();

  /** HUD elements */
  const scoreEl = document.getElementById("score");
  const powerupEl = document.getElementById("powerup");
  const integrityEl = document.getElementById("integrity");
  const overlayEl = document.getElementById("overlay");
  const overlayTextEl = document.getElementById("overlay-text");

  /** Input handling */
  const keysDown = new Set();
  let suppressSpaceRepeat = false;
  window.addEventListener("keydown", (e) => {
    if (
      ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)
    ) {
      e.preventDefault();
    }
    if (e.key === " ") {
      // prevent key repeat flood on some browsers
      if (suppressSpaceRepeat) return;
      suppressSpaceRepeat = true;
    }
    keysDown.add(e.key);
    if (e.key === "Enter") {
      if (gameState.status !== "playing") startGame();
      audio.init();
    }
  });
  window.addEventListener("keyup", (e) => {
    keysDown.delete(e.key);
    if (e.key === " ") suppressSpaceRepeat = false;
  });

  /** Types */
  /**
   * Player ship controlled by arrow keys and space to shoot
   */
  class Player {
    constructor(x, y) {
      this.x = x;
      this.y = y;
      this.width = 42;
      this.height = 34;
      this.baseSpeed = 320; // px/s
      this.speed = this.baseSpeed;
      this.color = "#4cc9f0";
      this.fireCooldownMs = 220;
      this.lastFiredMs = -Infinity;
      this.isAlive = true;
      this.trail = [];
      this.flareOffsetY = 26;
    }

    update(deltaSeconds, bounds) {
      const prevX = this.x;
      const prevY = this.y;
      const distance = this.speed * deltaSeconds;
      if (keysDown.has("ArrowLeft")) this.x -= distance;
      if (keysDown.has("ArrowRight")) this.x += distance;
      if (keysDown.has("ArrowUp")) this.y -= distance;
      if (keysDown.has("ArrowDown")) this.y += distance;
      // Clamp to bounds
      this.x = Math.max(0, Math.min(bounds.width - this.width, this.x));
      this.y = Math.max(0, Math.min(bounds.height - this.height, this.y));
      if (keysDown.has(" ")) {
        this.tryShoot();
      }
      // record trail for motion blur
      const now = performance.now();
      this.trail.push({ x: this.x, y: this.y, t: now });
      if (this.trail.length > 10) this.trail.shift();
      return this.x !== prevX || this.y !== prevY;
    }

    tryShoot() {
      const now = performance.now();
      if (now - this.lastFiredMs < this.fireCooldownMs) return;
      this.lastFiredMs = now;
      const centerX = this.x + this.width / 2;
      const y = this.y - 4;
      if (isTripleActive(now)) {
        spawnBullet(centerX, y);
        spawnBullet(centerX - 10, y);
        spawnBullet(centerX + 10, y);
      } else {
        spawnBullet(centerX, y);
      }
      audio.shoot();
      spawnHitParticles(centerX, this.y + 2, "#ffcf66", 8);
    }

    draw(ctx) {
      // Simple engineer craft: triangle + body
      const x = this.x;
      const y = this.y;
      ctx.save();
      ctx.translate(x, y);
      // Speed trail ghosts
      const now = performance.now();
      if (isSpeedActive(now) && this.trail.length > 2) {
        ctx.save();
        for (
          let i = this.trail.length - 1, k = 0;
          i >= 0 && k < 3;
          i -= 3, k++
        ) {
          const p = this.trail[i];
          const fade = 0.18 * (3 - k);
          ctx.globalAlpha = fade;
          ctx.fillStyle = this.color;
          ctx.beginPath();
          ctx.roundRect(p.x, p.y + 8, this.width, this.height - 8, 6);
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(p.x + this.width * 0.5, p.y);
          ctx.lineTo(p.x + this.width * 0.85, p.y + 12);
          ctx.lineTo(p.x + this.width * 0.15, p.y + 12);
          ctx.closePath();
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.restore();
      }
      // Try sprite first
      const drew = sprites.draw("player", ctx, 0, 0, this.width, this.height);
      if (!drew) {
        // Glow + vector fallback
        ctx.shadowColor = "rgba(76,201,240,0.45)";
        ctx.shadowBlur = 14;
        ctx.fillStyle = this.color;
        ctx.beginPath();
        ctx.roundRect(0, 8, this.width, this.height - 8, 6);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(this.width * 0.5, 0);
        ctx.lineTo(this.width * 0.85, 12);
        ctx.lineTo(this.width * 0.15, 12);
        ctx.closePath();
        ctx.fill();
      }
      // Exhaust
      ctx.shadowBlur = 0;
      if (
        !sprites.draw(
          "flare",
          ctx,
          this.width * 0.34,
          this.flareOffsetY,
          this.width * 0.32,
          18
        )
      ) {
        const exhaustHeight = 10 + Math.random() * 6;
        const grad = ctx.createLinearGradient(
          this.width * 0.5,
          this.height,
          this.width * 0.5,
          this.height + exhaustHeight
        );
        grad.addColorStop(0, "rgba(255,185,0,0.9)");
        grad.addColorStop(1, "rgba(255,0,0,0.2)");
        ctx.fillStyle = grad;
        ctx.fillRect(
          this.width * 0.4,
          this.height,
          this.width * 0.2,
          exhaustHeight
        );
      }
      // Shield wing if active
      if (gameState.effects.shield) {
        if (!sprites.draw("shield_wing", ctx, -18, 4, 18, 22)) {
          ctx.save();
          ctx.shadowColor = "rgba(116,192,252,0.55)";
          ctx.shadowBlur = 16;
          ctx.strokeStyle = "#74c0fc";
          ctx.lineWidth = 3;
          ctx.globalAlpha = 0.9;
          ctx.beginPath();
          ctx.arc(
            this.width * 0.5,
            this.height * 0.5 + 6,
            Math.max(this.width, this.height) * 0.7,
            0,
            Math.PI * 2
          );
          ctx.stroke();
          ctx.restore();
        }
      }
      ctx.restore();
    }
  }

  /** Bullet traveling upward */
  class Bullet {
    constructor(x, y) {
      this.x = x - 2;
      this.y = y;
      this.width = 4;
      this.height = 14;
      this.speed = 540; // px/s
      this.color = "#f72585";
      this.active = true;
    }
    update(deltaSeconds) {
      this.y -= this.speed * deltaSeconds;
      if (this.y + this.height < 0) this.active = false;
    }
    draw(ctx) {
      ctx.save();
      ctx.shadowColor = "rgba(247,37,133,0.45)";
      ctx.shadowBlur = 10;
      ctx.fillStyle = this.color;
      ctx.fillRect(this.x, this.y, this.width, this.height);
      ctx.restore();
    }
  }

  /** Basic enemy descending straight down (Basic Bug) */
  class BasicBug {
    constructor(x, y, speed) {
      this.x = x;
      this.y = y;
      this.width = 36;
      this.height = 28;
      this.speed = speed; // px/s
      this.color = "#72efdd";
      this.active = true;
      this.points = 10;
    }
    update(deltaSeconds, bounds) {
      this.y += this.speed * deltaSeconds;
      if (this.y > bounds.height + 40) this.active = false;
    }
    draw(ctx) {
      // Try sprite; fallback to vector
      if (
        !sprites.draw("basic_bug", ctx, this.x, this.y, this.width, this.height)
      ) {
        ctx.save();
        ctx.shadowColor = "rgba(114,239,221,0.4)";
        ctx.shadowBlur = 12;
        ctx.fillStyle = this.color;
        ctx.beginPath();
        ctx.roundRect(this.x, this.y, this.width, this.height, 6);
        ctx.fill();
        ctx.strokeStyle = this.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(this.x + 6, this.y);
        ctx.quadraticCurveTo(this.x - 2, this.y - 10, this.x + 6, this.y - 8);
        ctx.moveTo(this.x + this.width - 6, this.y);
        ctx.quadraticCurveTo(
          this.x + this.width + 2,
          this.y - 10,
          this.x + this.width - 6,
          this.y - 8
        );
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  /** Zig-zagging enemy (Circuit Overload) */
  class CircuitOverload {
    constructor(x, y, speed) {
      this.x = x;
      this.y = y;
      this.width = 34;
      this.height = 26;
      this.speed = speed; // vertical speed
      this.hz = 1.6 + Math.random() * 1.2; // zig frequency
      this.amp = 60 + Math.random() * 40; // horizontal amplitude
      this.age = 0;
      this.phase = Math.random() * Math.PI * 2;
      this.color = "#ffe066";
      this.active = true;
      this.points = 16;
    }
    update(deltaSeconds, bounds) {
      this.age += deltaSeconds;
      this.y += this.speed * deltaSeconds;
      this.x +=
        Math.sin(this.phase + this.age * this.hz * Math.PI * 2) *
        140 *
        deltaSeconds;
      // clamp horizontally but keep zig feel
      if (this.x < -20 || this.x > bounds.width + 20) this.active = false;
      if (this.y > bounds.height + 40) this.active = false;
    }
    draw(ctx) {
      if (
        !sprites.draw(
          "circuit_overload",
          ctx,
          this.x,
          this.y,
          this.width,
          this.height
        )
      ) {
        ctx.save();
        ctx.shadowColor = "rgba(255,224,102,0.35)";
        ctx.shadowBlur = 10;
        ctx.fillStyle = this.color;
        ctx.beginPath();
        ctx.roundRect(this.x, this.y, this.width, this.height, 5);
        ctx.fill();
        ctx.strokeStyle = this.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          const lx = this.x + 4 + i * 8;
          ctx.moveTo(lx, this.y + this.height);
          ctx.lineTo(lx, this.y + this.height + 6);
        }
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(this.x + 6, this.y + 6);
        ctx.lineTo(this.x + 14, this.y + 12);
        ctx.lineTo(this.x + 22, this.y + 6);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  /** Splitting enemy (Equation Swarm big) */
  class EquationSwarm {
    constructor(x, y, speed) {
      this.x = x;
      this.y = y;
      this.width = 42;
      this.height = 30;
      this.speed = speed;
      this.active = true;
      this.points = 22;
      this.color = "#b197fc";
    }
    update(deltaSeconds, bounds) {
      this.y += this.speed * deltaSeconds;
      if (this.y > bounds.height + 50) this.active = false;
    }
    onHit() {
      // Split into two smaller shards
      const children = [];
      const left = new EquationShard(
        this.x + 4,
        this.y + 6,
        this.speed + 40,
        -120
      );
      const right = new EquationShard(
        this.x + this.width - 20,
        this.y + 6,
        this.speed + 40,
        120
      );
      children.push(left, right);
      return children;
    }
    draw(ctx) {
      if (
        !sprites.draw(
          "equation_swarm",
          ctx,
          this.x,
          this.y,
          this.width,
          this.height
        )
      ) {
        ctx.save();
        ctx.shadowColor = "rgba(177,151,252,0.35)";
        ctx.shadowBlur = 12;
        ctx.fillStyle = this.color;
        ctx.beginPath();
        ctx.roundRect(this.x, this.y, this.width, this.height, 6);
        ctx.fill();
        ctx.strokeStyle = "#1b1e34";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(this.x + 10, this.y + 12);
        ctx.lineTo(this.x + this.width - 10, this.y + 12);
        ctx.moveTo(this.x + 10, this.y + 18);
        ctx.lineTo(this.x + this.width - 10, this.y + 18);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  class EquationShard {
    constructor(x, y, speed, vx) {
      this.x = x;
      this.y = y;
      this.width = 18;
      this.height = 18;
      this.speed = speed;
      this.vx = vx; // lateral burst
      this.age = 0;
      this.active = true;
      this.points = 8;
      this.color = "#e599f7";
    }
    update(deltaSeconds, bounds) {
      this.age += deltaSeconds;
      // ease lateral velocity
      const lateral = this.vx * Math.exp(-2.5 * this.age);
      this.x += lateral * deltaSeconds;
      this.y += this.speed * deltaSeconds;
      if (this.y > bounds.height + 40) this.active = false;
      if (this.x < -30 || this.x > bounds.width + 30) this.active = false;
    }
    draw(ctx) {
      ctx.save();
      ctx.shadowColor = "rgba(229,153,247,0.35)";
      ctx.shadowBlur = 10;
      ctx.fillStyle = this.color;
      ctx.beginPath();
      ctx.roundRect(this.x, this.y, this.width, this.height, 4);
      ctx.fill();
      // small dot glyphs
      ctx.fillStyle = "#1b1e34";
      ctx.fillRect(this.x + 6, this.y + 8, 2, 2);
      ctx.fillRect(this.x + 10, this.y + 8, 2, 2);
      ctx.restore();
    }
  }

  /** Background data streams */
  class DataStream {
    constructor(x, speed, length) {
      this.x = x;
      this.y = -length;
      this.speed = speed;
      this.length = length;
    }
    update(deltaSeconds, bounds) {
      this.y += this.speed * deltaSeconds;
      if (this.y > bounds.height) {
        this.y = -this.length - Math.random() * 200;
      }
    }
    draw(ctx, bounds) {
      ctx.save();
      const grad = ctx.createLinearGradient(
        this.x,
        this.y,
        this.x,
        this.y + this.length
      );
      grad.addColorStop(0, "rgba(21,134,255,0)");
      grad.addColorStop(0.2, "rgba(21,134,255,0.25)");
      grad.addColorStop(1, "rgba(21,134,255,0.02)");
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(this.x, Math.max(0, this.y));
      ctx.lineTo(this.x, Math.min(bounds.height, this.y + this.length));
      ctx.stroke();
      ctx.restore();
    }
  }

  /** Game state and helpers */
  const gameState = {
    status: "ready", // 'ready' | 'playing' | 'over'
    player: null,
    bullets: [],
    enemies: [],
    powerups: [],
    particles: [],
    score: 0,
    integrity: "Stable",
    powerup: "None",
    level: 1,
    nextLevelScore: 120,
    lastSpawnMs: 0,
    spawnEveryMs: 900,
    minSpawnMs: 300,
    spawnAcceleration: 0.15, // lowers interval gradually
    backgroundStreams: [],
    effects: {
      tripleUntilMs: 0,
      speedUntilMs: 0,
      shield: false,
    },
    uiFlash: { text: "", untilMs: 0 },
  };

  function updateHud() {
    scoreEl.textContent = String(gameState.score);
    powerupEl.textContent = getHudPowerupString(performance.now());
    integrityEl.textContent = gameState.integrity;
  }

  function getHudPowerupString(now) {
    const parts = [];
    if (gameState.effects.shield) parts.push("Shield");
    if (isTripleActive(now)) {
      const s = Math.max(
        0,
        Math.ceil((gameState.effects.tripleUntilMs - now) / 1000)
      );
      parts.push(`Triple (${s}s)`);
    }
    if (isSpeedActive(now)) {
      const s = Math.max(
        0,
        Math.ceil((gameState.effects.speedUntilMs - now) / 1000)
      );
      parts.push(`Speed (${s}s)`);
    }
    return parts.length ? parts.join(" + ") : "None";
  }

  function isTripleActive(now) {
    return now < gameState.effects.tripleUntilMs;
  }
  function isSpeedActive(now) {
    return now < gameState.effects.speedUntilMs;
  }

  /** Power-up entity */
  class PowerUp {
    constructor(x, y, type) {
      this.x = x - 12;
      this.y = y;
      this.width = 24;
      this.height = 24;
      this.speed = 120;
      this.type = type; // 'triple' | 'speed' | 'shield'
      this.active = true;
    }
    update(deltaSeconds, bounds) {
      this.y += this.speed * deltaSeconds;
      if (this.y > bounds.height + 40) this.active = false;
    }
    draw(ctx) {
      const key =
        this.type === "triple"
          ? "powerup_triple"
          : this.type === "speed"
          ? "powerup_speed"
          : "powerup_shield";
      if (!sprites.draw(key, ctx, this.x, this.y, this.width, this.height)) {
        ctx.save();
        let color = "#fff";
        if (this.type === "triple") color = "#ff6b6b";
        else if (this.type === "speed") color = "#51cf66";
        else if (this.type === "shield") color = "#74c0fc";
        ctx.shadowColor = color.replace(")", ",0.35)").replace("rgb", "rgba");
        ctx.shadowBlur = 12;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(this.x, this.y, this.width, this.height, 6);
        ctx.fill();
        ctx.fillStyle = "#0b1027";
        if (this.type === "triple") {
          ctx.fillRect(this.x + 6, this.y + 6, 3, 12);
          ctx.fillRect(this.x + 11, this.y + 4, 3, 16);
          ctx.fillRect(this.x + 16, this.y + 6, 3, 12);
        } else if (this.type === "speed") {
          ctx.beginPath();
          ctx.moveTo(this.x + 8, this.y + 6);
          ctx.lineTo(this.x + 16, this.y + 12);
          ctx.lineTo(this.x + 8, this.y + 18);
          ctx.closePath();
          ctx.fill();
        } else if (this.type === "shield") {
          ctx.beginPath();
          ctx.arc(this.x + 12, this.y + 12, 6, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
  }

  function setOverlay(message, show) {
    overlayTextEl.textContent = message;
    overlayEl.classList.toggle("hidden", !show);
  }

  function startGame() {
    // Reset state
    gameState.status = "playing";
    const bounds = { width: canvas.clientWidth, height: canvas.clientHeight };
    gameState.player = new Player(bounds.width / 2 - 21, bounds.height - 100);
    gameState.bullets = [];
    gameState.enemies = [];
    gameState.powerups = [];
    gameState.particles = [];
    gameState.score = 0;
    gameState.integrity = "Stable";
    gameState.powerup = "None";
    gameState.level = 1;
    gameState.nextLevelScore = 120;
    gameState.lastSpawnMs = performance.now();
    gameState.spawnEveryMs = 900;
    gameState.effects.tripleUntilMs = 0;
    gameState.effects.speedUntilMs = 0;
    gameState.effects.shield = false;
    gameState.uiFlash.text = "";
    gameState.uiFlash.untilMs = 0;
    if (gameState.backgroundStreams.length === 0) initBackgroundStreams();
    updateHud();
    setOverlay("", false);
  }

  function gameOver() {
    gameState.status = "over";
    gameState.integrity = "Failure";
    updateHud();
    setOverlay(`System Failure\nScore: ${gameState.score}`, true);
    audio.gameOver();
  }

  function spawnBullet(x, y) {
    gameState.bullets.push(new Bullet(x, y));
  }

  function spawnEnemy() {
    const bounds = { width: canvas.clientWidth, height: canvas.clientHeight };
    const x = Math.random() * (bounds.width - 36);
    let speed = 80 + Math.random() * 120 + Math.min(200, gameState.score * 0.1);
    speed += gameState.level * 10;
    // Weighted selection by progression
    const r = Math.random();
    const score = gameState.score;
    let enemy;
    if (score < 60) {
      if (r < 0.65) enemy = new BasicBug(x, -40, speed);
      else if (r < 0.95) enemy = new CircuitOverload(x, -40, speed * 0.9);
      else enemy = new EquationSwarm(x, -40, speed * 0.8);
    } else if (score < 180) {
      if (r < 0.45) enemy = new BasicBug(x, -40, speed);
      else if (r < 0.85) enemy = new CircuitOverload(x, -40, speed * 0.95);
      else enemy = new EquationSwarm(x, -40, speed * 0.85);
    } else {
      if (r < 0.3) enemy = new BasicBug(x, -40, speed);
      else if (r < 0.7) enemy = new CircuitOverload(x, -40, speed);
      else enemy = new EquationSwarm(x, -40, speed * 0.9);
    }
    gameState.enemies.push(enemy);
  }

  function initBackgroundStreams() {
    const bounds = { width: canvas.clientWidth, height: canvas.clientHeight };
    const streamCount = Math.max(18, Math.floor(bounds.width / 60));
    gameState.backgroundStreams = [];
    for (let i = 0; i < streamCount; i++) {
      const x = Math.random() * bounds.width;
      const speed = 40 + Math.random() * 120;
      const len = 60 + Math.random() * 200;
      const s = new DataStream(x, speed, len);
      s.y = Math.random() * bounds.height;
      gameState.backgroundStreams.push(s);
    }
  }

  /** Collision detection helpers */
  function rectsOverlap(a, b) {
    return (
      a.x < b.x + b.width &&
      a.x + a.width > b.x &&
      a.y < b.y + b.height &&
      a.y + a.height > b.y
    );
  }

  function applyPowerUp(type, now) {
    if (type === "triple") {
      gameState.effects.tripleUntilMs =
        Math.max(gameState.effects.tripleUntilMs, now) + 8000;
    } else if (type === "speed") {
      gameState.effects.speedUntilMs =
        Math.max(gameState.effects.speedUntilMs, now) + 6000;
    } else if (type === "shield") {
      gameState.effects.shield = true;
    }
    updateHud();
    audio.powerup();
  }

  function maybeDropPowerUp(enemy) {
    const dropChance = 0.18;
    if (Math.random() > dropChance) return;
    const types = ["triple", "speed", "shield"]; // weights
    const weights = [0.45, 0.35, 0.2];
    const r = Math.random();
    let acc = 0;
    let chosen = types[0];
    for (let i = 0; i < types.length; i++) {
      acc += weights[i];
      if (r <= acc) {
        chosen = types[i];
        break;
      }
    }
    const px = enemy.x + enemy.width / 2;
    const py = enemy.y + enemy.height / 2;
    gameState.powerups.push(new PowerUp(px, py, chosen));
  }

  /** Particle system for hit effects */
  class Particle {
    constructor(x, y, color) {
      this.x = x;
      this.y = y;
      this.vx = (Math.random() - 0.5) * 280;
      this.vy = (Math.random() - 0.6) * 260;
      this.life = 0.5 + Math.random() * 0.4;
      this.age = 0;
      this.size = 2 + Math.random() * 3;
      this.spin = (Math.random() - 0.5) * 10;
      this.rotation = Math.random() * Math.PI;
      this.color = color || "#9be1ff";
      this.active = true;
    }
    update(dt, bounds) {
      this.age += dt;
      if (this.age >= this.life) {
        this.active = false;
        return;
      }
      this.vy += 480 * dt;
      this.vx *= 0.985;
      this.vy *= 0.985;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.rotation += this.spin * dt;
      if (this.y > bounds.height + 30) this.active = false;
    }
    draw(ctx) {
      const alpha = Math.max(0, 1 - this.age / this.life);
      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.rotate(this.rotation);
      ctx.globalAlpha = alpha * 0.9;
      ctx.fillStyle = this.color;
      ctx.fillRect(
        -this.size * 0.6,
        -this.size * 0.2,
        this.size,
        this.size * 0.4
      );
      ctx.restore();
    }
  }

  function spawnHitParticles(ex, ey, color, count = 14) {
    for (let i = 0; i < count; i++) {
      gameState.particles.push(new Particle(ex, ey, color));
    }
  }

  function levelUp(now) {
    gameState.level += 1;
    gameState.spawnEveryMs = Math.max(
      gameState.minSpawnMs,
      Math.floor(gameState.spawnEveryMs * 0.86)
    );
    gameState.minSpawnMs = Math.max(
      200,
      Math.floor(gameState.minSpawnMs * 0.96)
    );
    gameState.spawnAcceleration = Math.min(
      0.25,
      gameState.spawnAcceleration + 0.02
    );
    gameState.nextLevelScore += 120 + Math.floor(gameState.level * 30);
    gameState.uiFlash.text = `LEVEL ${gameState.level}`;
    gameState.uiFlash.untilMs = now + 1500;
    audio.levelUp();
  }

  /** Main loop */
  let lastTime = performance.now();
  function loop(now) {
    const bounds = { width: canvas.clientWidth, height: canvas.clientHeight };
    const deltaSeconds = Math.min(0.033, (now - lastTime) / 1000);
    lastTime = now;

    // Clear
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);

    // Background
    for (const s of gameState.backgroundStreams) {
      s.update(deltaSeconds, bounds);
      s.draw(ctx, bounds);
    }

    if (gameState.status === "playing") {
      // Effects: update player speed based on boost
      gameState.player.speed = isSpeedActive(now)
        ? gameState.player.baseSpeed * 1.6
        : gameState.player.baseSpeed;
      // Player
      gameState.player.update(deltaSeconds, bounds);
      gameState.player.draw(ctx);

      // Bullets
      for (const b of gameState.bullets) {
        b.update(deltaSeconds);
        b.draw(ctx);
      }
      gameState.bullets = gameState.bullets.filter((b) => b.active);

      // Enemies
      for (const e of gameState.enemies) {
        e.update(deltaSeconds, bounds);
        e.draw(ctx);
      }
      gameState.enemies = gameState.enemies.filter((e) => e.active);

      // Power-ups
      for (const p of gameState.powerups) {
        p.update(deltaSeconds, bounds);
        p.draw(ctx);
      }
      gameState.powerups = gameState.powerups.filter((p) => p.active);

      // Spawn new enemies over time, slightly accelerating
      const sinceSpawn = now - gameState.lastSpawnMs;
      if (sinceSpawn >= gameState.spawnEveryMs) {
        spawnEnemy();
        gameState.lastSpawnMs = now;
        gameState.spawnEveryMs = Math.max(
          gameState.minSpawnMs,
          gameState.spawnEveryMs * (1 - gameState.spawnAcceleration * 0.1)
        );
      }

      // Collisions: bullets vs enemies
      for (const e of gameState.enemies) {
        for (const b of gameState.bullets) {
          if (!e.active || !b.active) continue;
          if (rectsOverlap(e, b)) {
            e.active = false;
            b.active = false;
            gameState.score += e.points;
            audio.hit();
            const ex = e.x + e.width / 2;
            const ey = e.y + e.height / 2;
            spawnHitParticles(ex, ey, "#9be1ff", 16);
            // Try sprite explosion overlay
            if (sprites.has("explosion")) {
              ctx.save();
              ctx.globalAlpha = 0.9;
              sprites.draw("explosion", ctx, ex - 24, ey - 24, 48, 48);
              ctx.restore();
            }
            // split behavior
            if (typeof e.onHit === "function") {
              const children = e.onHit();
              if (children && Array.isArray(children)) {
                for (const c of children) gameState.enemies.push(c);
              }
            }
            // drop chance
            maybeDropPowerUp(e);
          }
        }
      }
      updateHud();

      // Collisions: player vs enemies
      for (const e of gameState.enemies) {
        if (!e.active) continue;
        if (rectsOverlap(e, gameState.player)) {
          if (gameState.effects.shield) {
            // absorb one hit
            gameState.effects.shield = false;
            e.active = false;
            updateHud();
          } else {
            gameOver();
          }
          break;
        }
      }

      // Collisions: player vs powerups
      for (const p of gameState.powerups) {
        if (!p.active) continue;
        if (rectsOverlap(p, gameState.player)) {
          p.active = false;
          applyPowerUp(p.type, now);
        }
      }

      // Level progression
      if (gameState.score >= gameState.nextLevelScore) {
        levelUp(now);
      }
    } else {
      // Draw idle player silhouette in ready state
      if (gameState.status === "ready") {
        const idlePlayer = new Player(
          bounds.width / 2 - 21,
          bounds.height - 120
        );
        idlePlayer.draw(ctx);
      }
    }

    // Particles update/draw
    for (const part of gameState.particles) {
      part.update(deltaSeconds, bounds);
      part.draw(ctx);
    }
    gameState.particles = gameState.particles.filter((p) => p.active);

    // UI flash (level up)
    const nowMs = performance.now();
    if (gameState.uiFlash.text && nowMs < gameState.uiFlash.untilMs) {
      ctx.save();
      ctx.globalAlpha =
        Math.max(0, (gameState.uiFlash.untilMs - nowMs) / 1500) * 0.9;
      ctx.fillStyle = "#e6f1ff";
      ctx.shadowColor = "rgba(21,134,255,0.35)";
      ctx.shadowBlur = 14;
      ctx.font = "700 28px Orbitron, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(gameState.uiFlash.text, canvas.clientWidth / 2, 64);
      ctx.restore();
    }

    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  // Initial overlay message
  setOverlay("Engineering Space Shooter", true);
  updateHud();
})();
