(() => {
  const resultUrl = window.location.href;
  try {
    window.history.replaceState({ drawComplete: true }, "", resultUrl);
    window.history.pushState({ drawComplete: true }, "", resultUrl);
  } catch (_err) {
    // Server-side guards enforce state if History API is unavailable.
  }

  window.addEventListener("popstate", () => {
    try {
      window.history.pushState({ drawComplete: true }, "", resultUrl);
    } catch (_err) {
      window.location.replace("/result");
    }
  });

  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      window.location.reload();
    }
  });

  const canvas = document.getElementById("confetti-canvas");
  if (!canvas) return;

  const prefersReduced =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (prefersReduced) return;

  const ctx = canvas.getContext("2d");
  const COLORS = ["#FFD76A", "#E6B84C", "#C92A3E", "#2C8C59", "#FDF6E9"];
  let width = 0;
  let height = 0;
  const pieces = [];

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function spawnBurst(count) {
    for (let i = 0; i < count; i += 1) {
      const fromCenter = i < count * 0.65;
      pieces.push({
        x: fromCenter ? width / 2 + (Math.random() - 0.5) * 140 : Math.random() * width,
        y: fromCenter ? height * 0.35 + (Math.random() - 0.5) * 60 : -20 - Math.random() * 140,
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
  }

  let frameCount = 0;
  function tick() {
    ctx.clearRect(0, 0, width, height);
    frameCount += 1;

    for (let i = pieces.length - 1; i >= 0; i -= 1) {
      const p = pieces[i];
      p.vy += 0.085;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vRot;
      if (frameCount > 160) {
        p.alpha -= 0.012;
      }

      if (p.y > height + 30 || p.alpha <= 0) {
        pieces.splice(i, 1);
        continue;
      }

      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }

    if (pieces.length > 0) {
      requestAnimationFrame(tick);
    } else {
      ctx.clearRect(0, 0, width, height);
    }
  }

  window.addEventListener("resize", resize);
  resize();
  spawnBurst(110);
  requestAnimationFrame(tick);
})();
