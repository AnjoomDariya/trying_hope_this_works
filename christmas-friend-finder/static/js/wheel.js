(() => {
  const bootstrapEl = document.getElementById("wheel-bootstrap");
  const canvas = document.getElementById("wheel-canvas");
  const confettiCanvas = document.getElementById("confetti-canvas");
  const spinBtn = document.getElementById("spin-btn");
  const ctaWrap = document.getElementById("wheel-cta-wrap");
  const errorBox = document.getElementById("wheel-error");
  const pointerEl = document.getElementById("wheel-pointer");
  const poolCaption = document.getElementById("pool-caption");
  const switchLink = document.getElementById("switch-user-link");
  const soundToggle = document.getElementById("sound-toggle");
  const soundIcon = document.getElementById("sound-icon");
  const soundLabel = document.getElementById("sound-label");
  const resultSection = document.getElementById("wheel-result-section");
  const revealedFriendNameEl = document.getElementById("revealed-friend-name");

  if (!bootstrapEl || !canvas || !spinBtn) return;

  const bootstrap = JSON.parse(bootstrapEl.textContent || "{}");
  let availableCount = Math.max(0, Number(bootstrap.available_count || 0));
  let slots = [];
  let rotation = -Math.PI / 2;
  let isSpinning = false;
  let hasCompletedDraw = false;
  let soundEnabled = true;
  let audioCtx = null;

  // Neutral festive placeholder words solely for blurred visual texture on unrevealed slices.
  // Real remaining participant names are never sent to the frontend.
  const MASK_WORDS = [
    "SecretName",
    "HolidayPal",
    "Christmas",
    "Snowflake",
    "Mistletoe",
    "Yuletide",
    "NorthPole",
    "Starlight",
  ];

  // Festive palette: deep red, forest green, warm gold, cranberry, emerald, cream
  const SLICE_PALETTE = [
    { fill: "#A61C28", text: "#FDF6E9" },
    { fill: "#174E33", text: "#FDF6E9" },
    { fill: "#E2B242", text: "#3B130B" },
    { fill: "#7A1320", text: "#FDF6E9" },
    { fill: "#236846", text: "#FDF6E9" },
    { fill: "#F5E7CC", text: "#4B1419" },
  ];

  const blurredSpriteCache = new Map();

  function buildSlots(count) {
    const next = [];
    for (let i = 0; i < count; i += 1) {
      next.push({
        maskWord: MASK_WORDS[i % MASK_WORDS.length],
        revealedName: null,
      });
    }
    return next;
  }

  slots = buildSlots(availableCount);

  function getSliceColors(count) {
    if (count === 0) return [];
    const colors = [];
    for (let i = 0; i < count; i += 1) {
      let idx = i % SLICE_PALETTE.length;
      if (i === count - 1 && count > 1 && idx === 0) {
        idx = 2; // Avoid matching slice 0 color on wrap-around
      }
      colors.push(SLICE_PALETTE[idx]);
    }
    return colors;
  }

  function getBlurredTextSprite(label, color, fontSize, maxWidth) {
    const key = `${label}|${color}|${fontSize.toFixed(1)}|${Math.round(maxWidth)}`;
    if (blurredSpriteCache.has(key)) {
      return blurredSpriteCache.get(key);
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const padX = 18;
    const padY = 14;
    const cssW = Math.ceil(maxWidth + padX * 2);
    const cssH = Math.ceil(fontSize * 1.4 + padY * 2);

    const sprite = document.createElement("canvas");
    sprite.width = cssW * dpr;
    sprite.height = cssH * dpr;
    const sctx = sprite.getContext("2d");
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const fontSpec = `700 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
    sctx.font = fontSpec;
    sctx.textAlign = "right";
    sctx.textBaseline = "middle";

    if (typeof sctx.filter === "string") {
      sctx.filter = "blur(6.5px)";
      sctx.fillStyle = color;
      sctx.globalAlpha = 0.88;
      sctx.fillText(label, cssW - padX, cssH / 2, maxWidth);
      sctx.filter = "none";
    } else {
      // Offscreen downscale/upscale fallback blur when ctx.filter is unavailable
      const micro = document.createElement("canvas");
      micro.width = Math.max(8, Math.floor(cssW / 5));
      micro.height = Math.max(6, Math.floor(cssH / 5));
      const mctx = micro.getContext("2d");
      mctx.scale(1 / 5, 1 / 5);
      mctx.font = fontSpec;
      mctx.fillStyle = color;
      mctx.textAlign = "right";
      mctx.textBaseline = "middle";
      mctx.fillText(label, cssW - padX, cssH / 2, maxWidth);
      sctx.imageSmoothingEnabled = true;
      sctx.globalAlpha = 0.85;
      sctx.drawImage(micro, 0, 0, cssW, cssH);
    }

    const entry = { canvas: sprite, cssW, cssH, padX };
    blurredSpriteCache.set(key, entry);
    return entry;
  }

  function ensureAudioContext() {
    if (!soundEnabled) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTickSound() {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(760, now);
      osc.frequency.exponentialRampToValueAtTime(320, now + 0.035);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.045);
    } catch (_e) {
      // Ignore audio failures silently
    }
  }

  function playWinChime() {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        const now = ctx.currentTime + i * 0.09;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.11, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.5);
      });
    } catch (_e) {
      // Ignore audio failures silently
    }
  }

  if (soundToggle) {
    soundToggle.addEventListener("click", () => {
      soundEnabled = !soundEnabled;
      soundToggle.setAttribute("aria-pressed", String(soundEnabled));
      if (soundIcon) soundIcon.textContent = soundEnabled ? "🔔" : "🔕";
      if (soundLabel) soundLabel.textContent = soundEnabled ? "Sound On" : "Muted";
    });
  }

  function showError(message) {
    errorBox.textContent = message;
    errorBox.classList.remove("hidden");
  }

  function clearError() {
    errorBox.textContent = "";
    errorBox.classList.add("hidden");
  }

  function updateCaption() {
    if (!poolCaption) return;
    const count = slots.length;
    poolCaption.textContent =
      count > 0
        ? `${count} mystery Christmas friend${count === 1 ? "" : "s"} on the wheel`
        : "No available Christmas friends remain.";
  }

  function fitText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let clipped = text;
    while (clipped.length > 2 && ctx.measureText(`${clipped}…`).width > maxWidth) {
      clipped = clipped.slice(0, -1);
    }
    return `${clipped}…`;
  }

  function drawWheel() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssSize = canvas.clientWidth || 400;
    const targetPx = Math.floor(cssSize * dpr);
    if (canvas.width !== targetPx || canvas.height !== targetPx) {
      canvas.width = targetPx;
      canvas.height = targetPx;
    }

    const ctx = canvas.getContext("2d");
    const size = cssSize;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;
    const outerRadius = size / 2 - 4;
    const rimThickness = Math.max(14, size * 0.042);
    const wheelRadius = outerRadius - rimThickness;

    // Outer mahogany + gold bezel (sharp, never blurred)
    const bezelGrad = ctx.createRadialGradient(cx, cy, wheelRadius, cx, cy, outerRadius);
    bezelGrad.addColorStop(0, "#4E1117");
    bezelGrad.addColorStop(0.75, "#781B24");
    bezelGrad.addColorStop(1, "#D8A63C");

    ctx.beginPath();
    ctx.arc(cx, cy, outerRadius, 0, Math.PI * 2);
    ctx.fillStyle = bezelGrad;
    ctx.fill();

    // Rim fairy-light studs
    const bulbCount = 24;
    const bulbOrbit = wheelRadius + rimThickness * 0.52;
    const bulbColors = ["#FFE99D", "#FF5F6D", "#57E395"];
    for (let b = 0; b < bulbCount; b += 1) {
      const angle = rotation * 0.25 + (b / bulbCount) * Math.PI * 2;
      const bx = cx + Math.cos(angle) * bulbOrbit;
      const by = cy + Math.sin(angle) * bulbOrbit;
      ctx.beginPath();
      ctx.arc(bx, by, Math.max(2.5, size * 0.0085), 0, Math.PI * 2);
      ctx.fillStyle = bulbColors[b % bulbColors.length];
      ctx.fill();
    }

    const count = slots.length;
    if (count === 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, wheelRadius, 0, Math.PI * 2);
      ctx.fillStyle = "#143D29";
      ctx.fill();
      ctx.fillStyle = "#FDF6E9";
      ctx.font = `700 ${Math.max(14, size * 0.042)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("No Friends Left", cx, cy);
      return;
    }

    const sliceAngle = (Math.PI * 2) / count;
    const colors = getSliceColors(count);
    let fontSize;
    if (count > 24) {
      fontSize = Math.max(9.5, Math.min(12.5, size * 0.026));
    } else if (count > 10) {
      fontSize = Math.max(11, Math.min(16, size * 0.034));
    } else {
      fontSize = Math.max(13, Math.min(20, size * 0.043));
    }

    const textRadius = wheelRadius - Math.max(14, size * 0.042);
    const maxLabelWidth = wheelRadius * 0.58;

    for (let i = 0; i < count; i += 1) {
      const startAngle = rotation + i * sliceAngle;
      const endAngle = startAngle + sliceAngle;
      const midAngle = startAngle + sliceAngle / 2;
      const slot = slots[i];
      const palette = colors[i];
      const isWinner = slot.revealedName !== null;

      // Sharp colored wedge
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, wheelRadius, startAngle, endAngle);
      ctx.closePath();
      ctx.fillStyle = isWinner ? "#8F1422" : palette.fill;
      ctx.fill();

      // Golden divider line (highlight winner slice border)
      ctx.lineWidth = isWinner ? 2.6 : 1.6;
      ctx.strokeStyle = isWinner ? "#FFE89E" : "rgba(255, 224, 138, 0.7)";
      ctx.stroke();

      // Label text along the slice radius
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(midAngle);

      if (isWinner) {
        // Reveal ONLY the selected Christmas friend's name sharply
        ctx.font = `800 ${Math.min(15, fontSize + 1.5)}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillStyle = "#FFD76A";
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.shadowColor = "rgba(0, 0, 0, 0.7)";
        ctx.shadowBlur = 4;
        const label = fitText(ctx, slot.revealedName, maxLabelWidth);
        ctx.fillText(label, textRadius, 0);
      } else {
        // Strongly blur ONLY the text for every unrevealed slice
        const sprite = getBlurredTextSprite(
          slot.maskWord,
          palette.text,
          fontSize,
          maxLabelWidth * 0.85
        );
        ctx.drawImage(
          sprite.canvas,
          textRadius - sprite.cssW + sprite.padX,
          -sprite.cssH / 2,
          sprite.cssW,
          sprite.cssH
        );
      }

      ctx.restore();
    }

    // Inner gold ring
    ctx.beginPath();
    ctx.arc(cx, cy, wheelRadius, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#E6B84C";
    ctx.stroke();

    // Center golden medallion hub
    const hubRadius = Math.max(24, size * 0.088);
    const hubGrad = ctx.createRadialGradient(cx - 4, cy - 4, 2, cx, cy, hubRadius);
    hubGrad.addColorStop(0, "#FFF0B3");
    hubGrad.addColorStop(0.6, "#E6B84C");
    hubGrad.addColorStop(1, "#9B6A12");

    ctx.beginPath();
    ctx.arc(cx, cy, hubRadius, 0, Math.PI * 2);
    ctx.fillStyle = hubGrad;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#6B1019";
    ctx.stroke();

    drawStar(ctx, cx, cy, 5, hubRadius * 0.56, hubRadius * 0.25, "#7A1320");
  }

  function drawStar(ctx, cx, cy, spikes, outerR, innerR, color) {
    let rot = (Math.PI / 2) * 3;
    const step = Math.PI / spikes;
    ctx.beginPath();
    ctx.moveTo(cx, cy - outerR);
    for (let i = 0; i < spikes; i += 1) {
      ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
      rot += step;
      ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
      rot += step;
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  function normalizeMod(angle) {
    const twoPi = Math.PI * 2;
    return ((angle % twoPi) + twoPi) % twoPi;
  }

  function getSliceIndexAtPointer(rot, count) {
    if (count === 0) return -1;
    const sliceAngle = (Math.PI * 2) / count;
    const pointerAngle = -Math.PI / 2;
    const rel = normalizeMod(pointerAngle - rot);
    return Math.floor(rel / sliceAngle) % count;
  }

  function triggerPointerTick() {
    if (!pointerEl) return;
    pointerEl.classList.add("tick");
    clearTimeout(triggerPointerTick._t);
    triggerPointerTick._t = setTimeout(() => {
      pointerEl.classList.remove("tick");
    }, 65);
  }

  function launchConfetti() {
    if (!confettiCanvas) return;
    const prefersReduced =
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    const cctx = confettiCanvas.getContext("2d");
    const COLORS = ["#FFD76A", "#E6B84C", "#C92A3E", "#2C8C59", "#FDF6E9"];
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    confettiCanvas.width = Math.floor(width * dpr);
    confettiCanvas.height = Math.floor(height * dpr);
    cctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pieces = [];
    for (let i = 0; i < 110; i += 1) {
      const fromCenter = i < 72;
      pieces.push({
        x: fromCenter ? width / 2 + (Math.random() - 0.5) * 140 : Math.random() * width,
        y: fromCenter ? height * 0.42 + (Math.random() - 0.5) * 60 : -20 - Math.random() * 140,
        vx: fromCenter ? (Math.random() - 0.5) * 8.5 : (Math.random() - 0.5) * 2.2,
        vy: fromCenter ? -3 - Math.random() * 6 : 1.6 + Math.random() * 2.6,
        w: 6 + Math.random() * 6,
        h: 4 + Math.random() * 5,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.2,
        color: COLORS[i % COLORS.length],
        alpha: 1,
      });
    }

    let frameCount = 0;
    function tick() {
      cctx.clearRect(0, 0, width, height);
      frameCount += 1;
      for (let i = pieces.length - 1; i >= 0; i -= 1) {
        const p = pieces[i];
        p.vy += 0.085;
        p.vx *= 0.99;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vRot;
        if (frameCount > 160) p.alpha -= 0.012;
        if (p.y > height + 30 || p.alpha <= 0) {
          pieces.splice(i, 1);
          continue;
        }
        cctx.save();
        cctx.globalAlpha = Math.max(0, p.alpha);
        cctx.translate(p.x, p.y);
        cctx.rotate(p.rot);
        cctx.fillStyle = p.color;
        cctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        cctx.restore();
      }
      if (pieces.length > 0) {
        requestAnimationFrame(tick);
      } else {
        cctx.clearRect(0, 0, width, height);
      }
    }
    requestAnimationFrame(tick);
  }

  function revealResultOnPage(winnerIdx, receiverName) {
    hasCompletedDraw = true;
    isSpinning = false;

    // Reveal ONLY the selected slice's name sharply; all other slices remain blurred.
    slots[winnerIdx].revealedName = receiverName;
    drawWheel();

    if (ctaWrap) ctaWrap.classList.add("hidden");
    if (switchLink) switchLink.classList.add("hidden");

    // Lock browser Back navigation once the draw completes on this screen.
    try {
      window.history.replaceState({ drawComplete: true }, "", window.location.href);
      window.history.pushState({ drawComplete: true }, "", window.location.href);
    } catch (_err) {
      // Server-side guards enforce state if History API is unavailable.
    }

    if (revealedFriendNameEl) {
      revealedFriendNameEl.textContent = `${receiverName.toUpperCase()}!`;
    }
    if (resultSection) {
      resultSection.classList.remove("hidden");
      resultSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    playWinChime();
    launchConfetti();
  }

  function animateSpinToIndex(targetIndex, receiverName) {
    const count = slots.length;
    const sliceAngle = (Math.PI * 2) / count;
    const jitter = (Math.random() - 0.5) * sliceAngle * 0.36;
    const desiredMod = normalizeMod(-Math.PI / 2 - (targetIndex + 0.5) * sliceAngle + jitter);
    const currentMod = normalizeMod(rotation);
    const deltaToTarget = normalizeMod(desiredMod - currentMod);
    const extraSpins = (6 + Math.floor(Math.random() * 2)) * Math.PI * 2;

    const startRotation = rotation;
    const totalDelta = extraSpins + deltaToTarget;
    const duration = 4800;
    const startTime = performance.now();
    let lastSliceIdx = getSliceIndexAtPointer(rotation, count);

    function frame(now) {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - t, 5);
      rotation = startRotation + totalDelta * eased;

      const currentSliceIdx = getSliceIndexAtPointer(rotation, count);
      if (currentSliceIdx !== lastSliceIdx) {
        lastSliceIdx = currentSliceIdx;
        triggerPointerTick();
        playTickSound();
      }

      // Keep ALL names blurred throughout the entire spin animation
      drawWheel();

      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        revealResultOnPage(targetIndex, receiverName);
      }
    }

    requestAnimationFrame(frame);
  }

  async function refreshWheelData() {
    if (isSpinning || hasCompletedDraw) return;
    try {
      const resp = await fetch("/api/wheel-data", { cache: "no-store" });
      const data = await resp.json().catch(() => ({}));
      if (resp.status === 409 && data.already_drawn && data.redirect) {
        window.location.replace(data.redirect);
        return;
      }
      if (resp.status === 401) {
        window.location.replace("/");
        return;
      }
      if (resp.ok && typeof data.available_count === "number") {
        if (data.available_count !== slots.length) {
          availableCount = data.available_count;
          slots = buildSlots(availableCount);
          spinBtn.disabled = slots.length === 0;
          updateCaption();
          drawWheel();
        }
      }
    } catch (_e) {
      // Keep current state on transient network hiccup
    }
  }

  function setSpinningUI(active) {
    isSpinning = active;
    spinBtn.disabled = active;
    const btnText = spinBtn.querySelector(".btn-text");
    const btnSpinner = spinBtn.querySelector(".btn-spinner");
    if (btnText) btnText.textContent = active ? "SPINNING..." : "SPIN THE WHEEL!";
    if (btnSpinner) btnSpinner.classList.toggle("hidden", !active);
    if (switchLink) {
      switchLink.style.pointerEvents = active ? "none" : "";
      switchLink.style.opacity = active ? "0.5" : "";
    }
  }

  spinBtn.addEventListener("click", async () => {
    if (isSpinning || hasCompletedDraw || slots.length === 0) return;
    clearError();
    ensureAudioContext();
    setSpinningUI(true);

    try {
      const response = await fetch("/api/spin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok || !data.ok) {
        if (data.already_drawn && data.redirect) {
          window.location.replace(data.redirect);
          return;
        }
        showError(data.error || "Could not complete the spin. Please try again.");
        setSpinningUI(false);
        await refreshWheelData();
        return;
      }

      const winnerIdx = Math.floor(Math.random() * slots.length);
      animateSpinToIndex(winnerIdx, data.receiver_name);
    } catch (_err) {
      showError("Network error while recording your Christmas friend. Please try again.");
      setSpinningUI(false);
    }
  });

  window.addEventListener("popstate", () => {
    if (hasCompletedDraw) {
      try {
        window.history.pushState({ drawComplete: true }, "", window.location.href);
      } catch (_err) {
        window.location.replace("/result");
      }
    }
  });

  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      window.location.reload();
    }
  });

  window.addEventListener("resize", () => {
    blurredSpriteCache.clear();
    drawWheel();
  });
  window.addEventListener("focus", refreshWheelData);
  updateCaption();
  drawWheel();
})();
