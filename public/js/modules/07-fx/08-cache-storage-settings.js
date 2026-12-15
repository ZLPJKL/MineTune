function minetuneCacheStorageNode(id) {
  return document.getElementById(id);
}

function formatMineTuneCacheBytes(value) {
  var bytes = Math.max(0, Number(value) || 0);
  if (bytes < 1024) return bytes + ' B';
  var units = ['KB', 'MB', 'GB', 'TB'];
  var index = -1;
  do {
    bytes /= 1024;
    index += 1;
  } while (bytes >= 1024 && index < units.length - 1);
  return (bytes >= 100 || index === 0 ? bytes.toFixed(0) : bytes.toFixed(1)) + ' ' + units[index];
}

function setMineTuneCacheStorageText(id, value) {
  var node = minetuneCacheStorageNode(id);
  if (node) node.textContent = value == null || value === '' ? '—' : String(value);
}

function applyMineTuneCacheSettings(snapshot) {
  if (!snapshot || !snapshot.ok) {
    setMineTuneCacheStorageText('cache-storage-total', '读取失败');
    setMineTuneCacheStorageText('cache-storage-note', snapshot && snapshot.error ? ('缓存设置不可用：' + snapshot.error) : '缓存设置不可用');
    return;
  }
  var settings = snapshot.settings || {};
  var usage = snapshot.usage || {};
  setMineTuneCacheStorageText('cache-storage-root', settings.rootPath);
  setMineTuneCacheStorageText('cache-storage-total', '已占用 ' + formatMineTuneCacheBytes(usage.totalManagedBytes));
  setMineTuneCacheStorageText('cache-storage-lyrics-path', settings.lyricsPath);
  setMineTuneCacheStorageText('cache-storage-lyrics-size', formatMineTuneCacheBytes(usage.lyricsBytes));
  setMineTuneCacheStorageText('cache-storage-chromium-path', settings.activeChromiumPath || settings.chromiumPath);
  setMineTuneCacheStorageText('cache-storage-chromium-size', formatMineTuneCacheBytes(usage.chromiumBytes));
  setMineTuneCacheStorageText('cache-storage-beatmaps-path', settings.activeBeatmapsPath || settings.beatmapsPath);
  setMineTuneCacheStorageText('cache-storage-beatmaps-size', formatMineTuneCacheBytes(usage.beatmapsBytes));
  setMineTuneCacheStorageText('cache-storage-wallpaper-path', settings.activeWallpaperEnginePath || settings.wallpaperEnginePath);
  setMineTuneCacheStorageText('cache-storage-wallpaper-size', formatMineTuneCacheBytes(usage.wallpaperEngineBytes));
  setMineTuneCacheStorageText('cache-storage-userdata-path', settings.userDataPath || '系统安全数据目录');
  setMineTuneCacheStorageText('cache-storage-userdata-size', formatMineTuneCacheBytes(usage.userDataBytes));
  var restartButton = minetuneCacheStorageNode('cache-storage-restart');
  if (restartButton) restartButton.hidden = !settings.restartRequired;
  setMineTuneCacheStorageText(
    'cache-storage-note',
    settings.restartRequired
      ? '歌词缓存已切换；节奏分析与 WE 静音场景将在重启后改用新目录。Chromium 登录资料固定在安全目录，不随缓存目录移动。'
      : '歌词缓存立即生效；节奏分析与 WE 静音场景已使用此目录。Chromium 登录资料固定在安全目录，不随缓存目录移动。'
  );
}

function refreshMineTuneCacheSettings() {
  if (!window.desktopWindow || typeof window.desktopWindow.getCacheSettings !== 'function') {
    applyMineTuneCacheSettings({ ok: false, error: '仅桌面版支持本地缓存路径设置' });
    return Promise.resolve();
  }
  setMineTuneCacheStorageText('cache-storage-total', '正在统计...');
  return window.desktopWindow.getCacheSettings().then(applyMineTuneCacheSettings).catch(function (error) {
    applyMineTuneCacheSettings({ ok: false, error: error && error.message || '读取失败' });
  });
}

function chooseMineTuneCacheRoot() {
  if (!window.desktopWindow || typeof window.desktopWindow.chooseCacheDirectory !== 'function') return;
  window.desktopWindow.chooseCacheDirectory().then(function (choice) {
    if (!choice || !choice.ok || choice.canceled || !choice.rootPath) return;
    return window.desktopWindow.setCacheSettings({ rootPath: choice.rootPath });
  }).then(function (snapshot) {
    if (snapshot) applyMineTuneCacheSettings(snapshot);
  }).catch(function (error) {
    applyMineTuneCacheSettings({ ok: false, error: error && error.message || '保存失败' });
  });
}

function restartMineTuneForCachePath() {
  if (!window.desktopWindow || typeof window.desktopWindow.restartApp !== 'function') return;
  window.desktopWindow.restartApp();
}

setTimeout(refreshMineTuneCacheSettings, 450);
