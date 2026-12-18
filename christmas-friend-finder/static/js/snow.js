(() => {
  const canvas = document.getElementById("snow-canvas");
  if (!canvas) return;

  const prefersReduced =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (prefersReduced) return;

  const ctx = canvas.getContext("2d");
  let width = 0;
  let height = 0;
  let flakes = [];

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const targetCount = Math.min(95, Math.max(36, Math.floor((width * height) / 17000)));
    while (flakes.length < targetCount) {
      flakes.push(createFlake(true));
    }
    if (flakes.length > targetCount) {
      flakes.length = targetCount;
    }
  }

  function createFlake(randomY = false) {
    const radius = 1.2 + Math.random() * 2.8;
    return {
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -10,
      r: radius,
      vy: 0.45 + radius * 0.32 + Math.random() * 0.35,
      vx: (Math.random() - 0.5) * 0.45,
      swayPhase: Math.random() * Math.PI * 2,
      swaySpeed: 0.008 + Math.random() * 0.015,
      opacity: 0.3 + Math.random() * 0.55,
      isGold: Math.random() < 0.12,
    };
  }

  function tick() {
    ctx.clearRect(0, 0, width, height);
    for (let i = 0; i < flakes.length; i += 1) {
      const f = flakes[i];
      f.swayPhase += f.swaySpeed;
      f.x += f.vx + Math.sin(f.swayPhase) * 0.38;
      f.y += f.vy;

      if (f.y > height + 10) {
        flakes[i] = createFlake(false);
        continue;
      }
      if (f.x < -10) f.x = width + 10;
      if (f.x > width + 10) f.x = -10;

      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fillStyle = f.isGold
        ? `rgba(255, 224, 138, ${f.opacity * 0.75})`
        : `rgba(253, 246, 233, ${f.opacity})`;
      ctx.fill();
    }
    requestAnimationFrame(tick);
  }

  window.addEventListener("resize", resize);
  resize();
  requestAnimationFrame(tick);
})();
