(() => {
  const effectsDisabled = matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)');
  const random = (min, max) => min + Math.random() * (max - min);
  const height = CSS.supports('height', '100dvh') ? '100dvh' : '100vh';
  const fall = [
    { transform: 'translateY(-24px)' },
    { transform: `translateY(calc(${height} + 24px))` }
  ];
  let layer;
  let flakes = [];

  function animate(flake, initial = false) {
    const { element, glyph } = flake;
    const duration = random(16000, 30000);
    element.style.left = `${random(2, 98)}%`;

    // The fall keeps its speed while the inner glyph eases between wind shifts.
    let direction = random(0, 1) < .5 ? -1 : 1;
    const turnStep = Math.floor(random(1, 4));
    const shifts = Array.from({ length: 5 }, (_, step) => {
      const x = step === 0 ? 0 : direction * random(10, 52);
      const rotation = random(-55, 55);
      if (step === turnStep || (step > 0 && random(0, 1) < .6)) direction *= -1;
      return { transform: `translateX(${x}px) rotate(${rotation}deg)`, easing: 'ease-in-out' };
    });

    flake.drift?.cancel();
    flake.drift = glyph.animate(shifts, { duration });
    flake.fall = element.animate(fall, { duration });
    if (initial) {
      const elapsed = random(0, duration);
      flake.fall.currentTime = flake.drift.currentTime = elapsed;
    }
    flake.fall.onfinish = () => animate(flake);
  }

  function update() {
    if (effectsDisabled.matches) {
      for (const flake of flakes) {
        flake.fall.onfinish = null;
        flake.fall.cancel();
        flake.drift.cancel();
      }
      layer?.remove();
      layer = undefined;
      flakes = [];
      return;
    }
    if (document.hidden) {
      for (const { fall, drift } of flakes) {
        fall.pause();
        drift.pause();
      }
      return;
    }
    if (layer) {
      for (const { fall, drift } of flakes) {
        fall.play();
        drift.play();
      }
      return;
    }

    layer = document.createElement('div');
    layer.className = 'winter-snow';
    layer.setAttribute('aria-hidden', 'true');
    const count = Math.min(34, Math.max(12, Math.round(innerWidth / 42)));
    flakes = Array.from({ length: count }, () => {
      const element = document.createElement('span');
      element.className = 'winter-snow-flake';
      element.style.fontSize = `${random(7, 13)}px`;
      element.style.opacity = random(.76, 1);
      const glyph = document.createElement('span');
      glyph.textContent = '❄︎';
      element.append(glyph);
      layer.append(element);
      return { element, glyph };
    });
    document.body.append(layer);
    for (const flake of flakes) animate(flake, true);
  }

  if (!Element.prototype.animate) return;
  effectsDisabled.addEventListener('change', update);
  document.addEventListener('visibilitychange', update);
  update();
})();
