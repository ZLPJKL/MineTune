function normalizeCustomBackgroundImage(value) {
  var src = String(value || '').trim();
  if (!src) return '';
  if (/^data:image\/(png|jpe?g|webp);base64,/i.test(src)) return src;
  if (/^https?:\/\//i.test(src)) return src;
  return '';
}
function normalizeCustomBackgroundMedia(value) {
  if (!value) return null;
  if (typeof value === 'string') {
    var img = normalizeCustomBackgroundImage(value);
    if (img) return { type: 'image', src: img };
    if (/^data:video\/(mp4|webm|quicktime);base64,/i.test(value) || /^https?:\/\//i.test(value)) return { type: 'video', src: String(value) };
    return null;
  }
  if (typeof value !== 'object') return null;
  if (value.type === 'album' || value.type === 'cover') return { type: 'album' };
  var type = value.type === 'video' ? 'video' : (value.type === 'image' ? 'image' : '');
  if (type === 'image') {
    var imageId = String(value.id || '').trim();
    var imageSrc = normalizeCustomBackgroundImage(value.src || value.url || '');
    if (!imageSrc && !imageId) return null;
    var image = {
      type: 'image',
      id: imageId,
      src: imageSrc,
      name: String(value.name || '').slice(0, 120),
      mime: String(value.mime || '').slice(0, 80),
      size: Math.max(0, Number(value.size) || 0)
    };
    if (value.runtimeOnly === true) image.runtimeOnly = true;
    return image;
  }
  if (type === 'video') {
    var src = String(value.src || '').trim();
    var id = String(value.id || '').trim();
    if (!id && !/^data:video\/(mp4|webm|quicktime);base64,/i.test(src) && !/^https?:\/\//i.test(src)) return null;
    var video = {
      type: 'video',
      id: id,
      src: src,
      name: String(value.name || '').slice(0, 120),
      mime: String(value.mime || '').slice(0, 80),
      size: Math.max(0, Number(value.size) || 0)
    };
    if (value.runtimeOnly === true) video.runtimeOnly = true;
    return video;
  }
  return null;
}
function customBackgroundUsesAlbumCover() {
  return typeof fx !== 'undefined' && !!(fx && fx.backgroundAlbumCover === true);
}
function customBackgroundMediaLabel(media) {
  if (customBackgroundUsesAlbumCover()) return '\u5c01\u9762\u539f\u56fe';
  media = normalizeCustomBackgroundMedia(media);
  if (!media) return '\u672a\u8bbe\u7f6e';
  if (media.type === 'album') return '\u5c01\u9762\u539f\u56fe';
  return media.type === 'video' ? '\u89c6\u9891\u5df2\u8bbe\u7f6e' : '\u56fe\u7247\u5df2\u8bbe\u7f6e';
}
var CUSTOM_BG_DB_NAME = 'minetune-custom-background-v1';
var CUSTOM_BG_STORE = 'media';
var customBgObjectUrl = '';
var customBgImageObjectUrl = '';
var customBgImageObjectId = '';
var customBgImageLoadId = '';
var customBgImageFailedId = '';
var customBgImageFailedAt = 0;
var customBgImageRetryTimer = 0;
var customBgImageRetryCount = 0;
var customBgImageErrorNotifiedId = '';
var customBgImageLoadToken = 0;
var customBackgroundStoreToken = 0;
var customBgApplyToken = 0;
var customBackgroundProtectedBlobIds = Object.create(null);
var customBackgroundRuntimeFallback = null;
function openCustomBackgroundDb() {
  return new Promise(function (resolve, reject) {
    if (!window.indexedDB) { reject(new Error('indexedDB unavailable')); return; }
    var req = indexedDB.open(CUSTOM_BG_DB_NAME, 1);
    req.onupgradeneeded = function () {
      var db = req.result;
      if (!db.objectStoreNames.contains(CUSTOM_BG_STORE)) db.createObjectStore(CUSTOM_BG_STORE, { keyPath: 'id' });
    };
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error || new Error('indexedDB open failed')); };
  });
}
async function putCustomBackgroundBlob(id, blob, meta) {
  var db = await openCustomBackgroundDb();
  return new Promise(function (resolve, reject) {
    var tx = db.transaction(CUSTOM_BG_STORE, 'readwrite');
    tx.objectStore(CUSTOM_BG_STORE).put(Object.assign({ id: id, blob: blob, savedAt: Date.now() }, meta || {}));
    tx.oncomplete = function () { db.close(); resolve(); };
    tx.onerror = function () { db.close(); reject(tx.error || new Error('indexedDB put failed')); };
  });
}
async function getCustomBackgroundBlob(id) {
  var db = await openCustomBackgroundDb();
  return new Promise(function (resolve, reject) {
    var tx = db.transaction(CUSTOM_BG_STORE, 'readonly');
    var req = tx.objectStore(CUSTOM_BG_STORE).get(id);
    req.onsuccess = function () { resolve(req.result && req.result.blob ? req.result.blob : null); };
    req.onerror = function () { reject(req.error || new Error('indexedDB get failed')); };
    tx.oncomplete = function () { db.close(); };
  });
}
async function deleteCustomBackgroundBlob(id) {
  if (!id) return false;
  var db = await openCustomBackgroundDb();
  return new Promise(function (resolve) {
    var tx = db.transaction(CUSTOM_BG_STORE, 'readwrite');
    tx.objectStore(CUSTOM_BG_STORE).delete(id);
    tx.oncomplete = function () { db.close(); resolve(true); };
    tx.onerror = function () { db.close(); resolve(false); };
    tx.onabort = function () { db.close(); resolve(false); };
  });
}
function protectCustomBackgroundBlob(id) {
  id = String(id || '');
  if (!id) return;
  customBackgroundProtectedBlobIds[id] = (customBackgroundProtectedBlobIds[id] || 0) + 1;
}
function unprotectCustomBackgroundBlob(id) {
  id = String(id || '');
  if (!id) return;
  var count = (customBackgroundProtectedBlobIds[id] || 0) - 1;
  if (count > 0) customBackgroundProtectedBlobIds[id] = count;
  else delete customBackgroundProtectedBlobIds[id];
}
function cancelPendingCustomBackgroundUpload() {
  customBackgroundStoreToken += 1;
}
async function garbageCollectCustomBackgroundBlobs() {
  var keepId = '';
  if (!(fx && fx.backgroundAlbumCover === true)) {
    var media = normalizeCustomBackgroundMedia(fx && (fx.backgroundMedia || fx.backgroundImage));
    if (media && media.id && (media.type === 'image' || media.type === 'video')) keepId = String(media.id);
  }
  try {
    var db = await openCustomBackgroundDb();
    return await new Promise(function (resolve) {
      var tx = db.transaction(CUSTOM_BG_STORE, 'readwrite');
      var store = tx.objectStore(CUSTOM_BG_STORE);
      var keysRequest = store.getAllKeys();
      var removed = 0;
      keysRequest.onsuccess = function () {
        var keys = keysRequest.result || [];
        for (var i = 0; i < keys.length; i++) {
          var key = String(keys[i]);
          if (key === keepId || customBackgroundProtectedBlobIds[key]) continue;
          store.delete(keys[i]);
          removed += 1;
        }
      };
      tx.oncomplete = function () { db.close(); resolve(removed); };
      tx.onerror = function () { db.close(); resolve(0); };
      tx.onabort = function () { db.close(); resolve(0); };
    });
  } catch (err) {
    console.warn('background media cleanup failed:', err);
    return 0;
  }
}
function customBackgroundDataUrlToBlob(dataUrl) {
  var text = String(dataUrl || '');
  var comma = text.indexOf(',');
  if (comma < 1) throw new Error('invalid background data URL');
  var header = text.slice(0, comma);
  var match = /^data:([^;,]+)?(;base64)?$/i.exec(header);
  if (!match || !match[2]) throw new Error('unsupported background data URL');
  var binary = atob(text.slice(comma + 1));
  var bytes = new Uint8Array(binary.length);
  for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: match[1] || 'application/octet-stream' });
}
function persistentCustomBackgroundMedia(media) {
  media = normalizeCustomBackgroundMedia(media);
  if (!media) return null;
  if (media.type === 'image' && media.id) {
    return {
      type: 'image',
      id: media.id,
      name: media.name || '',
      mime: media.mime || '',
      size: media.size || 0
    };
  }
  if (media.type === 'video' && media.id) {
    return {
      type: 'video',
      id: media.id,
      name: media.name || '',
      mime: media.mime || '',
      size: media.size || 0
    };
  }
  if (media.runtimeOnly) return null;
  return media;
}
function beginCustomBackgroundRuntimeFallback() {
  if (customBackgroundRuntimeFallback) return;
  if (!fx) return;
  if (fx.backgroundAlbumCover === true) {
    customBackgroundRuntimeFallback = { albumCover: true };
    return;
  }
  var media = normalizeCustomBackgroundMedia(fx.backgroundMedia || fx.backgroundImage);
  if (!media || (media.type !== 'image' && media.type !== 'video')) return;
  // A runtime-only upload must never overwrite the last durable reference.
  // Keep its id/URL, but do not persist a legacy base64 media again.
  if (!media.id && !(media.src && /^https?:\/\//i.test(media.src))) return;
  var persisted = persistentCustomBackgroundMedia(media);
  if (persisted) customBackgroundRuntimeFallback = { media: persisted };
}
function clearCustomBackgroundRuntimeFallback() {
  customBackgroundRuntimeFallback = null;
}
var customBackgroundLegacyMigrationStarted = false;
async function migrateLegacyBackgroundMediaToIndexedDb() {
  if (customBackgroundLegacyMigrationStarted) return false;
  customBackgroundLegacyMigrationStarted = true;
  var media = normalizeCustomBackgroundMedia(fx && (fx.backgroundMedia || fx.backgroundImage));
  if (!media || media.id || (media.type !== 'image' && media.type !== 'video')) return false;
  if (!/^data:(?:image|video)\//i.test(media.src || '')) return false;
  var dataUrl = media.src;
  var blob;
  try {
    blob = customBackgroundDataUrlToBlob(dataUrl);
  } catch (err) {
    console.warn('legacy background media migration skipped:', err);
    return false;
  }
  if (!blob || !blob.size) return false;
  var id = 'bg-' + media.type + '-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  protectCustomBackgroundBlob(id);
  var keepStoredBlob = false;
  try {
    try {
      await putCustomBackgroundBlob(id, blob, {
        name: media.name || '',
        mime: blob.type || media.mime || '',
        size: blob.size
      });
    } catch (err) {
      console.warn('legacy background media migration failed:', err);
      return false;
    }
    var current = normalizeCustomBackgroundMedia(fx && (fx.backgroundMedia || fx.backgroundImage));
    if (!current || current.id || current.type !== media.type || current.src !== dataUrl) return false;
    fx.backgroundMedia = {
      type: media.type,
      id: id,
      name: media.name || '',
      mime: blob.type || media.mime || '',
      size: blob.size
    };
    fx.backgroundImage = '';
    keepStoredBlob = true;
    if (typeof updateCustomBackgroundControls === 'function') updateCustomBackgroundControls();
    if (typeof saveLyricLayout === 'function') saveLyricLayout({ user: false, force: true, reason: 'backgroundMediaMigrate' });
    return true;
  } finally {
    unprotectCustomBackgroundBlob(id);
    if (!keepStoredBlob) {
      try { await deleteCustomBackgroundBlob(id); } catch (_) { }
    }
  }
}
var colorLabState = { picker: null, id: '', h: 0, s: 1, v: 1, dragging: false };
var COLOR_LAB_PRESETS = [
  { name: '极黑', color: '#000000' },
  { name: '极白', color: '#ffffff' },
  { name: '克莱因蓝', color: '#002fa7' },
  { name: '法拉利红', color: '#f00000' },
  { name: '香槟金', color: '#c8a96a' },
  { name: '孔雀绿', color: '#006b5b' },
  { name: '午夜紫', color: '#2b164f' },
  { name: '银雾', color: '#d9dde2' }
];
function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  var max = Math.max(r, g, b), min = Math.min(r, g, b);
  var d = max - min, h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return { h: h, s: max === 0 ? 0 : d / max, v: max };
}
function hsvToHex(h, s, v) {
  h = ((h % 1) + 1) % 1; s = clampRange(s, 0, 1); v = clampRange(v, 0, 1);
  var i = Math.floor(h * 6), f = h * 6 - i;
  var p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  var r, g, b;
  switch (i % 6) {
    case 0: r = v; g = t; b = p; break;
    case 1: r = q; g = v; b = p; break;
    case 2: r = p; g = v; b = t; break;
    case 3: r = p; g = q; b = v; break;
    case 4: r = t; g = p; b = v; break;
    default: r = v; g = p; b = q; break;
  }
  return rgbToHexColor(r * 255, g * 255, b * 255);
}
function applyColorLabValue(hex, silent) {
  hex = normalizeHexColor(hex || '#000000', '#000000');
  var id = colorLabState.id;
  if (colorLabState.picker) colorLabState.picker.value = hex;
  if (id === 'ui-accent-picker') setUiAccentColor(hex, true);
  else if (id === 'visual-tint-picker') setVisualTintCustom(hex, true);
  else if (id === 'home-accent-picker') setHomeAccentColor(hex, true);
  else if (id === 'home-icon-picker') setHomeIconColor(hex, true);
  else if (id === 'visual-icon-picker') setVisualIconColor(hex, true);
  else if (/^sonic-ground-/.test(id) && typeof setSonicGroundColorFromPicker === 'function') setSonicGroundColorFromPicker(id, hex, true);
  else if (id === 'sonic-workshop-cover-picker' && typeof setSonicWorkshopThemeFromPicker === 'function') setSonicWorkshopThemeFromPicker(hex, true);
  else if (/^sonic-workshop-/.test(id) && typeof setSonicWorkshopRegionColorFromPicker === 'function') setSonicWorkshopRegionColorFromPicker(id, hex, true);
  else if (id === 'bg-color-picker') setCustomBackgroundColor(hex, true, true);
  else if (id === 'shelf-accent-picker') setShelfAccentColor(hex, true);
  else if (id === 'lyric-color-picker') setLyricColorCustom(hex, true);
  else if (id === 'lyric-highlight-picker') setLyricHighlightCustom(hex, true);
  else if (id === 'lyric-glow-picker') setLyricGlowCustom(hex, true);
  if (!silent) showToast('颜色: ' + hex.toUpperCase());
}
function commitColorLabValue(silent) {
  if (!colorLabState || !colorLabState.id) return;
  var hexInput = document.getElementById('color-lab-hex');
  var hex = normalizeHexColor(hexInput && hexInput.value || hsvToHex(colorLabState.h, colorLabState.s, colorLabState.v), '#000000');
  applyColorLabValue(hex, silent !== false);
}
function syncColorLabUi(hex) {
  hex = normalizeHexColor(hex || '#000000', '#000000');
  var rgb = hexToRgb(hex);
  var hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
  colorLabState.h = hsv.h; colorLabState.s = hsv.s; colorLabState.v = hsv.v;
  var pop = document.getElementById('color-lab-pop');
  var sv = document.getElementById('color-lab-sv');
  var cursor = document.getElementById('color-lab-cursor');
  var hue = document.getElementById('color-lab-hue');
  var hexInput = document.getElementById('color-lab-hex');
  var preview = document.getElementById('color-lab-preview');
  var hueHex = hsvToHex(colorLabState.h, 1, 1);
  if (pop) {
    pop.style.setProperty('--lab-color', hex);
    pop.style.setProperty('--lab-hue', hueHex);
  }
  if (sv) sv.style.setProperty('--lab-hue', hueHex);
  if (cursor) { cursor.style.left = (colorLabState.s * 100).toFixed(2) + '%'; cursor.style.top = ((1 - colorLabState.v) * 100).toFixed(2) + '%'; }
  if (hue) hue.value = Math.round(colorLabState.h * 360);
  if (hexInput) hexInput.value = hex.toUpperCase();
  if (preview) preview.style.setProperty('--lab-color', hex);
}
function closeColorLab() {
  commitColorLabValue(true);
  var pop = document.getElementById('color-lab-pop');
  if (pop) pop.classList.remove('show');
  colorLabState.picker = null;
  colorLabState.id = '';
}
function placeFxFloatingPanel(pop, anchor, opts) {
  if (!pop || !anchor || !anchor.getBoundingClientRect) return;
  opts = opts || {};
  var gap = opts.gap == null ? 12 : opts.gap;
  var pad = opts.pad == null ? 14 : opts.pad;
  var rect = anchor.getBoundingClientRect();
  var vw = Math.max(320, window.innerWidth || document.documentElement.clientWidth || 320);
  var vh = Math.max(320, window.innerHeight || document.documentElement.clientHeight || 320);
  var pw = Math.min(pop.offsetWidth || pop.getBoundingClientRect().width || 330, vw - pad * 2);
  var ph = Math.min(pop.offsetHeight || pop.getBoundingClientRect().height || 260, vh - pad * 2);
  var left;
  var top;
  if (vw < 760) {
    left = Math.max(pad, Math.min(vw - pw - pad, rect.left + rect.width / 2 - pw / 2));
    top = rect.bottom + gap;
    if (top + ph > vh - pad) top = Math.max(pad, rect.top - ph - gap);
  } else {
    var roomRight = vw - rect.right - pad;
    var roomLeft = rect.left - pad;
    if (roomRight >= pw + gap || roomRight >= roomLeft) left = rect.right + gap;
    else left = rect.left - pw - gap;
    left = Math.max(pad, Math.min(vw - pw - pad, left));
    top = rect.top + rect.height / 2 - ph / 2;
    top = Math.max(pad, Math.min(vh - ph - pad, top));
  }
  pop.style.left = Math.round(left) + 'px';
  pop.style.top = Math.round(top) + 'px';
  pop.style.transform = 'none';
}
function openColorLabForPicker(picker) {
  var pop = document.getElementById('color-lab-pop');
  if (!picker || !pop) return;
  if (pop.classList.contains('show') && colorLabState.picker === picker) {
    closeColorLab();
    return;
  }
  colorLabState.picker = picker;
  colorLabState.id = picker.id || '';
  var label = picker.closest('.lyric-color-row');
  var title = document.getElementById('color-lab-title');
  if (title) title.textContent = label ? (label.textContent || 'Color').replace(/#[0-9a-f]{6}/ig, '').trim().slice(0, 24) : 'Color';
  syncColorLabUi(picker.value || '#000000');
  var presets = document.getElementById('color-lab-presets');
  if (presets) {
    presets.innerHTML = COLOR_LAB_PRESETS.map(function (p) {
      return '<button type="button" title="' + escHtml(p.name) + '" style="--c:' + p.color + '" data-color="' + p.color + '"></button>';
    }).join('');
  }
  pop.classList.add('show');
  placeFxFloatingPanel(pop, label || picker, { gap: 12, pad: 14 });
}
function updateColorLabFromSv(e) {
  var sv = document.getElementById('color-lab-sv');
  if (!sv) return;
  var rect = sv.getBoundingClientRect();
  colorLabState.s = clampRange((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
  colorLabState.v = 1 - clampRange((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
  var hex = hsvToHex(colorLabState.h, colorLabState.s, colorLabState.v);
  syncColorLabUi(hex);
  applyColorLabValue(hex, true);
}
function bindColorLabPicker(picker) {
  if (!picker || picker._colorLabBound) return;
  picker._colorLabBound = true;
  picker.setAttribute('aria-haspopup', 'dialog');
  picker.setAttribute('data-color-lab-picker', '1');
  function openFromPickerEvent(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    picker._colorLabOpenedAt = Date.now();
    openColorLabForPicker(picker);
  }
  picker.addEventListener('pointerdown', openFromPickerEvent);
  picker.addEventListener('mousedown', function (e) { e.preventDefault(); e.stopPropagation(); });
  picker.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    if (Date.now() - (picker._colorLabOpenedAt || 0) < 260) return;
    openColorLabForPicker(picker);
  });
  picker.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') openFromPickerEvent(e);
  });
}
function liftFxFloatingPopups() {
  ['cover-color-pop', 'color-lab-pop', 'cover-color-loupe'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el && el.parentElement !== document.body) document.body.appendChild(el);
  });
}
function bindColorLabRows() {
  document.querySelectorAll('.lyric-color-row').forEach(function (row) {
    if (!row || row._colorLabRowBound || row.classList.contains('linked')) return;
    var picker = row.querySelector('.lyric-color-picker');
    if (!picker) return;
    row._colorLabRowBound = true;
    row.addEventListener('pointerdown', function (e) {
      if (!e || !e.target) return;
      if (e.target.closest('button,.fx-mini-btn,input[type="range"],select,textarea')) return;
      e.preventDefault();
      e.stopPropagation();
      picker._colorLabOpenedAt = Date.now();
      openColorLabForPicker(picker);
    });
  });
}
function repositionFxFloatingPanels() {
  var colorPop = document.getElementById('color-lab-pop');
  if (colorPop && colorPop.classList.contains('show') && colorLabState.picker) {
    placeFxFloatingPanel(colorPop, colorLabState.picker.closest('.lyric-color-row') || colorLabState.picker, { gap: 12, pad: 14 });
  }
  var coverPop = document.getElementById('cover-color-pop');
  if (coverPop && coverPop.classList.contains('show')) {
    placeFxFloatingPanel(coverPop, document.getElementById('visual-tint-auto-btn') || document.getElementById('visual-tint-picker') || coverPop, { gap: 12, pad: 14 });
  }
}
window.addEventListener('resize', function () {
  if (window.requestAnimationFrame) requestAnimationFrame(repositionFxFloatingPanels);
  else repositionFxFloatingPanels();
});
