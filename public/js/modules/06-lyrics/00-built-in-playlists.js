function normalizeBuiltInPlaylistRows(rows) {
  return (Array.isArray(rows) ? rows : []).map(function (playlist) {
    return Object.assign({}, playlist, {
      provider: 'minetune',
      source: 'minetune',
      builtin: true,
      creator: playlist.creator || 'MineTune',
      shelfPane: 'mine',
      subscribed: false
    });
  }).filter(function (playlist) { return !!playlist.id; });
}

function applyBuiltInPlaylistSnapshot(result, opts) {
  opts = opts || {};
  if (!result || result.ok !== true) return false;
  builtInPlaylists = normalizeBuiltInPlaylistRows(result.playlists);
  if (typeof rebuildUserPlaylistsFromCatalog === 'function') {
    rebuildUserPlaylistsFromCatalog({
      animate: !!opts.animate,
      preserveScroll: opts.preserveScroll !== false,
      reason: opts.reason || 'built-in-playlists'
    });
  } else {
    userPlaylists = builtInPlaylists.concat(neteasePlaylists, qqPlaylists, kugouPlaylists, spotifyPlaylists);
    playlistCatalogRevision += 1;
  }
  return true;
}

function builtInPlaylistApiAvailable() {
  return !!(window.desktopWindow && typeof window.desktopWindow.listBuiltInPlaylists === 'function');
}

function builtInPlaylistErrorMessage(result, fallback) {
  var code = String(result && result.error || '');
  if (code === 'BUILT_IN_PLAYLIST_LIMIT_REACHED') return '内置歌单数量已达到上限';
  if (code === 'BUILT_IN_PLAYLIST_TRACK_LIMIT_REACHED') return '这个内置歌单已经装满了';
  if (code === 'BUILT_IN_PLAYLIST_INDEX_TOO_LARGE') return '内置歌单数据已达到存储上限';
  if (code === 'BUILT_IN_PLAYLIST_TRACK_INVALID') return '这首歌缺少可保存的音源标识';
  if (code === 'BUILT_IN_PLAYLIST_NOT_FOUND') return '内置歌单已不存在';
  return fallback || '内置歌单操作失败';
}

function refreshBuiltInPlaylists(force) {
  if (!builtInPlaylistApiAvailable()) return Promise.resolve(false);
  if (builtInPlaylistLoadPromise && !force) return builtInPlaylistLoadPromise;
  var request = window.desktopWindow.listBuiltInPlaylists().then(function (result) {
    if (!result || result.ok !== true) throw new Error(result && result.error || 'BUILT_IN_PLAYLIST_READ_FAILED');
    applyBuiltInPlaylistSnapshot(result, { preserveScroll: true, reason: 'built-in-playlists-refresh' });
    return true;
  }).catch(function (error) {
    console.warn('[BuiltInPlaylists]', error);
    return false;
  }).finally(function () {
    if (builtInPlaylistLoadPromise === request) builtInPlaylistLoadPromise = null;
  });
  builtInPlaylistLoadPromise = request;
  return request;
}

async function builtInPlaylistTracksPage(id, options) {
  if (!builtInPlaylistApiAvailable() || typeof window.desktopWindow.readBuiltInPlaylist !== 'function') {
    return { ok: false, playlist: null, tracks: [], total: 0, hasMore: false, error: 'BUILT_IN_PLAYLIST_UNAVAILABLE' };
  }
  return window.desktopWindow.readBuiltInPlaylist(String(id || ''), options || {});
}

async function createBuiltInPlaylist(name, initialTrack) {
  name = String(name || '').trim();
  if (!name) {
    if (typeof showToast === 'function') showToast('先输入内置歌单名称');
    return null;
  }
  if (!builtInPlaylistApiAvailable() || typeof window.desktopWindow.createBuiltInPlaylist !== 'function') {
    if (typeof showToast === 'function') showToast('当前环境无法保存内置歌单');
    return null;
  }
  var result = await window.desktopWindow.createBuiltInPlaylist(name);
  if (!result || result.ok !== true || !result.playlist) {
    if (typeof showToast === 'function') showToast(builtInPlaylistErrorMessage(result, '创建内置歌单失败'));
    return null;
  }
  applyBuiltInPlaylistSnapshot(result, { animate: true, reason: 'built-in-playlist-create' });
  if (initialTrack) {
    var added = await addTrackToBuiltInPlaylist(result.playlist.id, initialTrack, { silentSuccess: true });
    if (!added) return result.playlist;
  }
  if (typeof showToast === 'function') showToast('内置歌单已创建');
  return result.playlist;
}

