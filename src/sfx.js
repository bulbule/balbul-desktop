'use strict';
// Efek suara UI balBul (paket "Sci-fi" dari uisfx.com, lisensi CC0).
// Dipakai jendela robot dan Dashboard: window.balbulSfx.play('send').
(function (root) {
  const BASE = '../../assets/sfx/scifi/';
  const NAMES = [
    'notification', 'open', 'close', 'send', 'receive', 'error', 'success', 'complete',
    'check', 'uncheck', 'delete', 'select', 'toggle-on', 'toggle-off', 'drag-start',
    'drop', 'expand', 'collapse', 'wake', 'queued', 'mention', 'reward',
  ];
  // Suara notifikasi sedikit lebih keras dari klik biasa.
  const VOLUME = { notification: 0.6, mention: 0.55, reward: 0.5, error: 0.45, select: 0.25, check: 0.4, uncheck: 0.3 };
  const DEFAULT_VOLUME = 0.38;
  const MIN_GAP_MS = 60; // cegah suara sama bertumpuk saat klik beruntun

  let enabled = true;
  const cache = new Map();
  const lastPlayed = new Map();

  function source(name) {
    if (!cache.has(name)) {
      const audio = new Audio(BASE + name + '.ogg');
      audio.preload = 'auto';
      cache.set(name, audio);
    }
    return cache.get(name);
  }

  // force = true untuk suara notifikasi yang diatur saklar lain (mis. "Suara notifikasi").
  function play(name, { force = false } = {}) {
    if ((!enabled && !force) || !NAMES.includes(name)) return;
    const now = Date.now();
    if (now - (lastPlayed.get(name) || 0) < MIN_GAP_MS) return;
    lastPlayed.set(name, now);
    try {
      const node = source(name).cloneNode();
      node.volume = VOLUME[name] ?? DEFAULT_VOLUME;
      const done = node.play();
      if (done && typeof done.catch === 'function') done.catch(() => {});
    } catch (_) { /* suara opsional */ }
  }

  function setEnabled(value) { enabled = value !== false; }

  // Muat sebagian di awal supaya bunyi pertama tidak telat.
  ['open', 'send', 'receive', 'notification', 'select', 'check'].forEach((n) => { try { source(n); } catch (_) {} });

  root.balbulSfx = { play, setEnabled, NAMES };
})(window);
