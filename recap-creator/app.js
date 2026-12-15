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
    maxTexts: 40,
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
    adjSpot: $('adjSpot'), adjSpotReset: $('adjSpotReset'),
    adjText: $('adjText'), adjTextStyle: $('adjTextStyle'),
    addText: $('addText'), textList: $('textList'), textEditor: $('textEditor'), textTip: $('textTip'),
    txtContent: $('txtContent'), txtTarget: $('txtTarget'), txtAttachTip: $('txtAttachTip'), txtTiming: $('txtTiming'),
    txtFont: $('txtFont'), txtSize: $('txtSize'), txtColor: $('txtColor'),
    txtBold: $('txtBold'), txtItalic: $('txtItalic'), txtBox: $('txtBox'), txtBoxColor: $('txtBoxColor'),
    txtStart: $('txtStart'), txtEnd: $('txtEnd'), txtStartOut: $('txtStartOut'), txtEndOut: $('txtEndOut'), txtDelete: $('txtDelete'),
    audioFileBtn: $('audioFileBtn'), audioVideoBtn: $('audioVideoBtn'),
    audioFileInput: $('audioFileInput'), audioVideoInput: $('audioVideoInput'),
    audioUrl: $('audioUrl'), audioUrlBtn: $('audioUrlBtn'),
    audioCard: $('audioCard'), audioName: $('audioName'), audioBadge: $('audioBadge'), audioMeta: $('audioMeta'),
    audioPreviewBtn: $('audioPreviewBtn'), audioOffset: $('audioOffset'), audioOffsetOut: $('audioOffsetOut'),
    audioVol: $('audioVol'), audioVolOut: $('audioVolOut'), audioLoop: $('audioLoop'), audioFade: $('audioFade'),
    audioRemove: $('audioRemove'), audioEmptyTip: $('audioEmptyTip'),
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
    audio: null,           // { name, sourceKind, buffer, duration, offset, volume, loop, fadeOut }
    audioLoading: false,
    tab: 'photos',
    exporting: false,
    replaceId: null,
  };
  let nextId = 1;
  let textBounds = [];     // hit boxes of text in the preview, canvas pixels
  let insetBounds = null;  // hit box of the primary shrunken photo in the preview, canvas pixels
  let hoverInset = false;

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

  function getAnchor(i) {
    const s = state.inset;
    const raw = state.photos[i]?.spot || anchors[i - 1] || { x: 0.5, y: 0.5 };
    return { x: clamp(raw.x, s / 2, 1 - s / 2), y: clamp(raw.y, s / 2, 1 - s / 2) };
  }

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
  // any text attached to it, plus the previous scene shrunk down at its landing spot.
  function drawFinal(ctx, i, x, y, w, h, depth, record = false) {
    const photo = state.photos[i];
    drawPhoto(ctx, photo, x, y, w, h);
    drawPhotoTexts(ctx, photo.id, x, y, w, h, record && depth === 0);
    if (i === 0 || depth >= 3 || w < 6) return;
    const s = state.inset;
    const a = getAnchor(i);
    const iw = w * s, ih = h * s;
    const ix = x + a.x * w - iw / 2, iy = y + a.y * h - ih / 2;
    if (record && depth === 0) insetBounds = { photoIndex: i, x: ix, y: iy, w: iw, h: ih };
    drawEdge(ctx, ix, iy, iw, ih);
    drawFinal(ctx, i - 1, ix, iy, iw, ih, depth + 1, false);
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
  function drawTransition(ctx, W, H, j, k, record = false) {
    const s = state.inset;
    const a = getAnchor(j + 1);
    const ax = a.x * W, ay = a.y * H;
    const Z = Math.pow(s, -(1 - k));
    const cx = ax - (ax - W / 2) * k / Z;
    const cy = ay - (ay - H / 2) * k / Z;

    ctx.save();
    ctx.setTransform(Z, 0, 0, Z, W / 2 - cx * Z, H / 2 - cy * Z);
    const nextPhoto = state.photos[j + 1];
    drawPhoto(ctx, nextPhoto, 0, 0, W, H);
    drawPhotoTexts(ctx, nextPhoto.id, 0, 0, W, H, false);
    const iw = W * s, ih = H * s;
    const ix = ax - iw / 2, iy = ay - ih / 2;
    if (record && k > 0.2) {
      insetBounds = {
        photoIndex: j + 1,
        x: W / 2 + (ix - cx) * Z,
        y: H / 2 + (iy - cy) * Z,
        w: iw * Z,
        h: ih * Z,
      };
    }
    drawEdge(ctx, ix, iy, iw, ih);
    drawFinal(ctx, j, ix, iy, iw, ih, 1, false);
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

  function drawTextItem(ctx, tx, boxX, boxY, boxW, boxH, alpha, record) {
    let size = tx.size * boxH;
    if (size < 0.8 || alpha <= 0) return;
    const lines = tx.text.split('\n');
    ctx.save();
    ctx.font = fontString(tx, size);
    let maxW = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const limit = boxW * 0.92;
    if (maxW > limit && maxW > 0) { size *= limit / maxW; ctx.font = fontString(tx, size); maxW = limit; }
    const lh = size * 1.2;
    const totalH = lh * lines.length;
    const cx = boxX + tx.x * boxW, cy = boxY + tx.y * boxH;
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

  function drawPhotoTexts(ctx, photoId, x, y, w, h, record) {
    const items = state.texts.filter((tx) => tx.photoId === photoId && tx.text.trim());
    if (!items.length) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    for (const tx of items) drawTextItem(ctx, tx, x, y, w, h, 1, record);
    ctx.restore();
  }

  function drawTexts(ctx, W, H, t, T, record) {
    const FADE = 0.25;
    for (const tx of state.texts) {
      if (tx.photoId != null || !tx.text.trim()) continue;
      const a = tx.start * T, b = tx.end * T;
      if (t < a - 1e-6 || t > b + 1e-6) continue;
      const fadeIn = tx.start <= 0 ? 1 : (t - a) / FADE;
      const fadeOut = tx.end >= 1 ? 1 : (b - t) / FADE;
      const alpha = clamp(Math.min(fadeIn, fadeOut), 0, 1);
      drawTextItem(ctx, tx, 0, 0, W, H, alpha, record);
    }
  }

  /* ---------- Drawing: whole frame ---------- */
  function renderAt(ctx, W, H, t, T, record) {
    if (record) { textBounds = []; insetBounds = null; }
    const n = state.photos.length;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.globalAlpha = 1;
    ctx.fillStyle = state.fit === 'fit' ? state.bg : '#f3ead0';
    ctx.fillRect(0, 0, W, H);

    if (n === 1) drawFinal(ctx, 0, 0, 0, W, H, 0, record);
    else if (n > 1) {
      const u = T / ((n - 1) + CONFIG.introHold + CONFIG.outroHold);
      const rel = t - u * CONFIG.introHold;
      const j = Math.floor(rel / u);
      if (rel < 0) drawFinal(ctx, 0, 0, 0, W, H, 0, record);
      else if (j >= n - 1) drawFinal(ctx, n - 1, 0, 0, W, H, 0, record);
      else {
        const local = (rel - j * u) / (CONFIG.transitionShare * u);
        if (local >= 1) drawFinal(ctx, j + 1, 0, 0, W, H, 0, record);
        else drawTransition(ctx, W, H, j, easeOutCubic(Math.max(0, local)), record);
      }
    }
    drawTexts(ctx, W, H, t, T, record);
    if (record && insetBounds && (hoverInset || drag?.kind === 'inset')) {
      ctx.save();
      ctx.strokeStyle = '#f5b800';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(insetBounds.x, insetBounds.y, insetBounds.w, insetBounds.h);
      ctx.restore();
    }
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
  function photoTextFor(photoId) { return state.texts.find((x) => x.photoId === photoId) || null; }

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
    const canDragText = state.texts.some((item) => item.text.trim() && (item.photoId != null || state.tab === 'text'));
    el.wrap.style.touchAction = (canPan || canDragText || n >= 2) ? 'none' : 'auto';
  }

  function refresh() { syncUI(); drawPreview(); }

  /* ---------- Playback ---------- */
  function tick(now) {
    if (!state.playing) return;
    const T = duration();
    state.time += (now - state.lastTick) / 1000;
    state.lastTick = now;
    if (state.time >= T) { state.time = T; pause(); return; }
    refresh();
    if (state.playing) requestAnimationFrame(tick);
  }
  function play() {
    if (state.photos.length < 1) return;
    if (state.time >= duration() - 0.01) state.time = 0;
    state.playing = true;
    state.lastTick = performance.now();
    startRecapAudio();
    requestAnimationFrame(tick);
    syncUI();
  }
  function pause() {
    state.playing = false;
    stopPreviewAudio();
    syncUI();
  }

  el.play.addEventListener('click', () => (state.playing ? pause() : play()));
  el.scrub.addEventListener('input', () => {
    if (state.playing) pause();
    else stopPreviewAudio();
    state.time = (el.scrub.value / 1000) * duration();
    refresh();
  });
  el.durRange.addEventListener('input', () => {
    if (state.playing) pause();
    const f = duration() ? state.time / duration() : 0;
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
        state.photos.push({ id: nextId++, bitmap, thumb: makeThumb(bitmap), name: f.name, adj: newAdj(), spot: null });
      } catch (e) { failed.push(f.name); }
    }
    const msgs = [];
    if (failed.length) msgs.push(`Couldn't open ${failed.join(', ')}. Try JPG or PNG.`);
    if (skipped > 0) msgs.push(`Only ${CONFIG.maxPhotos} photos fit, so ${skipped} weren't added.`);
    say(msgs.join(' '));
    state.time = 0;
    populateTextTargets();
    renderTextList();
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
      const hasTxt = state.texts.some((tx) => tx.photoId === p.id && tx.text.trim());
      const li = document.createElement('li');
      li.className = 'tile' + (p.id === state.activeId ? ' active' : '');
      li.dataset.id = p.id;
      li.tabIndex = 0;
      li.innerHTML = `
        <img alt="Photo ${i + 1}" src="${p.thumb}">
        <span class="num">${i + 1}</span>
        ${hasTxt ? '<span class="has-text" title="Has shrinking text">T</span>' : ''}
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
    el.adjSpot.hidden = idx < 1;
    const ptx = photoTextFor(p.id);
    el.adjText.value = ptx ? ptx.text : '';
    el.adjTextStyle.hidden = !(ptx && ptx.text.trim());
    [el.adjZoom, el.adjX, el.adjY].forEach(paint);
  }

  function selectPhoto(id) {
    state.activeId = state.activeId === id ? null : id;
    const p = activePhoto();
    if (p) {
      pause();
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
      const removedId = state.photos[idx].id;
      state.photos[idx].bitmap.close();
      state.photos.splice(idx, 1);
      state.texts = state.texts.filter((tx) => tx.photoId !== removedId);
      if (state.activeTextId && !activeText()) {
        state.activeTextId = null;
        fillEditor(null);
      }
      state.activeId = null;
      state.time = Math.min(state.time, duration());
    }
    populateTextTargets();
    renderTextList();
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
    if (!e.dataTransfer || !e.dataTransfer.files.length) return;
    const files = [...e.dataTransfer.files];
    const audioFile = files.find((f) => f.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(f.name));
    const videoFile = files.find((f) => f.type.startsWith('video/') || /\.(mp4|mov|webm|m4v|mkv)$/i.test(f.name));
    const imageFiles = files.filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
    if (imageFiles.length) addFiles(imageFiles);
    if (audioFile) loadAudioFromFile(audioFile, 'file');
    else if (videoFile) loadAudioFromFile(videoFile, 'video');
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

  el.adjSpotReset.addEventListener('click', () => {
    const p = activePhoto();
    if (!p) return;
    p.spot = null;
    refresh();
  });

  document.querySelectorAll('.spot-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = activePhoto();
      if (!p) return;
      const m = state.inset / 2 + 0.04;
      const map = {
        tl: { x: m, y: m },
        tr: { x: 1 - m, y: m },
        bl: { x: m, y: 1 - m },
        br: { x: 1 - m, y: 1 - m },
      };
      p.spot = map[btn.dataset.spot] || null;
      refresh();
    });
  });

  el.adjText.addEventListener('input', () => {
    const p = activePhoto();
    if (!p) return;
    const val = el.adjText.value;
    let tx = photoTextFor(p.id);
    if (!tx && val) {
      if (state.texts.length >= CONFIG.maxTexts) {
        say(`Text limit reached (${CONFIG.maxTexts}).`);
        el.adjText.value = '';
        return;
      }
      tx = newText(p.id);
      tx.text = val;
      state.texts.push(tx);
    } else if (tx) {
      tx.text = val;
      if (!val) {
        state.texts = state.texts.filter((x) => x.id !== tx.id);
        if (state.activeTextId === tx.id) { state.activeTextId = null; fillEditor(null); }
      }
    }
    el.adjTextStyle.hidden = !val.trim();
    const tile = el.grid.querySelector(`.tile[data-id="${p.id}"]`);
    if (tile) {
      let badge = tile.querySelector('.has-text');
      if (val.trim() && !badge) {
        badge = document.createElement('span');
        badge.className = 'has-text';
        badge.title = 'Has shrinking text';
        badge.textContent = 'T';
        tile.appendChild(badge);
      } else if (!val.trim() && badge) {
        badge.remove();
      }
    }
    if (tx && state.activeTextId === tx.id && val) el.txtContent.value = val;
    renderTextList();
    refresh();
  });

  el.adjTextStyle.addEventListener('click', () => {
    const p = activePhoto();
    if (!p) return;
    const tx = photoTextFor(p.id);
    if (!tx) return;
    setTab('text');
    selectText(tx.id);
  });

  /* ---------- Text layers ---------- */
  function newText(photoId = null) {
    return {
      id: nextId++, text: 'Your text', font: 'sans', size: 0.07, color: '#ffffff',
      bold: true, italic: false, box: false, boxColor: '#000000',
      x: 0.5, y: 0.85, start: 0, end: 1, photoId,
    };
  }

  function populateTextTargets() {
    const cur = el.txtTarget.value;
    el.txtTarget.innerHTML = '<option value="">Whole video (stays on top)</option>';
    state.photos.forEach((p, i) => {
      const opt = document.createElement('option');
      opt.value = String(p.id);
      opt.textContent = `Photo ${i + 1} (shrinks with photo)`;
      el.txtTarget.appendChild(opt);
    });
    const tx = activeText();
    el.txtTarget.value = tx && tx.photoId != null ? String(tx.photoId) : cur;
  }

  function photoLabelFor(photoId) {
    if (photoId == null) return '';
    const idx = state.photos.findIndex((p) => p.id === photoId);
    return idx >= 0 ? `[Photo ${idx + 1}] ` : '';
  }

  function renderTextList() {
    el.textList.innerHTML = '';
    state.texts.forEach((tx, i) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `${i + 1}. ${photoLabelFor(tx.photoId)}${tx.text.replace(/\n/g, ' ') || '(empty)'}`;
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
    populateTextTargets();
    el.txtContent.value = tx.text;
    el.txtTarget.value = tx.photoId != null ? String(tx.photoId) : '';
    el.txtTiming.hidden = tx.photoId != null;
    el.txtAttachTip.hidden = tx.photoId == null;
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
      if (tx.photoId != null) {
        const idx = state.photos.findIndex((p) => p.id === tx.photoId);
        if (idx >= 0) {
          pause();
          state.time = holdTime(idx);
        }
      } else {
        const T = duration();
        if (state.time < tx.start * T || state.time > tx.end * T) {
          pause();
          state.time = clamp(((tx.start + tx.end) / 2) * T, 0, T);
        }
      }
    }
    refresh();
  }

  el.addText.addEventListener('click', () => {
    if (state.texts.length >= CONFIG.maxTexts) return;
    const tx = newText(null);
    state.texts.push(tx);
    selectText(tx.id);
    el.txtContent.focus();
    el.txtContent.select();
  });

  function onTextEdit() {
    const tx = activeText();
    if (!tx) return;
    const prevPhotoId = tx.photoId;
    tx.text = el.txtContent.value;
    tx.photoId = el.txtTarget.value ? Number(el.txtTarget.value) : null;
    el.txtTiming.hidden = tx.photoId != null;
    el.txtAttachTip.hidden = tx.photoId == null;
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

    if (tx.photoId != null && tx.photoId !== prevPhotoId) {
      const idx = state.photos.findIndex((p) => p.id === tx.photoId);
      if (idx >= 0) { pause(); state.time = holdTime(idx); }
    }
    renderTextList();
    renderGrid();
    refresh();
  }
  [el.txtContent, el.txtTarget, el.txtFont, el.txtSize, el.txtColor, el.txtBold, el.txtItalic, el.txtBox, el.txtBoxColor, el.txtStart, el.txtEnd]
    .forEach((i) => i.addEventListener('input', onTextEdit));

  el.txtDelete.addEventListener('click', () => {
    state.texts = state.texts.filter((x) => x.id !== state.activeTextId);
    state.activeTextId = null;
    fillEditor(null);
    renderTextList();
    renderGrid();
    refresh();
  });

  /* ---------- Drag in the preview: move text, small pic, or pan the selected photo ---------- */
  let drag = null;
  function canvasPoint(e) {
    const r = el.canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * el.canvas.width) / r.width, y: ((e.clientY - r.top) * el.canvas.height) / r.height };
  }
  const hitBox = (b, pt) => !!b && pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h;

  el.canvas.addEventListener('pointerdown', (e) => {
    if (state.exporting) return;
    const pt = canvasPoint(e);
    const hit = [...textBounds].reverse().find((b) => hitBox(b, pt));
    if (hit) {
      const tx = state.texts.find((x) => x.id === hit.id);
      pause();
      if (!(state.tab === 'photos' && tx.photoId === state.activeId)) {
        if (state.tab !== 'text') setTab('text');
        if (state.activeTextId !== tx.id) selectText(tx.id);
      }
      drag = { kind: 'text', tx, px: pt.x, py: pt.y, ox: tx.x, oy: tx.y };
      el.wrap.classList.add('grabbing');
    } else if (hitBox(insetBounds, pt)) {
      const idx = insetBounds.photoIndex;
      const p = state.photos[idx];
      if (!p) return;
      pause();
      state.time = holdTime(idx);
      const a = getAnchor(idx);
      p.spot = { x: a.x, y: a.y };
      hoverInset = true;
      drag = { kind: 'inset', photo: p, px: pt.x, py: pt.y, ox: a.x, oy: a.y };
      el.wrap.classList.add('grabbing');
    } else if (activePhoto() && state.tab === 'photos') {
      pause();
      const p = activePhoto();
      drag = { kind: 'photo', p, px: pt.x, py: pt.y, ox: p.adj.x, oy: p.adj.y };
      el.wrap.classList.add('grabbing');
    } else return;
    el.canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  el.canvas.addEventListener('pointermove', (e) => {
    const pt = canvasPoint(e);
    if (!drag) {
      const overText = textBounds.some((b) => hitBox(b, pt));
      const overInset = !overText && hitBox(insetBounds, pt);
      el.wrap.classList.toggle('move', overText || overInset);
      if (overInset !== hoverInset) {
        hoverInset = overInset;
        drawPreview();
      }
      return;
    }
    const W = el.canvas.width, H = el.canvas.height;
    const dx = pt.x - drag.px, dy = pt.y - drag.py;
    if (drag.kind === 'text') {
      drag.tx.x = clamp(drag.ox + dx / W, 0.02, 0.98);
      drag.tx.y = clamp(drag.oy + dy / H, 0.02, 0.98);
    } else if (drag.kind === 'inset') {
      const s = state.inset;
      drag.photo.spot = {
        x: clamp(drag.ox + dx / W, s / 2, 1 - s / 2),
        y: clamp(drag.oy + dy / H, s / 2, 1 - s / 2),
      };
    } else {
      const r = photoRect(drag.p, 0, 0, W, H);
      const rx = Math.max(1, (r.dw - W) / 2), ry = Math.max(1, (r.dh - H) / 2);
      drag.p.adj.x = clamp(drag.ox + dx / rx, -1, 1);
      drag.p.adj.y = clamp(drag.oy + dy / ry, -1, 1);
      syncAdjust();
    }
    refresh();
  });
  const endDrag = () => {
    const wasInset = drag?.kind === 'inset';
    drag = null;
    el.wrap.classList.remove('grabbing');
    if (wasInset) drawPreview();
  };
  el.canvas.addEventListener('pointerup', endDrag);
  el.canvas.addEventListener('pointercancel', endDrag);
  el.canvas.addEventListener('pointerleave', () => {
    if (drag) return;
    el.wrap.classList.remove('move');
    if (hoverInset) { hoverInset = false; drawPreview(); }
  });

  /* ---------- Audio ---------- */
  let audioCtx = null;
  let previewSource = null;
  let previewGain = null;
  let auditioning = false;

  function getAudioCtx() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) throw new Error('Web Audio API is not supported in this browser.');
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function stopPreviewAudio() {
    if (previewSource) {
      try { previewSource.onended = null; previewSource.stop(); previewSource.disconnect(); } catch (e) {}
      previewSource = null;
    }
    if (previewGain) {
      try { previewGain.disconnect(); } catch (e) {}
      previewGain = null;
    }
    if (auditioning) {
      auditioning = false;
      el.audioPreviewBtn.textContent = 'Play clip';
    }
  }

  function audioClipStart(audio, atTime) {
    const maxOffset = Math.max(0, audio.duration - 0.1);
    const baseOffset = clamp(audio.offset, 0, maxOffset);
    const clipLen = Math.max(0.1, audio.duration - baseOffset);
    if (audio.loop) {
      return { baseOffset, startOffset: baseOffset + (atTime % clipLen), remaining: Infinity };
    }
    const startOffset = baseOffset + atTime;
    return { baseOffset, startOffset, remaining: Math.max(0, audio.duration - startOffset) };
  }

  function startRecapAudio() {
    stopPreviewAudio();
    const audio = state.audio;
    if (!audio || audio.volume <= 0) return;
    const T = duration();
    const remVideo = Math.max(0, T - state.time);
    if (remVideo <= 0.02) return;

    const { baseOffset, startOffset, remaining } = audioClipStart(audio, state.time);
    if (remaining <= 0.02) return;

    const ctx = getAudioCtx();
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = audio.buffer;
    if (audio.loop) {
      src.loop = true;
      src.loopStart = baseOffset;
      src.loopEnd = audio.duration;
    }
    const now = ctx.currentTime;
    const vol = audio.volume;
    const fadeDur = audio.fadeOut && T > 0.5 ? Math.min(0.8, T * 0.2) : 0;
    if (fadeDur > 0) {
      const fadeStart = T - fadeDur;
      if (state.time < fadeStart) {
        gain.gain.setValueAtTime(vol, now);
        gain.gain.setValueAtTime(vol, now + (fadeStart - state.time));
        gain.gain.linearRampToValueAtTime(0, now + remVideo);
      } else {
        const frac = clamp(remVideo / fadeDur, 0, 1);
        gain.gain.setValueAtTime(vol * frac, now);
        gain.gain.linearRampToValueAtTime(0, now + remVideo);
      }
    } else {
      gain.gain.setValueAtTime(vol, now);
    }

    src.connect(gain);
    gain.connect(ctx.destination);
    if (audio.loop) src.start(now, startOffset);
    else src.start(now, startOffset, Math.min(remVideo, remaining));

    previewSource = src;
    previewGain = gain;
  }

  function toggleAudition() {
    if (!state.audio) return;
    if (auditioning) {
      stopPreviewAudio();
      return;
    }
    if (state.playing) pause();
    stopPreviewAudio();

    const ctx = getAudioCtx();
    const audio = state.audio;
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = audio.buffer;
    const startOffset = clamp(audio.offset, 0, Math.max(0, audio.duration - 0.1));
    const clipDur = Math.min(8, Math.max(0.2, audio.duration - startOffset));
    gain.gain.setValueAtTime(audio.volume, ctx.currentTime);
    src.connect(gain);
    gain.connect(ctx.destination);
    src.onended = () => {
      if (previewSource === src) {
        previewSource = null;
        previewGain = null;
        auditioning = false;
        el.audioPreviewBtn.textContent = 'Play clip';
      }
    };
    auditioning = true;
    el.audioPreviewBtn.textContent = 'Stop clip';
    src.start(ctx.currentTime, startOffset, clipDur);
    previewSource = src;
    previewGain = gain;
  }

  const AUDIO_BADGES = { file: 'MP3 / Audio', video: 'From video', link: 'From link' };

  function syncAudioUI() {
    const a = state.audio;
    el.audioCard.hidden = !a;
    el.audioEmptyTip.hidden = !!a;
    el.audioFileBtn.disabled = state.audioLoading || state.exporting;
    el.audioVideoBtn.disabled = state.audioLoading || state.exporting;
    el.audioUrlBtn.disabled = state.audioLoading || state.exporting;
    el.audioUrlBtn.textContent = state.audioLoading ? 'Loading…' : 'Load';
    if (!a) return;

    const maxOff = Math.max(0, a.duration - 0.5);
    a.offset = clamp(a.offset, 0, maxOff);
    el.audioName.textContent = a.name;
    el.audioName.title = a.name;
    el.audioBadge.textContent = AUDIO_BADGES[a.sourceKind] || 'Audio';
    el.audioMeta.textContent = `${fmt(a.duration)} s · ${a.buffer.numberOfChannels}ch`;
    el.audioOffset.value = maxOff > 0 ? Math.round((a.offset / maxOff) * 1000) : 0;
    el.audioOffset.disabled = maxOff <= 0;
    el.audioOffsetOut.textContent = fmt(a.offset) + ' s';
    el.audioVol.value = Math.round(a.volume * 100);
    el.audioVolOut.textContent = Math.round(a.volume * 100) + '%';
    el.audioLoop.checked = a.loop;
    el.audioFade.checked = a.fadeOut;
    [el.audioOffset, el.audioVol].forEach(paint);
  }

  async function decodeAudioBuffer(arrayBuffer) {
    const ctx = getAudioCtx();
    return ctx.decodeAudioData(arrayBuffer.slice(0));
  }

  function setAudioTrack(name, sourceKind, buffer) {
    if (state.playing) pause();
    else stopPreviewAudio();
    state.audio = {
      name,
      sourceKind,
      buffer,
      duration: buffer.duration,
      offset: 0,
      volume: 1,
      loop: true,
      fadeOut: true,
    };
    syncAudioUI();
  }

  async function loadAudioFromFile(file, sourceKind) {
    if (!file || state.audioLoading) return;
    state.audioLoading = true;
    syncAudioUI();
    say(sourceKind === 'video' ? 'Extracting audio from video…' : 'Loading audio…', true);
    try {
      const buf = await file.arrayBuffer();
      const decoded = await decodeAudioBuffer(buf);
      setAudioTrack(file.name, sourceKind, decoded);
      say(sourceKind === 'video' ? 'Audio extracted from video.' : 'Audio added.', true);
    } catch (e) {
      console.error(e);
      say(sourceKind === 'video'
        ? 'Could not extract audio from this video. Make sure it has an audio track (MP4, MOV, or WebM).'
        : 'Could not read this audio file. Try MP3, WAV, M4A, or OGG.');
    } finally {
      state.audioLoading = false;
      syncAudioUI();
    }
  }

  function isLikelyWebpageLink(urlObj) {
    const host = urlObj.hostname.toLowerCase();
    const hasMediaExt = /\.(mp3|wav|m4a|aac|ogg|oga|flac|opus|mp4|mov|webm|m4v)(\?|#|$)/i.test(urlObj.pathname);
    if (hasMediaExt) return false;
    return /(youtube\.com|youtu\.be|instagram\.com|tiktok\.com|spotify\.com|soundcloud\.com|facebook\.com|x\.com|twitter\.com)$/i.test(host)
      || /\.(youtube\.com|instagram\.com|tiktok\.com|spotify\.com)$/i.test(host);
  }

  async function loadAudioFromUrl(raw) {
    if (state.audioLoading) return;
    const trimmed = raw.trim();
    if (!trimmed) { say('Paste a direct audio or video link first.'); return; }
    let urlObj;
    try { urlObj = new URL(trimmed); }
    catch (e) { say('Enter a valid URL starting with https:// or http://.'); return; }
    if (!/^https?:$/i.test(urlObj.protocol)) {
      say('Only http:// or https:// links are supported.');
      return;
    }
    if (isLikelyWebpageLink(urlObj)) {
      say('Social/streaming webpage links (YouTube, Instagram, TikTok, Spotify) cannot be extracted directly in the browser. Download the audio/video file first and upload it above.');
      return;
    }

    state.audioLoading = true;
    syncAudioUI();
    say('Fetching audio from link…', true);
    try {
      const res = await fetch(urlObj.href, { mode: 'cors' });
      if (!res.ok) throw new Error(`HTTP_${res.status}`);
      const ctype = (res.headers.get('content-type') || '').toLowerCase();
      if (ctype.includes('text/html') || ctype.includes('application/json')) {
        throw new Error('NOT_MEDIA');
      }
      const buf = await res.arrayBuffer();
      const decoded = await decodeAudioBuffer(buf);
      const rawName = decodeURIComponent(urlObj.pathname.split('/').pop() || '').trim();
      const name = rawName || urlObj.hostname;
      setAudioTrack(name, 'link', decoded);
      say('Audio extracted from link.', true);
    } catch (e) {
      console.error(e);
      if (e.message === 'NOT_MEDIA') {
        say('That link returned a webpage instead of a media file. Use a direct .mp3 or .mp4 link, or download the file and upload it above.');
      } else if (e.message && e.message.startsWith('HTTP_')) {
        say(`Could not load link (${e.message.replace('_', ' ')}).`);
      } else if (e instanceof TypeError) {
        say('Blocked by the remote site (CORS). Download the MP3/video file first and upload it above.');
      } else {
        say('Could not decode audio from that link. Try a direct MP3, WAV, M4A, or MP4 file.');
      }
    } finally {
      state.audioLoading = false;
      syncAudioUI();
    }
  }

  el.audioFileBtn.addEventListener('click', () => { el.audioFileInput.value = ''; el.audioFileInput.click(); });
  el.audioVideoBtn.addEventListener('click', () => { el.audioVideoInput.value = ''; el.audioVideoInput.click(); });
  el.audioFileInput.addEventListener('change', () => { if (el.audioFileInput.files[0]) loadAudioFromFile(el.audioFileInput.files[0], 'file'); });
  el.audioVideoInput.addEventListener('change', () => { if (el.audioVideoInput.files[0]) loadAudioFromFile(el.audioVideoInput.files[0], 'video'); });
  el.audioUrlBtn.addEventListener('click', () => loadAudioFromUrl(el.audioUrl.value));
  el.audioUrl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); loadAudioFromUrl(el.audioUrl.value); }
  });
  el.audioPreviewBtn.addEventListener('click', toggleAudition);
  el.audioOffset.addEventListener('input', () => {
    if (!state.audio) return;
    const maxOff = Math.max(0, state.audio.duration - 0.5);
    state.audio.offset = (el.audioOffset.value / 1000) * maxOff;
    if (state.playing) startRecapAudio();
    else if (auditioning) stopPreviewAudio();
    syncAudioUI();
  });
  el.audioVol.addEventListener('input', () => {
    if (!state.audio) return;
    state.audio.volume = el.audioVol.value / 100;
    if (previewGain && audioCtx) previewGain.gain.setValueAtTime(state.audio.volume, audioCtx.currentTime);
    syncAudioUI();
  });
  el.audioLoop.addEventListener('change', () => {
    if (!state.audio) return;
    state.audio.loop = el.audioLoop.checked;
    if (state.playing) startRecapAudio();
  });
  el.audioFade.addEventListener('change', () => {
    if (!state.audio) return;
    state.audio.fadeOut = el.audioFade.checked;
    if (state.playing) startRecapAudio();
  });
  el.audioRemove.addEventListener('click', () => {
    if (state.playing) pause();
    else stopPreviewAudio();
    state.audio = null;
    syncAudioUI();
    say('');
  });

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

  async function pickAudioEncoderConfig(prefRate, prefChannels) {
    if (!('AudioEncoder' in window)) return null;
    const rates = prefRate === 44100 || prefRate === 48000 ? [prefRate, prefRate === 48000 ? 44100 : 48000] : [48000, 44100];
    const channelsList = [...new Set([clamp(prefChannels || 2, 1, 2), 2, 1])];
    const candidates = [
      { muxerCodec: 'aac', codec: 'mp4a.40.2', bitrate: 192_000 },
      { muxerCodec: 'aac', codec: 'mp4a.40.2', bitrate: 128_000 },
      { muxerCodec: 'opus', codec: 'opus', bitrate: 128_000 },
    ];
    for (const cand of candidates) {
      const rateOptions = cand.muxerCodec === 'opus' ? [48000] : rates;
      for (const sampleRate of rateOptions) {
        for (const numberOfChannels of channelsList) {
          const encoderConfig = { codec: cand.codec, sampleRate, numberOfChannels, bitrate: cand.bitrate };
          try {
            const res = await AudioEncoder.isConfigSupported(encoderConfig);
            if (res.supported) {
              return { muxerCodec: cand.muxerCodec, sampleRate, numberOfChannels, encoderConfig };
            }
          } catch (e) { /* try next */ }
        }
      }
    }
    return null;
  }

  async function renderOfflineAudio(audio, totalDuration, sampleRate, numberOfChannels) {
    const totalSamples = Math.max(1, Math.round(totalDuration * sampleRate));
    const offline = new OfflineAudioContext(numberOfChannels, totalSamples, sampleRate);
    const src = offline.createBufferSource();
    const gain = offline.createGain();
    src.buffer = audio.buffer;

    const maxOffset = Math.max(0, audio.duration - 0.1);
    const offset = clamp(audio.offset, 0, maxOffset);
    if (audio.loop) {
      src.loop = true;
      src.loopStart = offset;
      src.loopEnd = audio.duration;
      src.start(0, offset);
    } else {
      src.start(0, offset, Math.min(totalDuration, Math.max(0.05, audio.duration - offset)));
    }

    const vol = audio.volume;
    gain.gain.setValueAtTime(vol, 0);
    if (audio.fadeOut && totalDuration > 0.5) {
      const fadeDur = Math.min(0.8, totalDuration * 0.2);
      gain.gain.setValueAtTime(vol, totalDuration - fadeDur);
      gain.gain.linearRampToValueAtTime(0, totalDuration);
    }

    src.connect(gain);
    gain.connect(offline.destination);
    return offline.startRendering();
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

    let audioCfg = null;
    if (state.audio) {
      audioCfg = await pickAudioEncoderConfig(state.audio.buffer.sampleRate, state.audio.buffer.numberOfChannels);
      if (!audioCfg) {
        say('This browser can\'t encode audio into MP4. Remove audio or try Chrome/Edge on a computer.');
        return;
      }
    }

    pause();
    state.exporting = true;
    say('');
    syncUI();
    syncAudioUI();
    setProgress(0);

    const T = duration();
    const total = Math.max(1, Math.round(T * CONFIG.fps));
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');

    try {
      const renderedAudio = audioCfg
        ? await renderOfflineAudio(state.audio, T, audioCfg.sampleRate, audioCfg.numberOfChannels)
        : null;

      const target = new Mp4Muxer.ArrayBufferTarget();
      const muxer = new Mp4Muxer.Muxer({
        target,
        video: { codec: 'avc', width: W, height: H },
        audio: audioCfg ? {
          codec: audioCfg.muxerCodec,
          numberOfChannels: audioCfg.numberOfChannels,
          sampleRate: audioCfg.sampleRate,
        } : undefined,
        fastStart: 'in-memory',
        firstTimestampBehavior: 'offset',
      });
      let encError = null;
      const encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (e) => { encError = e; },
      });
      encoder.configure(cfg);

      const videoShare = audioCfg ? 0.85 : 1;
      for (let f = 0; f < total; f++) {
        if (encError) throw encError;
        const t = Math.min(T, (f / (total - 1 || 1)) * T);
        renderAt(ctx, W, H, t, T, false);
        const frame = new VideoFrame(canvas, { timestamp: Math.round((f * 1e6) / CONFIG.fps), duration: Math.round(1e6 / CONFIG.fps) });
        encoder.encode(frame, { keyFrame: f % CONFIG.fps === 0 });
        frame.close();
        while (encoder.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4));
        if (f % 3 === 0) { setProgress((f / total) * videoShare); await new Promise((r) => setTimeout(r)); }
      }
      await encoder.flush();
      encoder.close();

      if (audioCfg && renderedAudio) {
        const audioEncoder = new AudioEncoder({
          output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
          error: (e) => { encError = e; },
        });
        audioEncoder.configure(audioCfg.encoderConfig);

        const chunkFrames = 1024;
        const totalFrames = renderedAudio.length;
        const chCount = renderedAudio.numberOfChannels;
        for (let offset = 0; offset < totalFrames; offset += chunkFrames) {
          if (encError) throw encError;
          const count = Math.min(chunkFrames, totalFrames - offset);
          const data = new Float32Array(count * chCount);
          for (let c = 0; c < chCount; c++) {
            data.set(renderedAudio.getChannelData(c).subarray(offset, offset + count), c * count);
          }
          const audioData = new AudioData({
            format: 'f32-planar',
            sampleRate: audioCfg.sampleRate,
            numberOfChannels: chCount,
            numberOfFrames: count,
            timestamp: Math.round((offset * 1e6) / audioCfg.sampleRate),
            data,
          });
          audioEncoder.encode(audioData);
          audioData.close();
          while (audioEncoder.encodeQueueSize > 16) await new Promise((r) => setTimeout(r, 4));
          if ((offset / chunkFrames) % 16 === 0) {
            setProgress(0.85 + (offset / totalFrames) * 0.15);
            await new Promise((r) => setTimeout(r));
          }
        }
        await audioEncoder.flush();
        audioEncoder.close();
      }

      if (encError) throw encError;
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
      syncAudioUI();
      refresh();
    }
  }
  el.download.addEventListener('click', exportVideo);

  /* ---------- Start ---------- */
  if (/Instagram|FBAN|FBAV/i.test(navigator.userAgent) && el.inapp.showModal) el.inapp.showModal();
  [el.insetRange, el.durRange, el.scrub, el.audioOffset, el.audioVol].forEach(paint);
  syncAudioUI();
  renderGrid();
  renderTextList();
  refresh();
})();