var builtInPlaylistNamePromptState = null;
function settleBuiltInPlaylistNamePrompt(value) {
  var state = builtInPlaylistNamePromptState;
  if (!state) return;
  builtInPlaylistNamePromptState = null;
  if (typeof closeGsapModal === 'function') closeGsapModal(state.mask);
  else state.mask.classList.remove('show');
  if (state.returnFocus && typeof state.returnFocus.focus === 'function' && document.contains(state.returnFocus)) {
    var returnFocus = state.returnFocus;
    setTimeout(function () { try { returnFocus.focus({ preventScroll: true }); } catch (_) { } }, 0);
  }
  state.resolve(value == null ? null : String(value).trim());
}
function ensureBuiltInPlaylistNamePrompt() {
  var mask = document.getElementById('builtin-playlist-name-modal');
  if (mask) return mask;
  mask = document.createElement('div');
  mask.id = 'builtin-playlist-name-modal';
  mask.className = 'modal-mask';
  mask.innerHTML =
    '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="builtin-playlist-name-title">' +
    '<h2 id="builtin-playlist-name-title">新建内置歌单</h2>' +
    '<form id="builtin-playlist-name-form" style="display:flex;flex-direction:column;gap:14px">' +
    '<input id="builtin-playlist-name-input" type="text" autocomplete="off" maxlength="40" placeholder="输入歌单名称" style="width:100%;box-sizing:border-box">' +
    '<div class="btn-row"><button type="button" class="modal-btn" data-builtin-name-cancel>取消</button>' +
    '<button type="submit" class="modal-btn primary" data-builtin-name-confirm>确定</button></div>' +
    '</form></div>';
  document.body.appendChild(mask);
  var form = mask.querySelector('#builtin-playlist-name-form');
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    settleBuiltInPlaylistNamePrompt(mask.querySelector('#builtin-playlist-name-input').value);
  });
  mask.querySelector('[data-builtin-name-cancel]').addEventListener('click', function () {
    settleBuiltInPlaylistNamePrompt(null);
  });
  mask.addEventListener('click', function (e) {
    if (e.target === mask) settleBuiltInPlaylistNamePrompt(null);
  });
  document.addEventListener('keydown', function (e) {
    if (!builtInPlaylistNamePromptState || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    settleBuiltInPlaylistNamePrompt(null);
  }, true);
  return mask;
}
function promptBuiltInPlaylistName(title, initialValue, confirmLabel) {
  var mask = ensureBuiltInPlaylistNamePrompt();
  if (!mask) return Promise.resolve(null);
  if (builtInPlaylistNamePromptState) settleBuiltInPlaylistNamePrompt(null);
  return new Promise(function (resolve) {
    var input = mask.querySelector('#builtin-playlist-name-input');
    var titleEl = mask.querySelector('#builtin-playlist-name-title');
    var confirmBtn = mask.querySelector('[data-builtin-name-confirm]');
    builtInPlaylistNamePromptState = { mask: mask, resolve: resolve, returnFocus: document.activeElement };
    if (titleEl) titleEl.textContent = title || '输入歌单名称';
    if (confirmBtn) confirmBtn.textContent = confirmLabel || '确定';
    input.value = initialValue == null ? '' : String(initialValue);
    if (typeof openGsapModal === 'function') openGsapModal(mask);
    else mask.classList.add('show');
    setTimeout(function () {
      if (builtInPlaylistNamePromptState && builtInPlaylistNamePromptState.mask === mask) {
        try { input.focus({ preventScroll: true }); input.select(); } catch (_) { input.focus(); }
      }
    }, 20);
  });
}
var builtInPlaylistDecisionPromptState = null;
function settleBuiltInPlaylistDecisionPrompt(confirmed) {
  var state = builtInPlaylistDecisionPromptState;
  if (!state) return;
  builtInPlaylistDecisionPromptState = null;
  if (typeof closeGsapModal === 'function') closeGsapModal(state.mask);
  else state.mask.classList.remove('show');
  if (state.returnFocus && typeof state.returnFocus.focus === 'function' && document.contains(state.returnFocus)) {
    var returnFocus = state.returnFocus;
    setTimeout(function () { try { returnFocus.focus({ preventScroll: true }); } catch (_) { } }, 0);
  }
  state.resolve(confirmed === true);
}
function trapBuiltInPlaylistDecisionTab(e, mask) {
  var stops = Array.prototype.slice.call(mask.querySelectorAll('button:not([disabled])')).filter(function (element) {
    return element.getClientRects().length > 0;
  });
  if (!stops.length) return;
  var current = stops.indexOf(document.activeElement);
  var next;
  if (e.shiftKey) next = current <= 0 ? stops[stops.length - 1] : stops[current - 1];
  else next = current < 0 || current >= stops.length - 1 ? stops[0] : stops[current + 1];
  e.preventDefault();
  try { next.focus({ preventScroll: true }); } catch (_) { try { next.focus(); } catch (__) { } }
}
function ensureBuiltInPlaylistDecisionPrompt() {
  var mask = document.getElementById('builtin-playlist-decision-modal');
  if (mask) return mask;
  mask = document.createElement('div');
  mask.id = 'builtin-playlist-decision-modal';
  mask.className = 'modal-mask';
  mask.innerHTML =
    '<div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="builtin-playlist-decision-title" aria-describedby="builtin-playlist-decision-message">' +
    '<h2 id="builtin-playlist-decision-title">删除内置歌单</h2>' +
    '<p id="builtin-playlist-decision-message" style="margin:0;color:rgba(255,255,255,.72);font-size:13px;line-height:1.7;white-space:pre-line"></p>' +
    '<div class="btn-row"><button type="button" class="modal-btn" data-builtin-decision-cancel>取消</button>' +
    '<button type="button" class="modal-btn primary" data-builtin-decision-confirm>删除歌单</button></div>' +
    '</div>';
  document.body.appendChild(mask);
  mask.querySelector('[data-builtin-decision-cancel]').addEventListener('click', function () {
    settleBuiltInPlaylistDecisionPrompt(false);
  });
  mask.querySelector('[data-builtin-decision-confirm]').addEventListener('click', function () {
    settleBuiltInPlaylistDecisionPrompt(true);
  });
  mask.addEventListener('click', function (e) {
    if (e.target === mask) settleBuiltInPlaylistDecisionPrompt(false);
  });
  document.addEventListener('keydown', function (e) {
    if (!builtInPlaylistDecisionPromptState) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      settleBuiltInPlaylistDecisionPrompt(false);
      return;
    }
    if (e.key === 'Tab') trapBuiltInPlaylistDecisionTab(e, builtInPlaylistDecisionPromptState.mask);
  }, true);
  return mask;
}
function promptBuiltInPlaylistDecision(title, message, confirmLabel) {
  var mask = ensureBuiltInPlaylistDecisionPrompt();
  if (!mask) return Promise.resolve(false);
  if (builtInPlaylistDecisionPromptState) settleBuiltInPlaylistDecisionPrompt(false);
  return new Promise(function (resolve) {
    var titleEl = mask.querySelector('#builtin-playlist-decision-title');
    var messageEl = mask.querySelector('#builtin-playlist-decision-message');
    var confirmBtn = mask.querySelector('[data-builtin-decision-confirm]');
    builtInPlaylistDecisionPromptState = { mask: mask, resolve: resolve, returnFocus: document.activeElement };
    if (titleEl) titleEl.textContent = title || '请确认';
    if (messageEl) messageEl.textContent = message || '';
    if (confirmBtn) confirmBtn.textContent = confirmLabel || '确定';
    if (typeof openGsapModal === 'function') openGsapModal(mask);
    else mask.classList.add('show');
    setTimeout(function () {
      if (builtInPlaylistDecisionPromptState && builtInPlaylistDecisionPromptState.mask === mask) {
        var cancelBtn = mask.querySelector('[data-builtin-decision-cancel]');
        try { if (cancelBtn) cancelBtn.focus({ preventScroll: true }); } catch (_) { if (cancelBtn) cancelBtn.focus(); }
      }
    }, 20);
  });
}
function confirmBuiltInPlaylistDeletion(currentName) {
  return promptBuiltInPlaylistDecision(
    '删除内置歌单',
    '确定删除内置歌单“' + String(currentName || '未命名歌单') + '”吗？\n只删除歌单，不会删除平台或本地歌曲。',
    '删除歌单'
  );
}
async function promptCreateBuiltInPlaylist() {
  var name = await promptBuiltInPlaylistName('新建 MineTune 内置歌单', '我的歌单', '创建');
  if (name == null) return;
  if (!name) {
    if (typeof showToast === 'function') showToast('先输入歌单名称');
    return;
  }
  createBuiltInPlaylist(name).catch(function (error) {
    console.warn('[BuiltInPlaylistCreate]', error);
    if (typeof showToast === 'function') showToast('创建内置歌单失败');
  });
}

