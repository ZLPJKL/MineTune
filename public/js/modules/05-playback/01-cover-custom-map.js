function isTypingTarget(target) {
  if (!target) return false;
  var tag = String(target.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return !!(target.isContentEditable || (target.closest && target.closest('[contenteditable="true"]')));
}
function isTextEntryTarget(target) {
  if (!target) return false;
  var tag = String(target.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (target.isContentEditable || (target.closest && target.closest('[contenteditable="true"]'))) return true;
  if (tag !== 'INPUT') return false;
  var type = String(target.getAttribute('type') || 'text').toLowerCase();
  return !/^(button|submit|reset|checkbox|radio|range|color|file|image|hidden)$/.test(type);
}
function isSpaceKeyboardControlTarget(target) {
  if (!target || typeof target.closest !== 'function') return false;
  if (target.isContentEditable || target.closest('[contenteditable="true"]')) return true;
  return !!target.closest('button, a[href], summary, input, select, textarea, [role="button"], [role="link"], [role="menuitem"], [role="option"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"]');
}
function isOpenShortcutModalTarget(target) {
  return !!(target && typeof target.closest === 'function' && target.closest('.modal-mask.show, .hotkey-modal.show'));
}
function hasOpenShortcutModal() {
  return !!(document.querySelector && document.querySelector('.modal-mask.show, .hotkey-modal.show'));
}
// Space belongs to text editing and to controls reached with keyboard Tab.
// A button merely clicked with the mouse keeps DOM focus, but that focus must
// not steal the global play/pause hotkey. Cache the focus-visible state when
// focus is acquired: Chromium can flip :focus-visible to true during the next
// keydown, so consulting the live pseudo-class inside a Space handler would
// incorrectly see a mouse-clicked button as keyboard-focused.
var spaceKeyboardFocusTargets = new WeakSet();
document.addEventListener('pointerdown', function () {
  var active = document.activeElement;
  if (active && spaceKeyboardFocusTargets) spaceKeyboardFocusTargets.delete(active);
}, true);
document.addEventListener('focusin', function (e) {
  var target = e.target;
  if (!target || typeof target.matches !== 'function' || !spaceKeyboardFocusTargets) return;
  try {
    if (!isTextEntryTarget(target) && isSpaceKeyboardControlTarget(target) && target.matches(':focus-visible')) spaceKeyboardFocusTargets.add(target);
    else spaceKeyboardFocusTargets.delete(target);
  } catch (_) {
    spaceKeyboardFocusTargets.delete(target);
  }
}, true);
function shouldYieldSpaceToFocusedControl(target) {
  if (!target) return false;
  if (isTextEntryTarget(target)) return true;
  if (!isSpaceKeyboardControlTarget(target)) return false;
  // A dialog may focus its primary button programmatically while the last
  // input was a mouse click. That button is still the dialog's Space target;
  // the background playback shortcut must not steal its native activation.
  if (isOpenShortcutModalTarget(target)) return true;
  return !!(spaceKeyboardFocusTargets && spaceKeyboardFocusTargets.has(target));
}
function readCustomCoverMap() {
  try {
    var raw = localStorage.getItem(CUSTOM_COVER_STORE_KEY);
    var parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (e) {
    return {};
  }
}
function saveCustomCoverMap() {
  try {
    localStorage.setItem(CUSTOM_COVER_STORE_KEY, JSON.stringify(customCoverMap || {}));
    return true;
  } catch (e) {
    console.warn('custom cover save failed:', e);
    return false;
  }
}
function isInlineCoverSrc(src) {
  return typeof src === 'string' && (
    /^data:image\//i.test(src) ||
    /^blob:/i.test(src) ||
    /^minetune-local:\/\/cover\//i.test(src)
  );
}
function isProxyableCoverUrl(url) {
  return /^https?:\/\//i.test(String(url || ''));
}
function coverProxySrc(url, cacheBust) {
  if (!url) return '';
  if (isInlineCoverSrc(url)) return url;
  if (!isProxyableCoverUrl(url)) return '';
  return '/api/cover?url=' + encodeURIComponent(url) + (cacheBust ? '&v=' + Date.now() : '');
}
function coverUrlWithSize(url, size) {
  if (!url || isInlineCoverSrc(url) || !/^https?:\/\//i.test(url)) return url || '';
  if (!size) return url;
  var param = 'param=' + size + 'y' + size;
  if (/[?&]param=\d+y\d+/i.test(url)) return url.replace(/([?&])param=\d+y\d+/i, '$1' + param);
  return url + (url.indexOf('?') >= 0 ? '&' : '?') + param;
}
function songCustomCoverKey(song) {
  if (!song) return '';
  if (song.customCoverKey) return String(song.customCoverKey);
  if (song.provider === 'qq' || song.source === 'qq' || song.type === 'qq') return 'qq:' + (song.mid || song.songmid || song.id || (song.name + '|' + song.artist));
  if (song.provider === 'kugou' || song.source === 'kugou' || song.type === 'kugou' || song.hash || song.audioHash) return 'kugou:' + (song.hash || song.fileHash || song.audioHash || song.id || (song.name + '|' + song.artist));
  if (song.localKey) return 'local:' + song.localKey;
  if (song.type === 'podcast' && song.programId) return 'podcast:' + song.programId;
  if (song.id != null && song.id !== '') return 'id:' + song.id;
  var title = String(song.name || song.title || '').trim();
  var artist = String(song.artist || '').trim();
  return (title || artist) ? ('meta:' + (title + '|' + artist).slice(0, 220)) : '';
}
function getCustomCoverForSong(song) {
  if (!song) return '';
  if (song.customCover) return song.customCover;
  var key = songCustomCoverKey(song);
  return key && customCoverMap[key] ? customCoverMap[key] : '';
}
function hydrateCustomCover(song) {
  if (!song) return song;
  var custom = getCustomCoverForSong(song);
  if (custom) song.customCover = custom;
  return song;
}
function songCoverSrc(song, size) {
  var custom = getCustomCoverForSong(song);
  if (custom) return custom;
  return song && song.cover ? coverUrlWithSize(song.cover, size) : '';
}
function cssImageUrl(url) {
  return String(url || '').replace(/\\/g, '\\\\').replace(/"/g, '%22');
}
function setHomeArt(id, url, size) {
  var el = document.getElementById(id);
  if (!el) return;
  var src = url ? coverUrlWithSize(url, size || 260) : '';
  el.style.backgroundImage = src ? 'url("' + cssImageUrl(src) + '")' : '';
  el.classList.toggle('has-cover', !!src);
  el.classList.toggle('home-skeleton', !src && homeDiscoverState.loading);
}
function compactHomeCount(n) {
  n = Number(n) || 0;
  if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + '亿';
  if (n >= 10000) return Math.round(n / 10000) + '万';
  return n ? String(n) : '';
}
