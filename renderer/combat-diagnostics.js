(() => {
  'use strict';
  if (window.electronAPI?.combatDiagnosticsEnabled !== true || window.electronAPI.isPackaged !== false) return;
  const limit = 12000;
  let active = null;
  let report = null;

  function record(capture, source, start, details) {
    if (!capture || capture !== active || start < capture.started) return;
    const event = {
      source,
      offsetMs: Math.round(start - capture.started),
      durationMs: Math.round((performance.now() - start) * 100) / 100,
      ...details
    };
    capture.events[capture.count++ % limit] = event;
  }

  function measure(source, fn, details) {
    const capture = active;
    if (!capture) return fn();
    const start = performance.now();
    const finish = extra => record(capture, source, start, { ...details, ...extra });
    try {
      const result = fn();
      if (result && typeof result.then === 'function') {
        return result.then(value => {
          finish(value?.ok === false ? { failed: true } : undefined);
          return value;
        }, error => {
          finish({ failed: true });
          throw error;
        });
      }
      finish();
      return result;
    } catch (error) {
      finish({ failed: true });
      throw error;
    }
  }

  function start() {
    const capture = active = { started: performance.now(), utc: new Date().toISOString(), events: [], count: 0 };
    let previousFrame = capture.started;
    function frame(now) {
      if (active !== capture) return;
      if (!document.hidden && now - previousFrame >= 50) {
        record(capture, 'renderer.frameGap', previousFrame, { durationMs: Math.round(now - previousFrame) });
      }
      previousFrame = now;
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  function stop() {
    const capture = active;
    active = null;
    const dropped = Math.max(0, capture.count - limit);
    const first = dropped ? capture.count % limit : 0;
    report = {
      format: 'grpgi-combat-diagnostics-v1',
      startedAt: capture.utc,
      durationMs: Math.round(performance.now() - capture.started),
      droppedEvents: dropped,
      note: 'Durations include nested stages. A frame gap is a symptom; compare overlapping stages.',
      events: capture.events.slice(first).concat(capture.events.slice(0, first))
    };
  }

  function download() {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'grpgi-combat-' + report.startedAt.replace(/[:.]/g, '-') + '.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function mount(toolbar) {
    if (!toolbar || toolbar.querySelector('[data-combat-diagnostics]')) return;
    const controls = document.createElement('span');
    controls.dataset.combatDiagnostics = '';
    controls.className = 'row';
    controls.innerHTML = '<button type="button" class="secondary"></button><button type="button" class="secondary">Скачать лог боя</button>';
    const [toggle, save] = controls.querySelectorAll('button');
    function update() {
      toggle.textContent = active ? 'Остановить запись' : 'Записать лаги';
      save.hidden = !report;
      save.disabled = Boolean(active);
    }
    toggle.onclick = () => {
      if (active) stop();
      else start();
      update();
    };
    save.onclick = download;
    update();
    toolbar.append(controls);
  }

  window.GRPGCombatDiagnostics = {
    measure,
    mount,
    get active() { return Boolean(active); },
    turn: (start, stages, context) => record(active, 'combat.operation', start, { ...context, stages })
  };
})();