async function addTrackToBuiltInPlaylist(id, track, opts) {
  opts = opts || {};
  if (!builtInPlaylistApiAvailable() || typeof window.desktopWindow.addBuiltInPlaylistTrack !== 'function') return false;
  var result = await window.desktopWindow.addBuiltInPlaylistTrack(String(id || ''), track || {});
  if (!result || result.ok !== true) {
    if (typeof showToast === 'function') showToast(builtInPlaylistErrorMessage(result, '加入内置歌单失败'));
    return false;
  }
  applyBuiltInPlaylistSnapshot(result, { preserveScroll: true, reason: 'built-in-playlist-add-track' });
  if (typeof showToast === 'function' && !opts.silentSuccess) showToast(result.duplicate ? '歌曲已在这个内置歌单中' : '已加入内置歌单');
  return result.duplicate ? 'duplicate' : true;
}

async function removeTrackFromBuiltInPlaylist(id, index) {
  if (!builtInPlaylistApiAvailable() || typeof window.desktopWindow.removeBuiltInPlaylistTrack !== 'function') return false;
  var result = await window.desktopWindow.removeBuiltInPlaylistTrack(String(id || ''), Number(index));
  if (!result || result.ok !== true) {
    if (typeof showToast === 'function') showToast(builtInPlaylistErrorMessage(result, '移除歌曲失败'));
    return false;
  }
  if (playlistPanelDetailState && playlistPanelDetailState.key === 'minetune:' + String(id || '')) {
    var previousHasMore = !!playlistPanelDetailState.hasMore;
    var previousNextOffset = Math.max(Number(playlistPanelDetailState.nextOffset) || 0, playlistPanelDetailState.tracks.length);
    playlistPanelDetailState.tracks.splice(Number(index), 1);
    var updatedTrackCount = Number(result.playlist && result.playlist.trackCount);
    if (isFinite(updatedTrackCount)) playlistPanelDetailState.total = Math.max(playlistPanelDetailState.tracks.length, updatedTrackCount);
    else playlistPanelDetailState.total = Math.max(playlistPanelDetailState.tracks.length, (Number(playlistPanelDetailState.total) || previousNextOffset) - 1);
    // Removing an already loaded item shifts the next server offset back by
    // one. Keep paging open so tracks beyond the loaded window stay reachable.
    playlistPanelDetailState.nextOffset = Math.max(playlistPanelDetailState.tracks.length, previousNextOffset - 1);
    playlistPanelDetailState.hasMore = previousHasMore && playlistPanelDetailState.nextOffset < playlistPanelDetailState.total;
    if (playlistPanelDetailState.playlist && result.playlist) {
      playlistPanelDetailState.playlist = Object.assign({}, playlistPanelDetailState.playlist, {
        trackCount: playlistPanelDetailState.total
      });
    }
  }
  applyBuiltInPlaylistSnapshot(result, { preserveScroll: true, reason: 'built-in-playlist-remove-track' });
  if (typeof showToast === 'function') showToast('已从内置歌单移除');
  return true;
}

