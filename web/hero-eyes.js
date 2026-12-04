// Mata BalBul di hero: kedip, lirik-lirik sendiri, dan ngikutin kursor/jari.
(() => {
  const hero = document.getElementById('bbHero');
  if (!hero) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MAX_X = 0.55, MAX_Y = 0.45; // jarak lirik maksimum (% lebar gambar)
  let lastPointer = 0;

  function look(nx, ny) {
    const w = hero.clientWidth;
    hero.style.setProperty('--look-x', (nx * MAX_X * w / 100).toFixed(2) + 'px');
    hero.style.setProperty('--look-y', (ny * MAX_Y * w / 100).toFixed(2) + 'px');
  }

  function onPointer(e) {
    const r = hero.getBoundingClientRect();
    if (!r.width) return;
    const cx = r.left + r.width * 0.472, cy = r.top + r.height * 0.509; // pusat kepala BalBul
    const dx = e.clientX - cx, dy = e.clientY - cy;
    const d = Math.hypot(dx, dy) || 1;
    const k = Math.min(1, d / (r.width * 0.6));
    look((dx / d) * k, (dy / d) * k);
    lastPointer = Date.now();
  }

  function idleLook() {
    if (Date.now() - lastPointer > 2500) {
      const spots = [[0, 0], [0.9, 0.1], [-0.9, 0.05], [0.5, -0.6], [-0.4, 0.6], [0.8, 0.6]];
      const [x, y] = spots[Math.floor(Math.random() * spots.length)];
      look(x, y);
    }
    setTimeout(idleLook, 1600 + Math.random() * 2200);
  }

  function blinkOnce(ms) {
    hero.classList.add('is-blinking');
    setTimeout(() => hero.classList.remove('is-blinking'), ms);
  }
  function blink() {
    blinkOnce(120);
    if (Math.random() < 0.25) setTimeout(() => blinkOnce(110), 220); // kadang kedip dua kali
    setTimeout(blink, 2600 + Math.random() * 3200);
  }

  setTimeout(blink, 1500);
  if (!reduce) {
    window.addEventListener('pointermove', onPointer, { passive: true });
    idleLook();
  }
})();
