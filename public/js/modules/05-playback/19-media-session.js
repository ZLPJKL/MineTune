// ============================================================
// 系统媒体会话（Windows SMTC）
//
// Windows 的媒体浮层和硬件媒体键走 System Media Transport Controls。
// 页面只要发布了 navigator.mediaSession 元数据并注册动作，Chromium 就会把
// 它登记成一个系统媒体会话：浮层显示曲目、封面，媒体键也按“当前活动会话”
// 分发，而不是像 globalShortcut 那样把按键从所有其它播放器手里抢走。
//
// 三个同步点都挂在既有函数上，避免再引入定时器：
//   updateControlTrackInfo()   -> 元数据
//   setPlayIcon()              -> 播放/暂停状态
//   updatePlaybackProgressUi() -> 进度（1s 节流）
// ============================================================
var mediaSessionRuntime = {
  reported: false,
  lastTrackKey: '',
  lastPlaybackState: '',
  lastPositionAt: 0
};

function mediaSessionApi() {
  if (typeof navigator === 'undefined' || !navigator.mediaSession) return null;
  return typeof navigator.mediaSession.setActionHandler === 'function' ? navigator.mediaSession : null;
}

function mediaSessionSupported() {
  return !!mediaSessionApi();
}

function mediaSessionArtwork(cover) {
  var src = String(cover || '').trim();
  if (!src) return [];
  // Ask the provider for a square cover; the flyout renders it small anyway.
  if (typeof coverUrlWithSize === 'function') {
    try {
      var sized = coverUrlWithSize(src, 512);
      if (sized) src = String(sized);
    } catch (_) { }
  }
  if (/^data:/i.test(src)) {
    return [{ src: src, sizes: '512x512', type: 'image/png' }];
  }
  try {
    src = new URL(src, location.href).href;
  } catch (_) {
    return [];
  }
  // https covers plus the app-owned schemes used by local music.
  if (!/^https?:/i.test(src) && !/^minetune-local:|^minetune-wallpaper:/i.test(src)) return [];
  return [{ src: src, sizes: '512x512', type: 'image/jpeg' }];
}

function currentMediaSessionSong() {
  if (typeof currentCoverSong === 'function') {
    try {
      var song = currentCoverSong();
      if (song) return song;
    } catch (_) { }
  }
  if (typeof playQueue !== 'undefined' && Array.isArray(playQueue) && currentIdx >= 0) return playQueue[currentIdx] || null;
  return null;
}

function syncMediaSessionMetadata(song) {
  var api = mediaSessionApi();
  if (!api || typeof MediaMetadata !== 'function') return false;
  song = song && typeof song === 'object' ? song : null;
  var name = song ? String(song.name || '').trim() : '';
  var artist = song ? String(song.artist || '').trim() : '';
  var album = song ? String(song.album || '').trim() : '';
  var trackId = song ? String(song.id || song.providerSongId || song.songId || '').trim() : '';
  // Covers often arrive a moment after the track metadata (async decode / CDN
  // redirect), so the artwork URL has to be part of the change detection.
  var cover = song ? String(song.cover || '').trim().slice(0, 512) : '';
  var key = [name, artist, album, trackId, cover].join('|');
  if (key === mediaSessionRuntime.lastTrackKey) return true;
  mediaSessionRuntime.lastTrackKey = key;
  if (!name) {
    try { api.metadata = null; } catch (_) { }
    return false;
  }
  try {
    api.metadata = new MediaMetadata({
      title: name,
      artist: artist,
      album: album,
      artwork: mediaSessionArtwork(song && song.cover)
    });
    return true;
  } catch (error) {
    console.warn('[MediaSession] metadata failed:', error && error.message || error);
    return false;
  }
}

