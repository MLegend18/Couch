// Couch holiday mode: twinkling Christmas lights across the top + falling snow.
// Toggles live in 🎨 Customize. On by default from Dec 1 to Jan 6. Loaded after features.js (uses `store`).

(() => {
  const now = new Date();
  const season = now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 6);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const prefs = store.get('holiday', { lights: season, snow: season && !calm });

  // ---------- Lights ----------
  const strand = document.createElement('div');
  strand.className = 'xmas-lights';
  strand.setAttribute('aria-hidden', 'true');
  document.body.appendChild(strand);
  const COLORS = ['#ff3b3b', '#2fd35b', '#ffcf3d', '#3d9bff', '#ff6bd5'];

  function buildLights() {
    const w = window.innerWidth;
    const gap = w < 600 ? 34 : 44;
    const n = Math.ceil(w / gap) + 1;
    // A drooping wire: one gentle curve between every few bulbs.
    let path = 'M0 6';
    const sag = 12;
    const span = gap * 3;
    for (let x = 0; x < w + span; x += span) path += ` Q${x + span / 2} ${6 + sag * 2} ${x + span} 6`;
    let bulbs = '';
    for (let i = 0; i < n; i++) {
      const x = i * gap + gap / 2;
      const t = ((x % span) / span); // position along the current dip
      const y = 6 + sag * 4 * t * (1 - t); // follows the curve's shape
      const c = COLORS[i % COLORS.length];
      const d = (Math.random() * 2.4).toFixed(2);
      const sw = (i % 2 ? -12 : 12) + Math.round(Math.random() * 10 - 5);
      bulbs += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${sw})">`
        + '<rect x="-3" y="0" width="6" height="5" rx="1" fill="#4a5a4a"/>'
        + `<ellipse class="bulb" cx="0" cy="11" rx="5.5" ry="8" fill="${c}" style="--c:${c};animation-delay:${d}s"/>`
        + '<ellipse cx="-1.6" cy="8" rx="1.4" ry="2.6" fill="rgba(255,255,255,.55)"/></g>';
    }
    strand.innerHTML = `<svg width="${w}" height="44" viewBox="0 0 ${w} 44"><path d="${path}" fill="none" stroke="#2c3a2c" stroke-width="2"/>${bulbs}</svg>`;
  }

  // ---------- Snow ----------
  const canvas = document.createElement('canvas');
  canvas.className = 'xmas-snow';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  let flakes = [];
  let raf = 0;
  let last = 0;

  function sizeSnow() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    canvas.style.width = `${innerWidth}px`;
    canvas.style.height = `${innerHeight}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.round(Math.min(innerWidth < 600 ? 55 : 110, (innerWidth * innerHeight) / 11000));
    while (flakes.length < count) flakes.push(newFlake(true));
    flakes.length = count;
  }
  function newFlake(anywhere) {
    const r = 0.8 + Math.random() * 2.6;
    return {
      x: Math.random() * innerWidth,
      y: anywhere ? Math.random() * innerHeight : -5,
      r,
      vy: 18 + r * 14 + Math.random() * 10, // px per second; bigger flakes fall faster
      sway: Math.random() * Math.PI * 2,
      swaySpeed: 0.6 + Math.random() * 0.8,
      drift: 8 + Math.random() * 16,
      a: 0.45 + Math.random() * 0.45,
    };
  }
  function frame(t) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (t - (last || t)) / 1000);
    last = t;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.fillStyle = '#fff';
    for (const f of flakes) {
      f.sway += f.swaySpeed * dt;
      f.y += f.vy * dt;
      f.x += Math.sin(f.sway) * f.drift * dt;
      if (f.y > innerHeight + 5) Object.assign(f, newFlake(false));
      if (f.x < -5) f.x = innerWidth + 5; else if (f.x > innerWidth + 5) f.x = -5;
      ctx.globalAlpha = f.a;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  const startSnow = () => { if (!raf && prefs.snow && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } };
  const stopSnow = () => { cancelAnimationFrame(raf); raf = 0; };
  document.addEventListener('visibilitychange', () => (document.hidden ? stopSnow() : startSnow()));

  // ---------- Apply + settings ----------
  function apply() {
    document.body.classList.toggle('has-lights', prefs.lights);
    strand.classList.toggle('hidden', !prefs.lights);
    if (prefs.lights) buildLights();
    canvas.classList.toggle('hidden', !prefs.snow);
    if (prefs.snow) { sizeSnow(); startSnow(); } else { stopSnow(); ctx.clearRect(0, 0, canvas.width, canvas.height); }
    $('#lightsCheck').checked = prefs.lights;
    $('#snowCheck').checked = prefs.snow;
    store.set('holiday', prefs);
  }
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (prefs.lights) buildLights(); if (prefs.snow) sizeSnow(); }, 150);
  });
  $('#lightsCheck').onchange = (e) => { prefs.lights = e.target.checked; apply(); };
  $('#snowCheck').onchange = (e) => { prefs.snow = e.target.checked; apply(); };
  apply();
})();
