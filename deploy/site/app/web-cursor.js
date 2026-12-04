(() => {
  const fine = matchMedia('(any-pointer: fine) and (forced-colors: none)');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const controls = 'a[href], button, summary, select, [role="button"], [role="link"], [role="tab"], input[type="checkbox"], input[type="radio"], input[type="submit"]';
  const native = 'canvas, textarea, [contenteditable]:not([contenteditable="false"]), input:not([type]), input:not([type="checkbox"], [type="radio"], [type="submit"], [type="button"], [type="reset"])';
  let target, cursorClass, trail, frame, last, pending, index = 0;
  const particles = [];

  function clearTrail() {
    cancelAnimationFrame(frame);
    frame = last = pending = null;
    particles.forEach(particle => particle.animation?.cancel());
  }

  function reset() {
    if (cursorClass) target.classList.remove(cursorClass);
    target = cursorClass = null;
    clearTrail();
  }

  function draw() {
    frame = null;
    const point = pending;
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < 6) return;
    if (last) {
      if (!trail) {
        trail = document.createElement('span');
        trail.className = 'web-cursor-trail';
        trail.setAttribute('aria-hidden', 'true');
        for (let count = 0; count < 4; count++) {
          const dot = document.createElement('i');
          trail.append(dot);
          particles.push({ dot });
        }
        document.body.append(trail);
      }
      const particle = particles[index++ % particles.length];
      particle.animation?.cancel();
      particle.dot.style.transform = `translate(${last.x - 2}px, ${last.y - 2}px)`;
      particle.animation = particle.dot.animate([{ opacity: 0.46 }, { opacity: 0 }], 100);
    }
    last = point;
  }

  document.addEventListener('pointermove', event => {
    if (!fine.matches || event.pointerType !== 'mouse' || event.buttons) {
      reset();
      return;
    }
    const element = event.target;
    if (!(element instanceof Element) || element === document.documentElement) {
      reset();
      return;
    }
    if (element !== target) {
      if (cursorClass) target.classList.remove(cursorClass);
      target = element;
      cursorClass = null;
      const style = getComputedStyle(element).cursor;
      const control = element.closest(controls);
      if (!element.closest(native) && !element.closest(':disabled, [aria-disabled="true"]') &&
          ['auto', 'default', 'pointer'].includes(style)) {
        cursorClass = control || style === 'pointer' ? 'web-cursor-aim' : 'web-cursor-dot';
        target.classList.add(cursorClass);
      }
    }
    if (cursorClass !== 'web-cursor-dot' || motion.matches || element.closest('dialog[open]') ||
        typeof Element.prototype.animate !== 'function') {
      if (frame || last) clearTrail();
      return;
    }
    pending = { x: event.clientX, y: event.clientY };
    if (!frame) frame = requestAnimationFrame(draw);
  }, { passive: true });

  document.documentElement.addEventListener('pointerleave', reset);
  document.addEventListener('pointerdown', reset, { passive: true });
  document.addEventListener('visibilitychange', reset);
  window.addEventListener('blur', reset);
  fine.addEventListener('change', reset);
  motion.addEventListener('change', clearTrail);
})();
