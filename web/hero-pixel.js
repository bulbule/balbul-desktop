// Hero BalBul pixel art: mata kedip + lirik + ikut kursor (geser per 1 piksel seni),
// tangan geser mouse sebentar lalu diam sebentar.
(() => {
  const hero = document.getElementById('pxHero');
  if (!hero) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let last = 0;

  // geser mata per 1 piksel seni (lebar gambar / 400) biar tetap patah-patah ala pixel art
  const look = (x, y) => {
    const u = hero.clientWidth / 400;
    hero.style.setProperty('--tx', (x * u) + 'px');
    hero.style.setProperty('--ty', (y * u) + 'px');
  };
  const snap = (v) => Math.max(-2, Math.min(2, Math.round(v)));

  if (!reduce) {
    addEventListener('pointermove', (e) => {
      const r = hero.getBoundingClientRect();
      if (!r.width) return;
      const dx = e.clientX - (r.left + r.width * 0.472);
      const dy = e.clientY - (r.top + r.height * 0.51);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / (r.width * 0.5));
      look(snap((dx / d) * k * 2), snap((dy / d) * k * 1.4));
      last = Date.now();
    }, { passive: true });

    (function idle() {
      if (Date.now() - last > 2500) {
        const s = [[0, 0], [2, 0], [-2, 0], [1, -1], [-1, 1], [2, 1]][(Math.random() * 6) | 0];
        look(s[0], s[1]);
      }
      setTimeout(idle, 1500 + Math.random() * 2000);
    })();

    (function rest() {
      hero.classList.toggle('is-resting');
      setTimeout(rest, hero.classList.contains('is-resting') ? 900 + Math.random() * 900 : 1600 + Math.random() * 1800);
    })();
  }

  const blinkOnce = (ms) => {
    hero.classList.add('is-blinking');
    setTimeout(() => hero.classList.remove('is-blinking'), ms);
  };
  (function blink() {
    blinkOnce(130);
    if (Math.random() < 0.25) setTimeout(() => blinkOnce(110), 240); // kadang kedip dua kali
    setTimeout(blink, 2600 + Math.random() * 3000);
  })();
})();