async function renameBuiltInPlaylist(id, currentName) {
  var name = await promptBuiltInPlaylistName('重命名内置歌单', String(currentName || ''), '保存');
  if (name == null || !String(name).trim()) return false;
  var result = await window.desktopWindow.renameBuiltInPlaylist(String(id || ''), String(name).trim());
  if (!result || result.ok !== true) {
    if (typeof showToast === 'function') showToast(builtInPlaylistErrorMessage(result, '重命名失败'));
    return false;
  }
  if (playlistPanelDetailState && playlistPanelDetailState.key === 'minetune:' + String(id || '') && playlistPanelDetailState.playlist) {
    playlistPanelDetailState.playlist.name = String(name).trim();
  }
  applyBuiltInPlaylistSnapshot(result, { preserveScroll: true, reason: 'built-in-playlist-rename' });
  if (typeof showToast === 'function') showToast('内置歌单已重命名');
  return true;
}

async function deleteBuiltInPlaylist(id, currentName) {
  if (!(await confirmBuiltInPlaylistDeletion(currentName))) return false;
  var result = await window.desktopWindow.deleteBuiltInPlaylist(String(id || ''));
  if (!result || result.ok !== true) {
    if (typeof showToast === 'function') showToast(builtInPlaylistErrorMessage(result, '删除内置歌单失败'));
    return false;
  }
  if (playlistPanelDetailState && playlistPanelDetailState.key === 'minetune:' + String(id || '')) {
    cancelPlaylistPanelDetailRequest();
    playlistPanelDetailState.key = '';
    playlistPanelDetailState.tracks = [];
    playlistPanelDetailState.playlist = null;
  }
  applyBuiltInPlaylistSnapshot(result, { preserveScroll: true, reason: 'built-in-playlist-delete' });
  if (typeof showToast === 'function') showToast('内置歌单已删除');
  return true;
}