function syncMediaSessionPlaybackState(isPlaying) {
  var api = mediaSessionApi();
  if (!api) return false;
  var hasMedia = !!(audio && audio.src);
  var playingNow = typeof isPlaying === 'boolean'
    ? isPlaying
    : !!(hasMedia && !audio.paused && !audio.ended);
  var state = !hasMedia && !currentMediaSessionSong() ? 'none' : (playingNow ? 'playing' : 'paused');
  if (state === mediaSessionRuntime.lastPlaybackState) return true;
  mediaSessionRuntime.lastPlaybackState = state;
  try {
    api.playbackState = state;
    return true;
  } catch (error) {
    console.warn('[MediaSession] playbackState failed:', error && error.message || error);
    return false;
  }
}

function mediaSessionSeekTo(seconds) {
  var target = Number(seconds);
  if (!audio || !isFinite(target)) return false;
  var duration = typeof getPlaybackDurationSeconds === 'function' ? getPlaybackDurationSeconds() : 0;
  var next = Math.max(0, duration > 0 ? Math.min(target, duration) : target);
  try {
    audio.currentTime = next;
  } catch (_) {
    return false;
  }
  if (typeof updatePlaybackProgressUi === 'function') updatePlaybackProgressUi();
  return true;
}

function handleMediaSessionAction(action, details) {
  switch (action) {
    case 'play':
      if (!audio || audio.paused || audio.ended) return togglePlay();
      return undefined;
    case 'pause':
      if (audio && !audio.paused && !audio.ended) return togglePlay();
      return undefined;
    case 'nexttrack':
      return nextTrack(true);
    case 'previoustrack':
      return prevTrack(true);
    case 'stop':
      if (audio && !audio.paused) {
        try { audio.pause(); } catch (_) { }
        return undefined;
      }
      return undefined;
    case 'seekto':
      return mediaSessionSeekTo(details && details.seekTime);
    case 'seekbackward':
    case 'seekforward': {
      var offset = details && Number(details.seekOffset);
      if (!isFinite(offset) || offset <= 0) offset = 10;
      var current = audio && isFinite(audio.currentTime) ? audio.currentTime : 0;
      return mediaSessionSeekTo(action === 'seekbackward' ? current - offset : current + offset);
    }
    default:
      return undefined;
  }
}

function syncMediaSessionPosition() {
  var api = mediaSessionApi();
  if (!api || typeof api.setPositionState !== 'function') return false;
  var now = Date.now();
  if (now - mediaSessionRuntime.lastPositionAt < 1000) return true;
  if (!audio || !(audio.currentTime >= 0)) return false;
  var duration = typeof getPlaybackDurationSeconds === 'function' ? getPlaybackDurationSeconds() : 0;
  if (!(duration > 0) || !isFinite(duration)) return false;
  mediaSessionRuntime.lastPositionAt = now;
  var position = Math.max(0, Math.min(duration, Number(audio.currentTime) || 0));
  try {
    api.setPositionState({ duration: duration, position: position, playbackRate: 1 });
    return true;
  } catch (_) {
    return false;
  }
}

function reportMediaSessionSupport(supported) {
  if (mediaSessionRuntime.reported) return;
  mediaSessionRuntime.reported = true;
  try {
    var bridge = window.desktopWindow;
    if (bridge && typeof bridge.reportMediaSessionSupport === 'function') {
      Promise.resolve(bridge.reportMediaSessionSupport(supported === true)).catch(function () { });
    }
  } catch (_) { }
}

function initMediaSessionBridge() {
  var api = mediaSessionApi();
  if (!api) {
    reportMediaSessionSupport(false);
    return false;
  }
  ['play', 'pause', 'nexttrack', 'previoustrack', 'stop', 'seekto', 'seekbackward', 'seekforward']
    .forEach(function (action) {
      try {
        api.setActionHandler(action, function (details) { return handleMediaSessionAction(action, details); });
      } catch (_) { }
    });
  reportMediaSessionSupport(true);
  syncMediaSessionPlaybackState();
  if (typeof updateControlTrackInfo === 'function') syncMediaSessionMetadata(currentMediaSessionSong());
  return true;
}

initMediaSessionBridge();
