/* ============================================
   🐍 Snakey — Game Engine
   ============================================ */

(function () {
  'use strict';

  // ── DOM Elements ──
  const canvas   = document.getElementById('game-canvas');
  const ctx      = canvas.getContext('2d');
  const container= document.getElementById('game-container');
  const overlay  = document.getElementById('overlay');
  const overlayTitle    = document.getElementById('overlay-title');
  const overlaySubtitle = document.getElementById('overlay-subtitle');
  const overlayScoreSection = document.getElementById('overlay-score-section');
  const finalScoreEl    = document.getElementById('final-score');
  const newBestEl       = document.getElementById('new-best');
  const playBtn         = document.getElementById('play-btn');
  const playBtnText     = document.getElementById('play-btn-text');
  const hintText        = document.getElementById('hint-text');
  const scoreEl         = document.getElementById('score');
  const bestScoreEl     = document.getElementById('best-score');
  const scoreBox        = document.getElementById('score-box');
  const pauseIndicator  = document.getElementById('pause-indicator');
  const pauseBtn        = document.getElementById('pause-btn');
  const pauseBtnIcon    = document.getElementById('pause-btn-icon');
  const resumeBtn       = document.getElementById('resume-btn');

  // ── Constants ──
  const GRID_SIZE     = 20;       // number of cells
  const BASE_SPEED    = 250;      // ms per tick at start (nice and slow)
  const MIN_SPEED     = 120;      // fastest tick (kid-friendly reaction time)
  const SPEED_STEP    = 3;        // ms faster per food eaten
  const INITIAL_LENGTH= 3;

  // Bomb settings
  const BOMB_WARN_MS    = 2000;   // 2-second warning before detonation
  const BOMB_FIRST_AT   = 5;      // first bomb appears after this many food eaten
  const BOMB_INTERVAL   = 4;      // a new bomb every N food eaten after the first
  const BOMB_BLAST_R    = 1;      // blast radius in cells (1 = 3×3 area)

  // ── Colors ──
  const COLORS = {
    gridLine:   'rgba(74, 222, 128, 0.04)',
    snakeHead:  '#4ade80',
    snakeBody:  '#22c55e',
    snakeTail:  '#16a34a',
    headGlow:   'rgba(74, 222, 128, 0.5)',
    eye:        '#0f1923',
    eyeWhite:   '#e8f0f8',
    food:       '#f472b6',
    foodGlow:   'rgba(244, 114, 182, 0.5)',
    foodInner:  '#fb7cc3',
    bomb:       '#f59e0b',
    bombDark:   '#b45309',
    bombWarn:   'rgba(239, 68, 68, 0.25)',
    bombWarnBright: 'rgba(239, 68, 68, 0.55)',
    bombGlow:   'rgba(245, 158, 11, 0.5)',
    explosion:  '#ef4444',
    explosionB: '#f97316',
  };

  // ── Game State ──
  let cellSize, offsetX, offsetY;
  let snake, direction, nextDirection, food;
  let score, bestScore, speed;
  let gameLoop, isRunning, isPaused, isGameOver;
  let foodPulse = 0;
  let particles = [];
  let screenShake = 0;

  // Bomb state: array of { x, y, spawnTime, detonated }
  let bombs = [];
  let foodEaten = 0;          // tracks total food eaten for bomb scheduling
  let lastBombTime = 0;       // timestamp of last bomb spawn

  // ── Initialize ──
  bestScore = parseInt(localStorage.getItem('snakey-best') || '0', 10);
  bestScoreEl.textContent = bestScore;

  // ── Canvas Sizing ──
  function resizeCanvas() {
    const rect = container.getBoundingClientRect();
    const dpr  = window.devicePixelRatio || 1;
    const size = Math.min(rect.width, rect.height);

    canvas.style.width  = size + 'px';
    canvas.style.height = size + 'px';
    canvas.width  = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    cellSize = Math.floor(size / GRID_SIZE);
    offsetX  = Math.floor((size - cellSize * GRID_SIZE) / 2);
    offsetY  = Math.floor((size - cellSize * GRID_SIZE) / 2);
  }

  window.addEventListener('resize', () => {
    resizeCanvas();
    if (!isRunning) draw();
  });
  resizeCanvas();

  // ── Game Logic ──
  function resetGame() {
    const mid = Math.floor(GRID_SIZE / 2);
    snake = [];
    for (let i = 0; i < INITIAL_LENGTH; i++) {
      snake.push({ x: mid - i, y: mid });
    }
    direction     = { x: 1, y: 0 };
    nextDirection = { x: 1, y: 0 };
    score    = 0;
    speed    = BASE_SPEED;
    isPaused = false;
    isGameOver = false;
    particles = [];
    screenShake = 0;
    bombs = [];
    foodEaten = 0;
    lastBombTime = 0;
    scoreEl.textContent = '0';
    spawnFood();
  }

  function spawnFood() {
    const occupied = new Set(snake.map(s => s.x + ',' + s.y));
    // Also avoid bomb centers and their blast zones
    for (const b of bombs) {
      for (let dy = -BOMB_BLAST_R; dy <= BOMB_BLAST_R; dy++) {
        for (let dx = -BOMB_BLAST_R; dx <= BOMB_BLAST_R; dx++) {
          occupied.add((b.x + dx) + ',' + (b.y + dy));
        }
      }
    }
    let pos;
    do {
      pos = {
        x: Math.floor(Math.random() * GRID_SIZE),
        y: Math.floor(Math.random() * GRID_SIZE),
      };
    } while (occupied.has(pos.x + ',' + pos.y));
    food = pos;
  }

  // ── Bomb Logic ──
  function spawnBomb() {
    const occupied = new Set(snake.map(s => s.x + ',' + s.y));
    occupied.add(food.x + ',' + food.y);
    // Avoid existing bomb blast zones
    for (const b of bombs) {
      for (let dy = -BOMB_BLAST_R - 1; dy <= BOMB_BLAST_R + 1; dy++) {
        for (let dx = -BOMB_BLAST_R - 1; dx <= BOMB_BLAST_R + 1; dx++) {
          occupied.add((b.x + dx) + ',' + (b.y + dy));
        }
      }
    }
    // Pick a position with room for the 3×3 zone (stay 1 cell from edges)
    let pos, attempts = 0;
    do {
      pos = {
        x: BOMB_BLAST_R + Math.floor(Math.random() * (GRID_SIZE - 2 * BOMB_BLAST_R)),
        y: BOMB_BLAST_R + Math.floor(Math.random() * (GRID_SIZE - 2 * BOMB_BLAST_R)),
      };
      attempts++;
    } while (occupied.has(pos.x + ',' + pos.y) && attempts < 100);

    if (attempts < 100) {
      bombs.push({
        x: pos.x,
        y: pos.y,
        spawnTime: Date.now(),
        detonated: false,
      });
    }
  }

  function updateBombs() {
    const now = Date.now();
    for (let i = bombs.length - 1; i >= 0; i--) {
      const b = bombs[i];
      const elapsed = now - b.spawnTime;

      if (!b.detonated && elapsed >= BOMB_WARN_MS) {
        // DETONATE!
        b.detonated = true;

        // Check if any snake segment is inside the 3×3 blast zone
        for (const seg of snake) {
          if (Math.abs(seg.x - b.x) <= BOMB_BLAST_R &&
              Math.abs(seg.y - b.y) <= BOMB_BLAST_R) {
            // Spawn explosion particles before game over
            spawnExplosionParticles(b.x, b.y);
            gameOver();
            return;
          }
        }

        // Explosion particles even if snake survives
        spawnExplosionParticles(b.x, b.y);
        // Remove after detonation
        bombs.splice(i, 1);
      }
    }
  }

  function spawnExplosionParticles(gx, gy) {
    const cx = offsetX + gx * cellSize + cellSize / 2;
    const cy = offsetY + gy * cellSize + cellSize / 2;
    for (let i = 0; i < 20; i++) {
      const angle = (Math.PI * 2 / 20) * i + Math.random() * 0.3;
      const spd = 2 + Math.random() * 5;
      particles.push({
        x: cx, y: cy,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        life: 1,
        color: Math.random() > 0.5 ? COLORS.explosion : COLORS.explosionB,
        size: 3 + Math.random() * 4,
      });
    }
  }

  function tick() {
    direction = { ...nextDirection };
    const head = {
      x: snake[0].x + direction.x,
      y: snake[0].y + direction.y,
    };

    // Wall collision
    if (head.x < 0 || head.x >= GRID_SIZE || head.y < 0 || head.y >= GRID_SIZE) {
      gameOver();
      return;
    }

    // Self collision
    for (let i = 0; i < snake.length; i++) {
      if (snake[i].x === head.x && snake[i].y === head.y) {
        gameOver();
        return;
      }
    }

    snake.unshift(head);

    // Check if head enters an active bomb blast zone
    for (const b of bombs) {
      if (!b.detonated &&
          Math.abs(head.x - b.x) <= BOMB_BLAST_R &&
          Math.abs(head.y - b.y) <= BOMB_BLAST_R) {
        // Snake walked into a bomb's center cell — instant death
        if (head.x === b.x && head.y === b.y) {
          spawnExplosionParticles(b.x, b.y);
          gameOver();
          return;
        }
      }
    }

    // Food collision
    if (head.x === food.x && head.y === food.y) {
      score++;
      foodEaten++;
      speed = Math.max(MIN_SPEED, BASE_SPEED - score * SPEED_STEP);
      scoreEl.textContent = score;

      // Pop animation on score box
      scoreBox.classList.add('pop');
      setTimeout(() => scoreBox.classList.remove('pop'), 200);

      // Burst particles
      spawnParticles(food.x, food.y);

      // Maybe spawn a bomb
      if (foodEaten >= BOMB_FIRST_AT &&
          (foodEaten - BOMB_FIRST_AT) % BOMB_INTERVAL === 0) {
        spawnBomb();
      }

      spawnFood();
      clearInterval(gameLoop);
      gameLoop = setInterval(tick, speed);
    } else {
      snake.pop();
    }

    // Update bomb timers & check detonations
    updateBombs();

    draw();
  }

  function gameOver() {
    isRunning  = false;
    isGameOver = true;
    clearInterval(gameLoop);
    screenShake = 8;

    // Animate shake
    let shakeFrames = 0;
    function shakeAnim() {
      if (shakeFrames < 10) {
        screenShake = (10 - shakeFrames) * 0.8;
        draw();
        shakeFrames++;
        requestAnimationFrame(shakeAnim);
      } else {
        screenShake = 0;
        draw();
        showGameOver();
      }
    }
    requestAnimationFrame(shakeAnim);
  }

  function showGameOver() {
    let isNewBest = false;
    if (score > bestScore) {
      bestScore = score;
      localStorage.setItem('snakey-best', bestScore.toString());
      bestScoreEl.textContent = bestScore;
      isNewBest = true;
    }

    overlayTitle.textContent = 'Game Over';
    overlaySubtitle.textContent = 'Better luck next time!';
    overlayScoreSection.classList.remove('hidden');
    finalScoreEl.textContent = score;
    newBestEl.classList.toggle('hidden', !isNewBest);
    playBtnText.textContent = 'Play Again';
    hintText.textContent = 'Use arrow keys or swipe to move';
    pauseBtn.classList.add('hidden');
    overlay.classList.add('visible');
  }

  // ── Particles ──
  function spawnParticles(gx, gy) {
    const cx = offsetX + gx * cellSize + cellSize / 2;
    const cy = offsetY + gy * cellSize + cellSize / 2;
    for (let i = 0; i < 10; i++) {
      const angle = (Math.PI * 2 / 10) * i + Math.random() * 0.4;
      const speed = 1.5 + Math.random() * 3;
      particles.push({
        x: cx, y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 1,
        color: Math.random() > 0.5 ? COLORS.food : COLORS.foodInner,
        size: 2 + Math.random() * 3,
      });
    }
  }

  function updateParticles() {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.life -= 0.035;
      if (p.life <= 0) particles.splice(i, 1);
    }
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.globalAlpha = p.life;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ── Rendering ──
  function draw() {
    const w = canvas.width / (window.devicePixelRatio || 1);
    const h = canvas.height / (window.devicePixelRatio || 1);

    ctx.save();

    // Screen shake
    if (screenShake > 0) {
      const sx = (Math.random() - 0.5) * screenShake * 2;
      const sy = (Math.random() - 0.5) * screenShake * 2;
      ctx.translate(sx, sy);
    }

    // Background
    ctx.fillStyle = '#111d28';
    ctx.fillRect(0, 0, w, h);

    // Grid
    ctx.strokeStyle = COLORS.gridLine;
    ctx.lineWidth = 0.5;
    for (let i = 0; i <= GRID_SIZE; i++) {
      const x = offsetX + i * cellSize;
      const y = offsetY + i * cellSize;
      ctx.beginPath();
      ctx.moveTo(x, offsetY);
      ctx.lineTo(x, offsetY + GRID_SIZE * cellSize);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(offsetX, y);
      ctx.lineTo(offsetX + GRID_SIZE * cellSize, y);
      ctx.stroke();
    }

    // Bombs (draw before food and snake so they appear underneath)
    const now = Date.now();
    for (const b of bombs) {
      if (b.detonated) continue;
      const elapsed = now - b.spawnTime;
      const warnProgress = Math.min(1, elapsed / BOMB_WARN_MS); // 0→1
      const bx = offsetX + b.x * cellSize + cellSize / 2;
      const by = offsetY + b.y * cellSize + cellSize / 2;

      // ── 3×3 Danger zone ──
      const flashSpeed = 3 + warnProgress * 12; // flashes faster near detonation
      const flashAlpha = 0.12 + 0.25 * (0.5 + 0.5 * Math.sin(now * flashSpeed / 1000));
      const zoneAlpha = flashAlpha * warnProgress;

      for (let dy = -BOMB_BLAST_R; dy <= BOMB_BLAST_R; dy++) {
        for (let dx = -BOMB_BLAST_R; dx <= BOMB_BLAST_R; dx++) {
          const zx = b.x + dx;
          const zy = b.y + dy;
          if (zx < 0 || zx >= GRID_SIZE || zy < 0 || zy >= GRID_SIZE) continue;
          const px = offsetX + zx * cellSize;
          const py = offsetY + zy * cellSize;

          // Fill the danger cell
          ctx.fillStyle = `rgba(239, 68, 68, ${zoneAlpha})`;
          ctx.fillRect(px + 1, py + 1, cellSize - 2, cellSize - 2);

          // Border for the cell
          ctx.strokeStyle = `rgba(239, 68, 68, ${zoneAlpha + 0.1})`;
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 1, py + 1, cellSize - 2, cellSize - 2);
        }
      }

      // ── Bomb body ──
      const bombR = cellSize * 0.35;
      // Glow that intensifies
      ctx.shadowColor = COLORS.bombGlow;
      ctx.shadowBlur = 8 + warnProgress * 16;

      // Bomb circle
      ctx.fillStyle = COLORS.bomb;
      ctx.beginPath();
      ctx.arc(bx, by, bombR, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      // Dark top half for 3D look
      ctx.fillStyle = COLORS.bombDark;
      ctx.beginPath();
      ctx.arc(bx, by, bombR, Math.PI, Math.PI * 2);
      ctx.fill();

      // Fuse spark — small white dot that blinks
      const sparkOn = Math.sin(now * 0.015) > 0;
      if (sparkOn) {
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(bx, by - bombR - 3, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // ⚠ icon in center
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.font = `bold ${Math.round(cellSize * 0.4)}px ${getComputedStyle(document.body).fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('💣', bx, by + 1);

      // Countdown text above bomb
      const remaining = Math.max(0, BOMB_WARN_MS - elapsed);
      const secLeft = (remaining / 1000).toFixed(1);
      ctx.fillStyle = warnProgress > 0.7 ? '#ef4444' : '#fbbf24';
      ctx.font = `bold ${Math.round(cellSize * 0.45)}px ${getComputedStyle(document.body).fontFamily}`;
      ctx.fillText(secLeft + 's', bx, by - bombR - 10);
    }

    // Food
    if (food) {
      foodPulse += 0.08;
      const fx = offsetX + food.x * cellSize + cellSize / 2;
      const fy = offsetY + food.y * cellSize + cellSize / 2;
      const baseFoodR = cellSize * 0.35;
      const pulseR = baseFoodR + Math.sin(foodPulse) * 2;

      // Glow
      const glow = ctx.createRadialGradient(fx, fy, 0, fx, fy, cellSize);
      glow.addColorStop(0, COLORS.foodGlow);
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(fx, fy, cellSize, 0, Math.PI * 2);
      ctx.fill();

      // Food circle
      ctx.fillStyle = COLORS.food;
      ctx.beginPath();
      ctx.arc(fx, fy, pulseR, 0, Math.PI * 2);
      ctx.fill();

      // Shine
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.arc(fx - pulseR * 0.25, fy - pulseR * 0.25, pulseR * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Snake
    if (snake && snake.length > 0) {
      const r = cellSize * 0.42;

      // Draw body from tail to head
      for (let i = snake.length - 1; i >= 0; i--) {
        const seg = snake[i];
        const cx = offsetX + seg.x * cellSize + cellSize / 2;
        const cy = offsetY + seg.y * cellSize + cellSize / 2;

        const t = i / Math.max(1, snake.length - 1); // 0 = head, 1 = tail
        const segR = r * (1 - t * 0.2); // slightly smaller toward tail

        if (i === 0) {
          // ── Head ──
          // Glow
          ctx.shadowColor = COLORS.headGlow;
          ctx.shadowBlur = 14;
          ctx.fillStyle = COLORS.snakeHead;
          ctx.beginPath();
          ctx.arc(cx, cy, segR, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;

          // Eyes
          const eyeOffsetX = direction.x * segR * 0.3;
          const eyeOffsetY = direction.y * segR * 0.3;
          const eyeSpreadX = -direction.y * segR * 0.35;
          const eyeSpreadY = direction.x * segR * 0.35;
          const eyeR = segR * 0.22;

          // Eye whites
          ctx.fillStyle = COLORS.eyeWhite;
          ctx.beginPath();
          ctx.arc(cx + eyeOffsetX + eyeSpreadX, cy + eyeOffsetY + eyeSpreadY, eyeR, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(cx + eyeOffsetX - eyeSpreadX, cy + eyeOffsetY - eyeSpreadY, eyeR, 0, Math.PI * 2);
          ctx.fill();

          // Pupils
          const pupilR = eyeR * 0.55;
          ctx.fillStyle = COLORS.eye;
          ctx.beginPath();
          ctx.arc(cx + eyeOffsetX + eyeSpreadX + direction.x * pupilR * 0.4,
                  cy + eyeOffsetY + eyeSpreadY + direction.y * pupilR * 0.4,
                  pupilR, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(cx + eyeOffsetX - eyeSpreadX + direction.x * pupilR * 0.4,
                  cy + eyeOffsetY - eyeSpreadY + direction.y * pupilR * 0.4,
                  pupilR, 0, Math.PI * 2);
          ctx.fill();

        } else {
          // ── Body ──
          // Interpolate color
          const bodyT = i / Math.max(1, snake.length - 1);
          const r1 = parseInt(COLORS.snakeBody.slice(1, 3), 16);
          const g1 = parseInt(COLORS.snakeBody.slice(3, 5), 16);
          const b1 = parseInt(COLORS.snakeBody.slice(5, 7), 16);
          const r2 = parseInt(COLORS.snakeTail.slice(1, 3), 16);
          const g2 = parseInt(COLORS.snakeTail.slice(3, 5), 16);
          const b2 = parseInt(COLORS.snakeTail.slice(5, 7), 16);

          const cr = Math.round(r1 + (r2 - r1) * bodyT);
          const cg = Math.round(g1 + (g2 - g1) * bodyT);
          const cb = Math.round(b1 + (b2 - b1) * bodyT);

          ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
          ctx.beginPath();
          ctx.arc(cx, cy, segR, 0, Math.PI * 2);
          ctx.fill();

          // Subtle highlight on top
          ctx.fillStyle = 'rgba(255,255,255,0.1)';
          ctx.beginPath();
          ctx.arc(cx - segR * 0.15, cy - segR * 0.2, segR * 0.45, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Particles
    updateParticles();
    drawParticles();

    ctx.restore();
  }

  // ── Animation loop for food pulse & particles when game is running ──
  let animFrame;
  function animLoop() {
    if (isRunning && !isPaused) {
      draw();
    }
    animFrame = requestAnimationFrame(animLoop);
  }
  animLoop();

  // ── Start Game ──
  function startGame() {
    overlay.classList.remove('visible');
    pauseIndicator.classList.add('hidden');
    pauseBtn.classList.remove('hidden');
    updatePauseBtnIcon(false);
    resetGame();
    isRunning = true;
    gameLoop = setInterval(tick, speed);
  }

  playBtn.addEventListener('click', startGame);

  // ── Keyboard Controls ──
  document.addEventListener('keydown', (e) => {
    if (!isRunning) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        startGame();
      }
      return;
    }

    if (e.key === ' ' || e.key === 'Escape') {
      e.preventDefault();
      togglePause();
      return;
    }

    if (isPaused) return;

    switch (e.key) {
      case 'ArrowUp':
      case 'w':
      case 'W':
        e.preventDefault();
        if (direction.y !== 1) nextDirection = { x: 0, y: -1 };
        break;
      case 'ArrowDown':
      case 's':
      case 'S':
        e.preventDefault();
        if (direction.y !== -1) nextDirection = { x: 0, y: 1 };
        break;
      case 'ArrowLeft':
      case 'a':
      case 'A':
        e.preventDefault();
        if (direction.x !== 1) nextDirection = { x: -1, y: 0 };
        break;
      case 'ArrowRight':
      case 'd':
      case 'D':
        e.preventDefault();
        if (direction.x !== -1) nextDirection = { x: 1, y: 0 };
        break;
    }
  });

  // ── Pause ──
  function togglePause() {
    if (!isRunning || isGameOver) return;
    isPaused = !isPaused;
    if (isPaused) {
      clearInterval(gameLoop);
      pauseIndicator.classList.remove('hidden');
      // Pause active bomb timers by storing elapsed time
      const now = Date.now();
      for (const b of bombs) {
        if (!b.detonated) b._pausedElapsed = now - b.spawnTime;
      }
    } else {
      // Resume bomb timers from where they left off
      const now = Date.now();
      for (const b of bombs) {
        if (!b.detonated && b._pausedElapsed !== undefined) {
          b.spawnTime = now - b._pausedElapsed;
          delete b._pausedElapsed;
        }
      }
      gameLoop = setInterval(tick, speed);
      pauseIndicator.classList.add('hidden');
    }
    updatePauseBtnIcon(isPaused);
  }

  function updatePauseBtnIcon(paused) {
    if (paused) {
      // Show play triangle
      pauseBtnIcon.innerHTML = '<polygon points="6,4 20,12 6,20"/>';
    } else {
      // Show pause bars
      pauseBtnIcon.innerHTML = '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>';
    }
  }

  // Pause button in header
  pauseBtn.addEventListener('click', (e) => {
    e.preventDefault();
    togglePause();
  });

  // Resume button inside pause overlay
  resumeBtn.addEventListener('click', (e) => {
    e.preventDefault();
    if (isPaused) togglePause();
  });

  // ── Touch / Swipe Controls ──
  let touchStartX, touchStartY;
  const SWIPE_THRESHOLD = 20;

  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    const touch = e.touches[0];
    touchStartX = touch.clientX;
    touchStartY = touch.clientY;
  }, { passive: false });

  canvas.addEventListener('touchend', (e) => {
    e.preventDefault();
    if (!isRunning || isPaused) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - touchStartX;
    const dy = touch.clientY - touchStartY;

    if (Math.abs(dx) < SWIPE_THRESHOLD && Math.abs(dy) < SWIPE_THRESHOLD) return;

    if (Math.abs(dx) > Math.abs(dy)) {
      if (dx > 0 && direction.x !== -1) nextDirection = { x: 1, y: 0 };
      else if (dx < 0 && direction.x !== 1) nextDirection = { x: -1, y: 0 };
    } else {
      if (dy > 0 && direction.y !== -1) nextDirection = { x: 0, y: 1 };
      else if (dy < 0 && direction.y !== 1) nextDirection = { x: 0, y: -1 };
    }
  }, { passive: false });

  // ── D-Pad Mobile Buttons ──
  function bindDpad(id, dir) {
    const btn = document.getElementById(id);
    btn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (!isRunning || isPaused) return;
      if (dir.x !== 0 && direction.x !== -dir.x) nextDirection = dir;
      if (dir.y !== 0 && direction.y !== -dir.y) nextDirection = dir;
      btn.classList.add('pressed');
    }, { passive: false });
    btn.addEventListener('touchend', (e) => {
      e.preventDefault();
      btn.classList.remove('pressed');
    }, { passive: false });
    btn.addEventListener('mousedown', () => {
      if (!isRunning || isPaused) return;
      if (dir.x !== 0 && direction.x !== -dir.x) nextDirection = dir;
      if (dir.y !== 0 && direction.y !== -dir.y) nextDirection = dir;
    });
  }

  bindDpad('btn-up',    { x: 0,  y: -1 });
  bindDpad('btn-down',  { x: 0,  y: 1 });
  bindDpad('btn-left',  { x: -1, y: 0 });
  bindDpad('btn-right', { x: 1,  y: 0 });

  // ── Initial draw ──
  resetGame();
  draw();

})();
