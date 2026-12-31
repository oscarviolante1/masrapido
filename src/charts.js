/* Small SVG charts. All text goes in with textContent, since titles come from the user's file. */
(function (root) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';

  function svg(tag, attrs, parent, text) {
    const el = document.createElementNS(NS, tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    if (text !== undefined) el.textContent = text;
    if (parent) parent.appendChild(el);
    return el;
  }

  function ticks(min, max, count) {
    const raw = (max - min || 1) / count;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 5, 10].find((s) => s * mag >= raw) * mag;
    const out = [];
    for (let i = Math.floor(min / step); i <= Math.ceil(max / step + 1e-9); i++) out.push(+(i * step).toFixed(6));
    return out;
  }

  const monthName = (t, withYear) => new Date(t).toLocaleDateString('en-GB', withYear
    ? { month: 'short', year: 'numeric', timeZone: 'UTC' } : { month: 'short', timeZone: 'UTC' });

  /* `tight` ends the scale at the data instead of the next round number. */
  function frame(box, yMin, yMax, label, format, height, tight, count) {
    box.textContent = '';
    const w = Math.max(260, box.clientWidth), h = height || 230;
    const m = { l: 38, r: 10, t: 12, b: 26 };
    const el = svg('svg', { viewBox: `0 0 ${w} ${h}`, height: h, role: 'img', tabindex: 0, 'aria-label': label });
    box.appendChild(el);
    let t = ticks(yMin, yMax, count || 3);
    const lo = tight ? yMin - 1 : t[0], hi = tight ? yMax + 1 : t[t.length - 1];
    t = t.filter((v) => v >= lo && v <= hi);
    const y = (v) => h - m.b - (v - lo) / (hi - lo) * (h - m.t - m.b);
    for (const v of t) {
      svg('line', { x1: m.l, x2: w - m.r, y1: y(v), y2: y(v), stroke: 'var(--line)' }, el);
      svg('text', { x: m.l - 8, y: y(v) + 4, 'text-anchor': 'end' }, el, format(v));
    }
    return { el, w, h, m, y };
  }

  function timeLabels(f, x, from, to) {
    const d = new Date(from);
    const months = (to - from) / 2629800000;
    const room = (f.w - f.m.l - f.m.r) / 72;
    const step = [1, 2, 3, 4, 6, 12, 24].find((s) => months / s <= room) || 24;
    for (let k = d.getUTCFullYear() * 12 + d.getUTCMonth() + 1; ; k++) {
      const t = Date.UTC(Math.floor(k / 12), k % 12, 1);
      if (t > to) break;
      if (k % step === 0 && x(t) > f.m.l + 14 && x(t) < f.w - f.m.r - 26) {
        svg('text', { x: x(t), y: f.h - 6, 'text-anchor': 'middle' }, f.el, monthName(t, true));
      }
    }
  }

  function tooltip(box) {
    const tip = document.createElement('div');
    tip.className = 'tip';
    tip.hidden = true;
    tip.setAttribute('role', 'status');
    box.appendChild(tip);
    return {
      show(px, lines) {
        tip.textContent = '';
        lines.forEach((line, i) => {
          const e = document.createElement(i ? 'div' : 'strong');
          e.textContent = line;
          tip.appendChild(e);
        });
        tip.hidden = false;
        const left = px + 14 + tip.offsetWidth > box.clientWidth ? px - 14 - tip.offsetWidth : px + 14;
        tip.style.left = Math.max(0, left) + 'px';
      },
      hide() { tip.hidden = true; },
    };
  }

  const outside = new Map();
  document.addEventListener('pointerdown', (e) => outside.forEach((hide, box) => { if (!box.contains(e.target)) hide(); }));

  // Pointer, tap and arrow keys pick an item; the same tooltip either way.
  function interact(box, f, xs, show, hide) {
    let index = -1;
    const pick = (i) => { index = Math.max(0, Math.min(xs.length - 1, i)); show(index); };
    const at = (e) => {
      const r = f.el.getBoundingClientRect();
      const px = (e.clientX - r.left) * f.w / r.width;
      let best = 0;
      xs.forEach((x, i) => { if (Math.abs(x - px) < Math.abs(xs[best] - px)) best = i; });
      pick(best);
    };
    f.el.addEventListener('pointermove', at);
    f.el.addEventListener('click', at);
    // Lifting a finger also "leaves" the chart, so after a tap the details stay until a tap elsewhere.
    f.el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
    outside.set(box, hide);
    f.el.addEventListener('blur', hide);
    f.el.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') pick((index < 0 ? xs.length : index) - 1);
      else if (e.key === 'ArrowRight') pick(index + 1);
      else if (e.key === 'Escape') hide();
      else return;
      e.preventDefault();
    });
  }

  function trendChart(box, o) {
    const points = o.points.filter((p) => p.t >= o.from && p.t <= o.to);
    const line = o.trend.filter((p) => p.t >= o.from && p.t <= o.to);
    const drawn = line.filter((p) => p.value !== null);
    if (points.length < 3 || !drawn.length) { empty(box, o.empty); return; }
    const values = points.map((p) => p.value).sort((a, b) => a - b);
    const f = frame(box, values[0], values[values.length - 1], o.label, o.tick, o.height, true);
    const x = (t) => f.m.l + 6 + (t - o.from) / (o.to - o.from || 1) * (f.w - f.m.l - f.m.r - 12);
    timeLabels(f, x, o.from, o.to);
    for (const p of points) svg('circle', { cx: x(p.t), cy: f.y(p.value), r: 2.5, class: 'dot' }, f.el);
    // Break the line across gaps in training rather than drawing through them.
    let d = '', pen = false, last = 0;
    for (const p of line) {
      if (p.value === null) { pen = false; continue; }
      if (p.t - last > 30 * 86400000) pen = false;
      d += (pen ? 'L' : 'M') + x(p.t).toFixed(1) + ' ' + f.y(p.value).toFixed(1);
      pen = true; last = p.t;
    }
    svg('path', { d, fill: 'none', stroke: o.color, 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, f.el);
    const end = drawn[drawn.length - 1];
    svg('circle', { cx: x(end.t), cy: f.y(end.value), r: 4.5, fill: o.color, stroke: '#fff', 'stroke-width': 2 }, f.el);
    for (const [p, side, gap] of [[drawn[0], 'start', 0], [end, 'end', 10]]) svg('text', { class: 'value', x: x(p.t) + (gap ? 9 : -2), y: f.y(p.value) - 12, 'text-anchor': side }, f.el, o.format(p.value));
    const cross = svg('line', { y1: f.m.t, y2: f.h - f.m.b, stroke: 'var(--muted)', visibility: 'hidden' }, f.el);
    const dot = svg('circle', { r: 5, fill: o.color, stroke: 'var(--surface)', 'stroke-width': 2, visibility: 'hidden' }, f.el);
    const tip = tooltip(box);
    const xs = points.map((p) => x(p.t));
    interact(box, f, xs, (i) => {
      cross.setAttribute('x1', xs[i]); cross.setAttribute('x2', xs[i]); cross.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', xs[i]); dot.setAttribute('cy', f.y(points[i].value)); dot.setAttribute('visibility', 'visible');
      tip.show(xs[i] * box.clientWidth / f.w, o.tip(points[i], line[i]));
    }, () => { cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); tip.hide(); });
  }

  /* One run beside similar earlier ones, with the usual range as a pale band. */
  function usualChart(box, o) {
    const all = [...o.points, o.now], values = all.map((p) => p.value).concat(o.low, o.high);
    const f = frame(box, values.reduce((a, b) => Math.min(a, b)), values.reduce((a, b) => Math.max(a, b)), o.label, o.tick, 150, true, 4);
    const from = o.points[0].t, x = (t) => f.m.l + 6 + (t - from) / (o.now.t - from || 1) * (f.w - f.m.l - f.m.r - 12);
    f.el.insertBefore(svg('rect', { class: 'usual', x: f.m.l, width: f.w - f.m.l - f.m.r, y: f.y(o.high), height: f.y(o.low) - f.y(o.high) }), f.el.firstChild);
    timeLabels(f, x, from, o.now.t);
    for (const p of o.points) svg('circle', { cx: x(p.t), cy: f.y(p.value), r: 2.5, class: 'dot' }, f.el);
    svg('circle', { cx: x(o.now.t), cy: f.y(o.now.value), r: 5, fill: 'var(--mark)', stroke: 'var(--surface)', 'stroke-width': 2 }, f.el);
    const ring = svg('circle', { r: 5, fill: 'none', stroke: 'var(--ink)', 'stroke-width': 1.5, visibility: 'hidden' }, f.el);
    const tip = tooltip(box), xs = o.points.map((p) => x(p.t));
    interact(box, f, xs, (i) => {
      ring.setAttribute('cx', xs[i]); ring.setAttribute('cy', f.y(o.points[i].value)); ring.setAttribute('visibility', 'visible');
      tip.show(xs[i] * box.clientWidth / f.w, o.tip(o.points[i]));
    }, () => { ring.setAttribute('visibility', 'hidden'); tip.hide(); });
  }

  function barChart(box, o) {
    if (!o.bars.length) { empty(box, o.empty); return; }
    const f = frame(box, 0, Math.max(...o.bars.map((b) => b.value), 1), o.label, o.tick);
    const slot = (f.w - f.m.l - f.m.r) / o.bars.length;
    const width = Math.min(28, Math.max(2, slot - 4));
    const xs = o.bars.map((b, i) => f.m.l + slot * (i + 0.5));
    const base = f.y(0);
    const every = Math.ceil(o.bars.length / ((f.w - f.m.l - f.m.r) / 72));
    const marks = o.bars.map((b, i) => {
      const top = f.y(b.value), r = Math.min(3, width / 2, base - top), l = xs[i] - width / 2;
      if ((o.bars.length - 1 - i) % every === 0 && xs[i] > f.m.l + 14) {
        svg('text', { x: Math.min(xs[i], f.w - 32), y: f.h - 6, 'text-anchor': 'middle' }, f.el, monthName(b.t, true));
      }
      return svg('path', { d: `M${l} ${base}V${top + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${base}Z`, fill: o.color }, f.el);
    });
    const tip = tooltip(box);
    const reset = () => marks.forEach((m) => m.removeAttribute('opacity'));
    interact(box, f, xs, (i) => {
      marks.forEach((m, k) => m.setAttribute('opacity', k === i ? 1 : 0.45));
      tip.show(xs[i] * box.clientWidth / f.w, o.tip(o.bars[i]));
    }, () => { reset(); tip.hide(); });
  }

  /* One slot a week: a pale bar for the plan, a solid one for what was run, and a line where the plan was if more was run. */
  function planChart(box, o) {
    const f = frame(box, 0, Math.max(...o.bars.map((b) => Math.max(b.planned, b.ran)), 1), o.label, String, o.height);
    const slot = (f.w - f.m.l - f.m.r) / o.bars.length, width = Math.min(28, Math.max(3, slot * 0.62)), base = f.y(0);
    const xs = o.bars.map((b, i) => f.m.l + slot * (i + 0.5)), every = Math.ceil(24 / slot);
    svg('text', { x: 0, y: f.h - 6 }, f.el, 'Week');
    const band = svg('rect', { class: 'band', y: f.m.t, width: slot, height: f.h - f.m.t, rx: 3, visibility: 'hidden' });
    f.el.insertBefore(band, f.el.firstChild);
    const mark = (node, i) => { node.setAttribute('x', f.m.l + slot * i); node.setAttribute('visibility', 'visible'); };
    o.bars.forEach((b, i) => {
      const l = xs[i] - width / 2, bar = (v, name) => v > 0 && svg('rect', { class: name, x: l, width, y: f.y(v), height: base - f.y(v), rx: 1.5 }, f.el);
      if (b.chosen) { const c = band.cloneNode(); mark(c, i); f.el.insertBefore(c, f.el.firstChild); }
      bar(b.planned, 'planned');
      bar(b.ran, 'ran');
      if (b.planned && b.ran > b.planned) svg('line', { class: 'aim', x1: l - 3, x2: l + width + 3, y1: f.y(b.planned), y2: f.y(b.planned) }, f.el);
      if (i % every === 0 || b.now) svg('text', { x: xs[i], y: f.h - 6, 'text-anchor': 'middle', ...(b.now ? { class: 'now' } : {}) }, f.el, i + 1);
      if (b.race) svg('text', { class: 'now', x: Math.min(xs[i], f.w - f.m.r - 14), y: f.y(Math.max(b.planned, b.ran)) - 6, 'text-anchor': 'middle' }, f.el, 'Race');
    });
    const tip = tooltip(box);
    let at = -1;
    const show = (i) => { at = i; mark(band, i); tip.show(xs[i] * box.clientWidth / f.w, o.tip(o.bars[i], i)); };
    interact(box, f, xs, show, () => { at = -1; band.setAttribute('visibility', 'hidden'); tip.hide(); });
    f.el.addEventListener('click', () => at >= 0 && o.choose(o.bars[at]));
    f.el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && at >= 0) { o.choose(o.bars[at]); box.querySelector('svg').focus({ preventScroll: true }); } });
  }

  function empty(box, text) {
    box.textContent = '';
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = text;
    box.appendChild(p);
  }

  root.Charts = { trendChart, usualChart, planChart, barChart, monthName };
})(self);
