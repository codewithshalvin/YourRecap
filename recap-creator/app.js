/* Photo Recap Creator
 * Each photo shrinks into the next. Runs fully in the browser; nothing is uploaded.
 */
(() => {
  'use strict';

  /* ---------- Settings you can change ---------- */
  const CONFIG = {
    appName: 'yourrecap - codewithshalvin',
    title: '2026 Photo Recap',
    tagline: 'Each photo shrinks into the next.',
    wordmark: 'codewithshalvin',
    fileName: 'yourrecap',
    fileExt: 'mp4',            // 'mp4' or 'mov' (same H.264 file, only the name differs)
    minPhotos: 2,
    maxPhotos: 15,
    fps: 30,
    bitrate: 20_000_000,
    sizes: {
      horizontal: { label: 'Horizontal', w: 2000, h: 1500, ratio: '4:3' },
      vertical:   { label: 'Vertical',   w: 1500, h: 2000, ratio: '3:4' },
      square:     { label: 'Square',     w: 1500, h: 1500, ratio: '1:1' },
      story:      { label: 'Story',      w: 1080, h: 1920, ratio: '9:16' },
      wide:       { label: 'Wide',       w: 1920, h: 1080, ratio: '16:9' },
    },
    previewLong: 1000,         // preview canvas long edge in px
    perPhotoMin: 0.42,         // seconds per photo at the fastest setting
    perPhotoMax: 0.94,         // seconds per photo at the slowest setting
    introHold: 0.8,            // opening hold, in transition units
    outroHold: 0.6,            // closing hold, in transition units
    transitionShare: 0.88,     // share of each unit spent moving (rest is a short hold)
    maxBitmapEdge: 3200,
    maxTexts: 12,
    fonts: {
      sans:    '"Inter","Segoe UI",Helvetica,Arial,sans-serif',
      serif:   'Georgia,"Times New Roman",serif',
      mono:    'ui-monospace,Menlo,Consolas,monospace',
      hand:    '"Caveat","Segoe Print","Bradley Hand","Comic Sans MS",cursive',
      display: 'Impact,"Arial Black",sans-serif',
    },
  };

  /* ---------- Elements ---------- */
  const $ = (id) => document.getElementById(id);
  const el = {
    canvas: $('preview'), wrap: $('canvasWrap'), empty: $('empty'),
    grid: $('grid'), fileInput: $('fileInput'), replaceInput: $('replaceInput'),
    uploadBtn: $('uploadBtn'), emptyUpload: $('emptyUpload'),
    durRange: $('durationRange'), durOut: $('durationOut'), durMin: $('durMin'), durMax: $('durMax'),
    play: $('playBtn'), scrub: $('scrub'), timeOut: $('timeOut'),
    meta: $('meta'), notice: $('notice'), sizes: $('sizes'),
    download: $('downloadBtn'), downloadLabel: $('downloadLabel'), downloadProgress: $('downloadProgress'),
    title: $('title'), tagline: $('tagline'), wordmark: $('wordmark'),
    inapp: $('inappDialog'),
    adjust: $('adjust'), adjTitle: $('adjTitle'), adjZoom: $('adjZoom'), adjX: $('adjX'), adjY: $('adjY'), adjReset: $('adjReset'),
    addText: $('addText'), textList: $('textList'), textEditor: $('textEditor'), textTip: $('textTip'),
    txtContent: $('txtContent'), txtFont: $('txtFont'), txtSize: $('txtSize'), txtColor: $('txtColor'),
    txtBold: $('txtBold'), txtItalic: $('txtItalic'), txtBox: $('txtBox'), txtBoxColor: $('txtBoxColor'),
    txtStart: $('txtStart'), txtEnd: $('txtEnd'), txtStartOut: $('txtStartOut'), txtEndOut: $('txtEndOut'), txtDelete: $('txtDelete'),
    bgColor: $('bgColor'), insetRange: $('insetRange'), insetOut: $('insetOut'),
  };
  const pctx = el.canvas.getContext('2d');

  el.title.textContent = CONFIG.title;
  el.tagline.textContent = CONFIG.tagline;
  el.wordmark.textContent = CONFIG.wordmark;
  document.title = CONFIG.appName;
  el.downloadLabel.textContent = 'Download ' + CONFIG.fileExt.toUpperCase();

  /* ---------- State ---------- */
  const state = {
    photos: [],            // { id, bitmap, thumb, name, adj:{zoom,x,y} }
    texts: [],             // see newText()
    orient: 'horizontal',
    fit: 'fill',           // 'fill' | 'fit'
    bg: '#ffffff',
    inset: 0.14,           // size of the shrunken photo as a fraction of the frame
    durationRatio: 1,
    time: 0,
    playing: false,
    lastTick: 0,
    activeId: null,        // selected photo
    activeTextId: null,
    tab: 'photos',
    exporting: false,
    replaceId: null,
  };
  let nextId = 1;
  let textBounds = [];     // hit boxes of text in the preview, canvas pixels

  /* ---------- Deterministic landing spots for the shrunken photo ---------- */
  function mulberry32(a) {
    return () => {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const anchors = (() => {
    const rnd = mulberry32(2026);
    const list = [];
    let side = 0;
    for (let i = 0; i < CONFIG.maxPhotos; i++) {
      side = side === 1 ? -1 : 1;
      list.push({ x: 0.5 + side * (0.12 + rnd() * 0.26), y: 0.26 + rnd() * 0.48 });
    }
    return list;
  })();

  /* ---------- Timing ---------- */
  function durationRange() {
    const n = Math.max(state.photos.length, CONFIG.minPhotos);
    return { min: CONFIG.perPhotoMin * n, max: CONFIG.perPhotoMax * n };
  }
  function duration() {
    const { min, max } = durationRange();
    return Math.round((min + (max - min) * state.durationRatio) * 10) / 10;
  }
  const easeOutCubic = (k) => 1 - Math.pow(1 - k, 3);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  // time at which photo i is fully on screen (used to preview a selected photo)
  function holdTime(i) {
    const n = state.photos.length;
    if (n < 2 || i <= 0) return 0;
    const T = duration();
    const u = T / ((n - 1) + CONFIG.introHold + CONFIG.outroHold);
    const t = u * CONFIG.introHold + (i - 1) * u + CONFIG.transitionShare * u + (1 - CONFIG.transitionShare) * u * 0.5;
    return Math.min(T, t);
  }

  /* ---------- Drawing: photos ---------- */
  function photoRect(photo, x, y, w, h) {
    const iw = photo.bitmap.width, ih = photo.bitmap.height;
    const base = state.fit === 'fit' ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih);
    const sc = base * photo.adj.zoom;
    const dw = iw * sc, dh = ih * sc;
    return {
      dw, dh,
      dx: x + (w - dw) / 2 + photo.adj.x * Math.max(0, (dw - w) / 2),
      dy: y + (h - dh) / 2 + photo.adj.y * Math.max(0, (dh - h) / 2),
    };
  }

  function drawPhoto(ctx, photo, x, y, w, h) {
    const r = photoRect(photo, x, y, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    if (state.fit === 'fit') { ctx.fillStyle = state.bg; ctx.fillRect(x, y, w, h); }
    ctx.drawImage(photo.bitmap, r.dx, r.dy, r.dw, r.dh);
    ctx.restore();
  }

  // A photo as it looks once its transition has finished: the photo plus
  // the previous scene shrunk down at its landing spot.
  function drawFinal(ctx, i, x, y, w, h, depth) {
    drawPhoto(ctx, state.photos[i], x, y, w, h);
    if (i === 0 || depth >= 3 || w < 6) return;
    const s = state.inset;
    const a = anchors[i - 1];
    const iw = w * s, ih = h * s;
    const ix = x + a.x * w - iw / 2, iy = y + a.y * h - ih / 2;
    drawEdge(ctx, ix, iy, iw, ih);
    drawFinal(ctx, i - 1, ix, iy, iw, ih, depth + 1);
  }

  function drawEdge(ctx, x, y, w, h) {
    const pad = [w * 0.05, w * 0.025];
    const alpha = [0.07, 0.12];
    ctx.save();
    ctx.fillStyle = '#000';
    for (let k = 0; k < 2; k++) {
      ctx.globalAlpha = alpha[k];
      ctx.fillRect(x - pad[k], y - pad[k], w + pad[k] * 2, h + pad[k] * 2);
    }
    ctx.restore();
  }

  // Transition j -> j+1. k runs 0..1 (already eased).
  function drawTransition(ctx, W, H, j, k) {
    const s = state.inset;
    const a = anchors[j];
    const ax = a.x * W, ay = a.y * H;
    const Z = Math.pow(s, -(1 - k));
    const cx = ax - (ax - W / 2) * k / Z;
    const cy = ay - (ay - H / 2) * k / Z;

    ctx.save();
    ctx.setTransform(Z, 0, 0, Z, W / 2 - cx * Z, H / 2 - cy * Z);
    drawPhoto(ctx, state.photos[j + 1], 0, 0, W, H);
    const iw = W * s, ih = H * s;
    const ix = ax - iw / 2, iy = ay - ih / 2;
    drawEdge(ctx, ix, iy, iw, ih);
    drawFinal(ctx, j, ix, iy, iw, ih, 1);
    ctx.restore();
  }

  /* ---------- Drawing: text ---------- */
  function fontString(tx, px) {
    return `${tx.italic ? 'italic ' : ''}${tx.bold ? '700' : '400'} ${px}px ${CONFIG.fonts[tx.font] || CONFIG.fonts.sans}`;
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
  }

  function drawTexts(ctx, W, H, t, T, record) {
    if (record) textBounds = [];
    const FADE = 0.25;
    for (const tx of state.texts) {
      if (!tx.text.trim()) continue;
      const a = tx.start * T, b = tx.end * T;
      if (t < a - 1e-6 || t > b + 1e-6) continue;
      const fadeIn = tx.start <= 0 ? 1 : (t - a) / FADE;
      const fadeOut = tx.end >= 1 ? 1 : (b - t) / FADE;
      const alpha = clamp(Math.min(fadeIn, fadeOut), 0, 1);

      let size = tx.size * H;
      const lines = tx.text.split('\n');
      ctx.save();
      ctx.font = fontString(tx, size);
      let maxW = Math.max(...lines.map((l) => ctx.measureText(l).width));
      const limit = W * 0.92;
      if (maxW > limit) { size *= limit / maxW; ctx.font = fontString(tx, size); maxW = limit; }
      const lh = size * 1.2;
      const totalH = lh * lines.length;
      const cx = tx.x * W, cy = tx.y * H;
      const pad = tx.box ? size * 0.35 : size * 0.1;
      const bx = cx - maxW / 2 - pad, by = cy - totalH / 2 - pad * 0.6;
      const bw = maxW + pad * 2, bh = totalH + pad * 1.2;

      ctx.globalAlpha = alpha;
      if (tx.box) {
        ctx.fillStyle = tx.boxColor;
        roundRectPath(ctx, bx, by, bw, bh, size * 0.25);
        ctx.fill();
      } else {
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = size * 0.2;
        ctx.shadowOffsetY = size * 0.05;
      }
      ctx.fillStyle = tx.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      lines.forEach((l, k) => ctx.fillText(l, cx, cy - totalH / 2 + lh * (k + 0.5)));
      ctx.restore();

      if (record) textBounds.push({ id: tx.id, x: bx, y: by, w: bw, h: bh });
    }
  }

  /* ---------- Drawing: whole frame ---------- */
  function renderAt(ctx, W, H, t, T, record) {
    const n = state.photos.length;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.globalAlpha = 1;
    ctx.fillStyle = state.fit === 'fit' ? state.bg : '#f3ead0';
    ctx.fillRect(0, 0, W, H);

    if (n === 1) drawFinal(ctx, 0, 0, 0, W, H, 0);
    else if (n > 1) {
      const u = T / ((n - 1) + CONFIG.introHold + CONFIG.outroHold);
      const rel = t - u * CONFIG.introHold;
      const j = Math.floor(rel / u);
      if (rel < 0) drawFinal(ctx, 0, 0, 0, W, H, 0);
      else if (j >= n - 1) drawFinal(ctx, n - 1, 0, 0, W, H, 0);
      else {
        const local = (rel - j * u) / (CONFIG.transitionShare * u);
        if (local >= 1) drawFinal(ctx, j + 1, 0, 0, W, H, 0);
        else drawTransition(ctx, W, H, j, easeOutCubic(Math.max(0, local)));
      }
    }
    drawTexts(ctx, W, H, t, T, record);
  }

  /* ---------- Preview ---------- */
  function previewSize() {
    const { w, h } = CONFIG.sizes[state.orient];
    const sc = CONFIG.previewLong / Math.max(w, h);
    return { w: Math.round(w * sc), h: Math.round(h * sc) };
  }

  function drawPreview() {
    const { w, h } = previewSize();
    if (el.canvas.width !== w || el.canvas.height !== h) { el.canvas.width = w; el.canvas.height = h; }
    renderAt(pctx, w, h, state.time, duration(), true);
  }

  const fmt = (x) => x.toFixed(1);

  function paint(input) {
    const min = Number(input.min) || 0, max = Number(input.max) || 100;
    const p = ((Number(input.value) - min) / (max - min)) * 100;
    input.style.setProperty('--rail', `linear-gradient(to right, var(--accent) ${p}%, #eadfae ${p}%)`);
  }

  function activePhoto() { return state.photos.find((p) => p.id === state.activeId) || null; }
  function activeText() { return state.texts.find((x) => x.id === state.activeTextId) || null; }

  function syncUI() {
    const T = duration();
    const { min, max } = durationRange();
    const n = state.photos.length;
    const size = CONFIG.sizes[state.orient];

    el.durOut.textContent = fmt(T) + ' s';
    el.durMin.textContent = fmt(min) + ' s';
    el.durMax.textContent = fmt(max) + ' s';
    paint(el.durRange);

    el.meta.textContent = `${size.ratio} · ${size.w} × ${size.h} · ${fmt(T)} seconds`;
    el.timeOut.textContent = `${fmt(state.time)} / ${fmt(T)} s`;
    el.scrub.value = T ? Math.round((state.time / T) * 1000) : 0;
    paint(el.scrub);
    el.play.textContent = state.playing ? 'Pause' : 'Play';

    const ratio = size.w / size.h;
    el.wrap.style.aspectRatio = `${size.w} / ${size.h}`;
    el.wrap.style.width = `min(100%, ${(62 * ratio).toFixed(1)}vh, 700px)`;
    el.empty.hidden = n > 0;
    el.play.disabled = n < 1;
    el.scrub.disabled = n < CONFIG.minPhotos;
    el.durRange.disabled = n < CONFIG.minPhotos;
    el.download.disabled = n < CONFIG.minPhotos || state.exporting;
    el.uploadBtn.textContent = n >= CONFIG.maxPhotos ? `Photo limit reached (${CONFIG.maxPhotos})` : 'Upload photos';
    el.uploadBtn.disabled = state.exporting || n >= CONFIG.maxPhotos;

    el.sizes.querySelectorAll('.chip').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.size === state.orient)));

    // text time labels follow the duration
    const tx = activeText();
    if (tx) {
      el.txtStartOut.textContent = fmt(tx.start * T) + ' s';
      el.txtEndOut.textContent = fmt(tx.end * T) + ' s';
    }
    el.insetOut.textContent = Math.round(state.inset * 100) + '%';
    const canPan = !!activePhoto() && state.tab === 'photos';
    el.wrap.classList.toggle('grab', canPan);
    // only block page scrolling on touch screens while dragging in the preview is useful
    el.wrap.style.touchAction = (canPan || (state.tab === 'text' && state.texts.length)) ? 'none' : 'auto';
  }

  function refresh() { syncUI(); drawPreview(); }

  /* ---------- Playback ---------- */
  function tick(now) {
    if (!state.playing) return;
    const T = duration();
    state.time += (now - state.lastTick) / 1000;
    state.lastTick = now;
    if (state.time >= T) { state.time = T; state.playing = false; }
    refresh();
    if (state.playing) requestAnimationFrame(tick);
  }
  function play() {
    if (state.photos.length < 1) return;
    if (state.time >= duration() - 0.01) state.time = 0;
    state.playing = true;
    state.lastTick = performance.now();
    requestAnimationFrame(tick);
    syncUI();
  }
  function pause() { state.playing = false; syncUI(); }

  el.play.addEventListener('click', () => (state.playing ? pause() : play()));
  el.scrub.addEventListener('input', () => {
    state.playing = false;
    state.time = (el.scrub.value / 1000) * duration();
    refresh();
  });
  el.durRange.addEventListener('input', () => {
    const f = state.time / duration();
    state.durationRatio = el.durRange.value / 1000;
    state.time = f * duration();
    refresh();
  });

  /* ---------- Frame size chips ---------- */
  Object.entries(CONFIG.sizes).forEach(([key, s]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.dataset.size = key;
    b.textContent = `${s.label} ${s.ratio}`;
    b.addEventListener('click', () => { state.orient = key; refresh(); });
    el.sizes.appendChild(b);
  });

  /* ---------- Tabs ---------- */
  function setTab(name) {
    state.tab = name;
    document.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === name)));
    document.querySelectorAll('.pane').forEach((p) => { p.hidden = p.dataset.pane !== name; });
    syncUI();
  }
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => setTab(t.dataset.tab)));

  /* ---------- Frame tab ---------- */
  document.querySelectorAll('input[name="fit"]').forEach((r) =>
    r.addEventListener('change', () => { if (r.checked) { state.fit = r.value; refresh(); } }));
  el.bgColor.addEventListener('input', () => { state.bg = el.bgColor.value; refresh(); });
  el.insetRange.addEventListener('input', () => { state.inset = el.insetRange.value / 100; paint(el.insetRange); refresh(); });

  /* ---------- Photos ---------- */
  function say(msg, ok) {
    el.notice.textContent = msg || '';
    el.notice.classList.toggle('ok', !!ok);
  }

  async function loadBitmap(file) {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { bmp = await createImageBitmap(file); }
    const long = Math.max(bmp.width, bmp.height);
    if (long > CONFIG.maxBitmapEdge) {
      const sc = CONFIG.maxBitmapEdge / long;
      const small = await createImageBitmap(bmp, {
        resizeWidth: Math.round(bmp.width * sc), resizeHeight: Math.round(bmp.height * sc), resizeQuality: 'high',
      });
      bmp.close();
      bmp = small;
    }
    return bmp;
  }

  function makeThumb(bmp) {
    const c = document.createElement('canvas');
    const w = 240, h = 264;
    c.width = w; c.height = h;
    const x = c.getContext('2d');
    const s = Math.max(w / bmp.width, h / bmp.height);
    x.drawImage(bmp, (w - bmp.width * s) / 2, (h - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
    return c.toDataURL('image/jpeg', 0.8);
  }

  const newAdj = () => ({ zoom: 1, x: 0, y: 0 });

  async function addFiles(fileList) {
    const files = [...fileList].filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
    if (!files.length) { say('Choose image files (JPG, PNG, WebP, or HEIC on Safari).'); return; }
    const room = CONFIG.maxPhotos - state.photos.length;
    const take = files.slice(0, room);
    const skipped = files.length - take.length;
    const failed = [];
    say('Loading photos…', true);
    for (const f of take) {
      try {
        const bitmap = await loadBitmap(f);
        state.photos.push({ id: nextId++, bitmap, thumb: makeThumb(bitmap), name: f.name, adj: newAdj() });
      } catch (e) { failed.push(f.name); }
    }
    const msgs = [];
    if (failed.length) msgs.push(`Couldn't open ${failed.join(', ')}. Try JPG or PNG.`);
    if (skipped > 0) msgs.push(`Only ${CONFIG.maxPhotos} photos fit, so ${skipped} weren't added.`);
    say(msgs.join(' '));
    state.time = 0;
    renderGrid();
    refresh();
  }

  const ICONS = {
    earlier: '<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>',
    later: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
    replace: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 0 1 13.5-5.8L20 8"/><path d="M20 3v5h-5"/><path d="M20 12a8 8 0 0 1-13.5 5.8L4 16"/><path d="M4 21v-5h5"/></svg>',
    remove: '<svg viewBox="0 0 24 24"><path d="M5 7h14"/><path d="M10 7V4h4v3"/><path d="M7 7l1 13h8l1-13"/></svg>',
  };

  function renderGrid() {
    el.grid.innerHTML = '';
    state.photos.forEach((p, i) => {
      const li = document.createElement('li');
      li.className = 'tile' + (p.id === state.activeId ? ' active' : '');
      li.dataset.id = p.id;
      li.tabIndex = 0;
      li.innerHTML = `
        <img alt="Photo ${i + 1}" src="${p.thumb}">
        <span class="num">${i + 1}</span>
        <div class="tools">
          <button class="tool" data-act="earlier" aria-label="Move earlier" title="Move earlier" ${i === 0 ? 'disabled' : ''}>${ICONS.earlier}</button>
          <button class="tool" data-act="later" aria-label="Move later" title="Move later" ${i === state.photos.length - 1 ? 'disabled' : ''}>${ICONS.later}</button>
          <button class="tool" data-act="replace" aria-label="Replace" title="Replace">${ICONS.replace}</button>
          <button class="tool" data-act="remove" aria-label="Remove photo" title="Remove photo">${ICONS.remove}</button>
        </div>`;
      el.grid.appendChild(li);
    });
    syncAdjust();
  }

  function syncAdjust() {
    const p = activePhoto();
    el.adjust.hidden = !p;
    if (!p) return;
    const idx = state.photos.indexOf(p);
    el.adjTitle.textContent = `Adjust photo ${idx + 1}`;
    el.adjZoom.value = Math.round(p.adj.zoom * 100);
    el.adjX.value = Math.round(p.adj.x * 100);
    el.adjY.value = Math.round(p.adj.y * 100);
    [el.adjZoom, el.adjX, el.adjY].forEach(paint);
  }

  function selectPhoto(id) {
    state.activeId = state.activeId === id ? null : id;
    const p = activePhoto();
    if (p) {
      state.playing = false;
      state.time = holdTime(state.photos.indexOf(p));
    }
    renderGrid();
    refresh();
  }

  el.grid.addEventListener('click', (e) => {
    const tile = e.target.closest('.tile');
    if (!tile) return;
    const id = Number(tile.dataset.id);
    const btn = e.target.closest('.tool');
    const idx = state.photos.findIndex((p) => p.id === id);
    if (!btn) { selectPhoto(id); return; }
    const act = btn.dataset.act;
    if (act === 'earlier' && idx > 0) swap(idx, idx - 1);
    else if (act === 'later' && idx < state.photos.length - 1) swap(idx, idx + 1);
    else if (act === 'replace') { state.replaceId = id; el.replaceInput.value = ''; el.replaceInput.click(); return; }
    else if (act === 'remove') {
      state.photos[idx].bitmap.close();
      state.photos.splice(idx, 1);
      state.activeId = null;
      state.time = Math.min(state.time, duration());
    }
    renderGrid();
    refresh();
  });

  function swap(a, b) { [state.photos[a], state.photos[b]] = [state.photos[b], state.photos[a]]; }

  el.replaceInput.addEventListener('change', async () => {
    const f = el.replaceInput.files[0];
    if (!f) return;
    try {
      const bitmap = await loadBitmap(f);
      const p = state.photos.find((x) => x.id === state.replaceId);
      if (p) { p.bitmap.close(); p.bitmap = bitmap; p.thumb = makeThumb(bitmap); p.name = f.name; p.adj = newAdj(); }
      say('');
    } catch (e) { say(`Couldn't open ${f.name}. Try JPG or PNG.`); }
    renderGrid();
    refresh();
  });

  const openPicker = () => { el.fileInput.value = ''; el.fileInput.click(); };
  el.uploadBtn.addEventListener('click', openPicker);
  el.emptyUpload.addEventListener('click', openPicker);
  el.fileInput.addEventListener('change', () => addFiles(el.fileInput.files));

  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  });

  /* ---------- Adjust photo ---------- */
  function onAdjust() {
    const p = activePhoto();
    if (!p) return;
    p.adj.zoom = el.adjZoom.value / 100;
    p.adj.x = el.adjX.value / 100;
    p.adj.y = el.adjY.value / 100;
    [el.adjZoom, el.adjX, el.adjY].forEach(paint);
    refresh();
  }
  [el.adjZoom, el.adjX, el.adjY].forEach((i) => i.addEventListener('input', onAdjust));
  el.adjReset.addEventListener('click', () => {
    const p = activePhoto();
    if (!p) return;
    p.adj = newAdj();
    syncAdjust();
    refresh();
  });

  /* ---------- Text layers ---------- */
  function newText() {
    return {
      id: nextId++, text: 'Your text', font: 'sans', size: 0.07, color: '#ffffff',
      bold: true, italic: false, box: false, boxColor: '#000000',
      x: 0.5, y: 0.85, start: 0, end: 1,
    };
  }

  function renderTextList() {
    el.textList.innerHTML = '';
    state.texts.forEach((tx, i) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `${i + 1}. ${tx.text.replace(/\n/g, ' ') || '(empty)'}`;
      b.setAttribute('aria-current', String(tx.id === state.activeTextId));
      b.addEventListener('click', () => selectText(tx.id));
      li.appendChild(b);
      el.textList.appendChild(li);
    });
    el.addText.disabled = state.texts.length >= CONFIG.maxTexts;
    el.textTip.hidden = state.texts.length > 0 && !!state.activeTextId;
  }

  function fillEditor(tx) {
    el.textEditor.hidden = !tx;
    if (!tx) return;
    el.txtContent.value = tx.text;
    el.txtFont.value = tx.font;
    el.txtSize.value = Math.round(tx.size * 1000);
    el.txtColor.value = tx.color;
    el.txtBold.checked = tx.bold;
    el.txtItalic.checked = tx.italic;
    el.txtBox.checked = tx.box;
    el.txtBoxColor.value = tx.boxColor;
    el.txtStart.value = Math.round(tx.start * 1000);
    el.txtEnd.value = Math.round(tx.end * 1000);
    [el.txtSize, el.txtStart, el.txtEnd].forEach(paint);
  }

  function selectText(id) {
    state.activeTextId = id;
    const tx = activeText();
    fillEditor(tx);
    renderTextList();
    if (tx) {
      const T = duration();
      if (state.time < tx.start * T || state.time > tx.end * T) {
        state.playing = false;
        state.time = clamp(((tx.start + tx.end) / 2) * T, 0, T);
      }
    }
    refresh();
  }

  el.addText.addEventListener('click', () => {
    if (state.texts.length >= CONFIG.maxTexts) return;
    const tx = newText();
    state.texts.push(tx);
    selectText(tx.id);
    el.txtContent.focus();
    el.txtContent.select();
  });

  function onTextEdit() {
    const tx = activeText();
    if (!tx) return;
    tx.text = el.txtContent.value;
    tx.font = el.txtFont.value;
    tx.size = el.txtSize.value / 1000;
    tx.color = el.txtColor.value;
    tx.bold = el.txtBold.checked;
    tx.italic = el.txtItalic.checked;
    tx.box = el.txtBox.checked;
    tx.boxColor = el.txtBoxColor.value;
    tx.start = el.txtStart.value / 1000;
    tx.end = Math.max(el.txtEnd.value / 1000, tx.start + 0.02);
    if (tx.end > 1) { tx.end = 1; tx.start = Math.min(tx.start, 0.98); }
    [el.txtSize, el.txtStart, el.txtEnd].forEach(paint);
    renderTextList();
    refresh();
  }
  [el.txtContent, el.txtFont, el.txtSize, el.txtColor, el.txtBold, el.txtItalic, el.txtBox, el.txtBoxColor, el.txtStart, el.txtEnd]
    .forEach((i) => i.addEventListener('input', onTextEdit));

  el.txtDelete.addEventListener('click', () => {
    state.texts = state.texts.filter((x) => x.id !== state.activeTextId);
    state.activeTextId = null;
    fillEditor(null);
    renderTextList();
    refresh();
  });

  /* ---------- Drag in the preview: move text, or pan the selected photo ---------- */
  let drag = null;
  function canvasPoint(e) {
    const r = el.canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * el.canvas.width) / r.width, y: ((e.clientY - r.top) * el.canvas.height) / r.height };
  }

  el.canvas.addEventListener('pointerdown', (e) => {
    if (state.exporting) return;
    const pt = canvasPoint(e);
    const hit = [...textBounds].reverse().find((b) => pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h);
    if (hit) {
      const tx = state.texts.find((x) => x.id === hit.id);
      if (state.tab !== 'text') setTab('text');
      state.playing = false;
      if (state.activeTextId !== tx.id) selectText(tx.id);
      drag = { kind: 'text', tx, px: pt.x, py: pt.y, ox: tx.x, oy: tx.y };
    } else if (activePhoto() && state.tab === 'photos') {
      state.playing = false;
      const p = activePhoto();
      drag = { kind: 'photo', p, px: pt.x, py: pt.y, ox: p.adj.x, oy: p.adj.y };
      el.wrap.classList.add('grabbing');
    } else return;
    el.canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  el.canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const pt = canvasPoint(e);
    const W = el.canvas.width, H = el.canvas.height;
    const dx = pt.x - drag.px, dy = pt.y - drag.py;
    if (drag.kind === 'text') {
      drag.tx.x = clamp(drag.ox + dx / W, 0.02, 0.98);
      drag.tx.y = clamp(drag.oy + dy / H, 0.02, 0.98);
    } else {
      const r = photoRect(drag.p, 0, 0, W, H);
      const rx = Math.max(1, (r.dw - W) / 2), ry = Math.max(1, (r.dh - H) / 2);
      drag.p.adj.x = clamp(drag.ox + dx / rx, -1, 1);
      drag.p.adj.y = clamp(drag.oy + dy / ry, -1, 1);
      syncAdjust();
    }
    refresh();
  });
  const endDrag = () => { drag = null; el.wrap.classList.remove('grabbing'); };
  el.canvas.addEventListener('pointerup', endDrag);
  el.canvas.addEventListener('pointercancel', endDrag);

  /* ---------- Export ---------- */
  async function pickEncoderConfig(w, h) {
    const codecs = ['avc1.640033', 'avc1.640034', 'avc1.640032', 'avc1.4d0033', 'avc1.4d0032'];
    for (const codec of codecs) {
      const cfg = { codec, width: w, height: h, bitrate: CONFIG.bitrate, framerate: CONFIG.fps };
      try {
        const res = await VideoEncoder.isConfigSupported(cfg);
        if (res.supported) return cfg;
      } catch (e) { /* try next */ }
    }
    return null;
  }

  function setProgress(p) {
    el.downloadProgress.style.width = (p * 100).toFixed(1) + '%';
    el.downloadLabel.textContent = `Rendering ${Math.round(p * 100)}%`;
  }

  async function exportVideo() {
    if (state.exporting || state.photos.length < CONFIG.minPhotos) return;
    if (!('VideoEncoder' in window)) {
      say('This browser can\'t create video files. Open this page in Chrome, Edge, or Safari 16.4+.');
      return;
    }
    const { w: W, h: H } = CONFIG.sizes[state.orient];
    const cfg = await pickEncoderConfig(W, H);
    if (!cfg) { say('This browser can\'t encode video at this size. Try Chrome or Edge on a computer.'); return; }

    pause();
    state.exporting = true;
    say('');
    syncUI();
    setProgress(0);

    const T = duration();
    const total = Math.max(1, Math.round(T * CONFIG.fps));
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');

    try {
      const target = new Mp4Muxer.ArrayBufferTarget();
      const muxer = new Mp4Muxer.Muxer({ target, video: { codec: 'avc', width: W, height: H }, fastStart: 'in-memory' });
      let encError = null;
      const encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (e) => { encError = e; },
      });
      encoder.configure(cfg);

      for (let f = 0; f < total; f++) {
        if (encError) throw encError;
        const t = Math.min(T, (f / (total - 1 || 1)) * T);
        renderAt(ctx, W, H, t, T, false);
        const frame = new VideoFrame(canvas, { timestamp: Math.round((f * 1e6) / CONFIG.fps), duration: Math.round(1e6 / CONFIG.fps) });
        encoder.encode(frame, { keyFrame: f % CONFIG.fps === 0 });
        frame.close();
        while (encoder.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4));
        if (f % 3 === 0) { setProgress(f / total); await new Promise((r) => setTimeout(r)); }
      }
      await encoder.flush();
      encoder.close();
      muxer.finalize();

      const blob = new Blob([target.buffer], { type: CONFIG.fileExt === 'mov' ? 'video/quicktime' : 'video/mp4' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${CONFIG.fileName}.${CONFIG.fileExt}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      say('Your video is saved.', true);
    } catch (e) {
      console.error(e);
      say('Rendering stopped. Try fewer photos or a computer browser such as Chrome.');
    } finally {
      state.exporting = false;
      el.downloadLabel.textContent = 'Download ' + CONFIG.fileExt.toUpperCase();
      el.downloadProgress.style.width = '0%';
      refresh();
    }
  }
  el.download.addEventListener('click', exportVideo);

  /* ---------- Start ---------- */
  if (/Instagram|FBAN|FBAV/i.test(navigator.userAgent) && el.inapp.showModal) el.inapp.showModal();
  [el.insetRange, el.durRange, el.scrub].forEach(paint);
  renderGrid();
  renderTextList();
  refresh();
})();
