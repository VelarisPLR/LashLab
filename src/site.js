/* LashLab — interazioni. Tutti i contenuti sono già nell'HTML: questo file aggiunge solo movimento. */
(() => {
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const FINE = matchMedia('(hover:hover) and (pointer:fine)').matches;
const $ = id => document.getElementById(id);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
let vel = 0, SV = 0;

/* comparse */
const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .12, rootMargin: '0px 0px -6% 0px' });
document.querySelectorAll('.rv').forEach(el => io.observe(el));

/* menu mobile: si chiude scegliendo una voce o con Esc */
const menu = document.querySelector('.menu');
if (menu) {
  menu.addEventListener('click', e => { if (e.target.closest('a')) menu.open = false; });
  addEventListener('keydown', e => { if (e.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); } });
}

/* fili di seta nella hero */
function silk(cv, opt) {
  const ctx = cv.getContext('2d'); let W = 0, H = 0, t = Math.random() * 100, mx = -9999, my = -9999, tmx = -9999, tmy = -9999, run = false, raf = 0; const rips = [];
  const strands = [...Array(opt.n)].map((_, i) => ({ o: i / opt.n, ph: Math.random() * 6.28, sp: .25 + Math.random() * .35, a: 18 + Math.random() * 48, f: .0016 + Math.random() * .0016, w: .6 + Math.random() * 1.3, hue: Math.random() }));
  const size = () => { const d = Math.min(devicePixelRatio || 1, 2); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * d; cv.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0); };
  new ResizeObserver(() => { size(); if (!run) frame(); }).observe(cv);
  const p = cv.parentElement, pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  p.addEventListener('pointermove', e => { [tmx, tmy] = pos(e); });
  p.addEventListener('pointerleave', () => { tmx = tmy = -9999; });
  p.addEventListener('touchmove', e => { const c = e.touches[0]; if (c) [tmx, tmy] = pos(c); }, { passive: true });
  p.addEventListener('touchend', () => { tmx = tmy = -9999; }, { passive: true });
  p.addEventListener('pointerdown', e => { const [x, y] = pos(e); rips.push({ x, y, r: 0, life: 1 }); if (rips.length > 5) rips.shift(); });
  function frame() {
    ctx.clearRect(0, 0, W, H); ctx.globalCompositeOperation = 'lighter';
    mx += (tmx - mx) * .1; my += (tmy - my) * .1;
    const step = Math.max(10, W / 90), boost = 1 + SV * 1.6;
    for (const s of strands) {
      const base = H * (opt.y0 + s.o * opt.span), g = ctx.createLinearGradient(0, 0, W, 0);
      const c1 = s.hue < .5 ? '248,234,176' : '240,161,96', c2 = '229,192,78', al = opt.alpha * (1 + SV * .6);
      g.addColorStop(0, `rgba(${c1},0)`); g.addColorStop(.35, `rgba(${c2},${al})`); g.addColorStop(.7, `rgba(${c1},${al * 1.2})`); g.addColorStop(1, `rgba(${c2},0)`);
      ctx.strokeStyle = g; ctx.lineWidth = s.w; ctx.beginPath();
      for (let x = -step; x <= W + step; x += step) {
        let y = base + (Math.sin(x * s.f + t * s.sp + s.ph) * s.a + Math.sin(x * s.f * 2.3 - t * s.sp * .7 + s.ph * 2) * s.a * .35) * boost + Math.sin(x * .0008 + t * .15) * H * .06 + vel * s.o * -1.2;
        const dx = x - mx, dy = y - my, d2 = dx * dx + dy * dy, R = 170 * 170;
        if (d2 < R) { const k = 1 - d2 / R; y += (dy >= 0 ? 1 : -1) * k * k * 80; }
        for (const rp of rips) { const ex = x - rp.x, ey = y - rp.y, q = Math.sqrt(ex * ex + ey * ey) - rp.r, k = Math.exp(-(q * q) / 3600) * rp.life; if (k > .01) y += Math.sin(q * .07) * k * 48 + (ey >= 0 ? 1 : -1) * k * 16; }
        x <= -step + .1 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    for (let i = rips.length - 1; i >= 0; i--) { const rp = rips[i]; rp.r += 11; rp.life *= .972; if (rp.life < .04) rips.splice(i, 1); }
    t += .012 * (1 + SV * 5);
    if (run) raf = requestAnimationFrame(frame);
  }
  new IntersectionObserver(([e]) => { if (RM) { frame(); return; } if (e.isIntersecting && !run) { run = true; raf = requestAnimationFrame(frame); } else if (!e.isIntersecting) { run = false; cancelAnimationFrame(raf); } }).observe(cv);
}
if ($('silk')) silk($('silk'), { n: matchMedia('(max-width:860px)').matches ? 24 : 42, y0: .18, span: .7, alpha: .36 });

/* elementi legati allo scroll */
const prog = $('prog'), hdr = $('hdr'), medal = $('medal'), htext = $('htext'), quote = $('quote'), ql = $('ql'), qtext = $('qtext'), scene = $('scene'), wt = $('wtext'), sticky = $('sticky');
const homeHdr = hdr && !hdr.classList.contains('solid');
let qw = [];
if (qtext && !RM) { qtext.innerHTML = qtext.textContent.trim().split(' ').map(w => `<span>${w}</span>`).join(' '); qw = [...qtext.children]; }
const sceneImg = scene && scene.querySelector('img');

function update() {
  const st = scrollY, vh = innerHeight, max = document.documentElement.scrollHeight - vh;
  if (prog) prog.style.transform = `scaleX(${max > 0 ? st / max : 0})`;
  if (homeHdr) hdr.classList.toggle('solid', st > 40);
  if (sticky) sticky.classList.toggle('show', st > vh * .6 && st < max - 500);
  if (RM) return;
  if (medal) { const p0 = clamp(st / vh); if (p0 < 1) { medal.style.setProperty('--sy', p0 * 120 + 'px'); medal.style.setProperty('--sr', p0 * 40 + 'deg'); medal.style.setProperty('--ss', 1 - p0 * .35); htext.style.transform = `translate3d(0,${-p0 * 90}px,0)`; htext.style.opacity = 1 - p0 * 1.3; } }
  if (quote) { const r = quote.getBoundingClientRect(); if (r.top < vh && r.bottom > 0) { const p = clamp((vh * .9 - r.top) / (vh * .6)); ql.style.transform = `scaleY(${p})`; qw.forEach((w, i) => { w.style.opacity = .12 + .88 * clamp(p * (qw.length + 1) - i); }); } }
  if (scene) { const r = scene.getBoundingClientRect(); if (r.top < vh && r.bottom > 0) { const p = clamp((vh - r.top) / (vh * .85)); scene.style.clipPath = `circle(${22 + p * 64}% at 50% 50%)`; sceneImg.style.transform = `scale(${1.2 - p * .2})`; } }
}
addEventListener('scroll', () => { if (RM) update(); }, { passive: true }); addEventListener('resize', update); update();

/* onda di testo */
let period = 1, wOff = 0;
if (wt && !RM) { const unit = wt.textContent.trim() + '  ·  '; wt.textContent = unit.repeat(8); const m = () => { period = wt.getComputedTextLength() / 8 || 1; }; m(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(m); }

/* cursore, pulsanti magnetici, parallasse (solo mouse) */
const cur = $('cur'); let cx = 0, cy = 0, tx = 0, ty = 0;
if (FINE && !RM && cur) {
  addEventListener('pointermove', e => { tx = e.clientX; ty = e.clientY; cur.classList.add('on'); cur.classList.toggle('big', !!e.target.closest('a,button,summary,select,input')); });
  document.documentElement.addEventListener('pointerleave', () => cur.classList.remove('on'));
  document.querySelectorAll('.btn').forEach(b => { b.addEventListener('pointermove', e => { const r = b.getBoundingClientRect(); b.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * .25}px,${(e.clientY - r.top - r.height / 2) * .35}px)`; }); b.addEventListener('pointerleave', () => { b.style.transform = ''; }); });
  if (medal) $('top').addEventListener('pointermove', e => { const r = e.currentTarget.getBoundingClientRect(); medal.style.setProperty('--px', ((e.clientX - r.left) / r.width - .5) * -28 + 'px'); medal.style.setProperty('--py', ((e.clientY - r.top) / r.height - .5) * -28 + 'px'); });
}
if (!RM) addEventListener('pointerdown', e => { const t = document.createElement('span'); t.className = 'tap'; t.style.left = e.clientX + 'px'; t.style.top = e.clientY + 'px'; document.body.append(t); t.addEventListener('animationend', () => t.remove()); });

/* ciclo unico */
if (!RM) { let ly = scrollY, last = performance.now(), first = true;
  const tick = now => { const dt = Math.min(50, now - last); last = now; const y = scrollY, raw = y - ly; ly = y;
    vel += (raw - vel) * .14; SV = clamp(Math.abs(vel) / 45);
    if (first || Math.abs(vel) > .02) { update(); first = false; }
    if (wt) { wOff -= dt * (.06 + vel * .09); wOff = ((wOff % period) - period) % period; wt.setAttribute('startOffset', wOff); }
    if (FINE && cur) { cx += (tx - cx) * .18; cy += (ty - cy) * .18; cur.style.transform = `translate3d(${cx}px,${cy}px,0)`; }
    requestAnimationFrame(tick); };
  requestAnimationFrame(tick); }

/* richiesta di appuntamento: compone il messaggio e aggiorna il link WhatsApp */
const f = $('book');
if (f) {
  const link = $('walink'), pre = $('wapre'), PHONE = f.dataset.phone;
  const want = new URLSearchParams(location.search).get('t');
  if (want) { const o = [...f.elements.t.options].find(o => o.value === want); if (o) f.elements.t.value = want; }
  const build = () => { const m = `Ciao LashLab! Vorrei prenotare un appuntamento.\nTrattamento: ${f.elements.t.value}\nGiorno: ${f.elements.g.value}\nOrario: ${f.elements.o.value}\nGrazie!\n(Dal sito: modulo di prenotazione)`; pre.textContent = m; link.href = 'https://wa.me/' + PHONE + '?text=' + encodeURIComponent(m); };
  f.addEventListener('input', build); f.addEventListener('submit', e => e.preventDefault()); build();
}
const y = $('year'); if (y) y.textContent = new Date().getFullYear();
})();
