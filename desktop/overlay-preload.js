const { contextBridge, ipcRenderer } = require('electron');

function bind(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, payload) => callback(payload || {});
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('desktopOverlay', {
  onLyricsState: (callback) => bind('minetune-desktop-lyrics-state', callback),
  onWallpaperState: (callback) => bind('minetune-wallpaper-state', callback),
  setLyricsDrag: (dragging) => ipcRenderer.invoke('minetune-desktop-lyrics-set-dragging', !!dragging),
  setLyricsPointerCapture: (active) => ipcRenderer.invoke('minetune-desktop-lyrics-set-pointer-capture', !!active),
  setLyricsHotBounds: (bounds) => ipcRenderer.invoke('minetune-desktop-lyrics-set-hot-bounds', bounds || {}),
  setLyricsShape: (rects) => ipcRenderer.invoke('minetune-desktop-lyrics-set-shape', Array.isArray(rects) ? rects : []),
  setLyricsLockState: (locked) => ipcRenderer.invoke('minetune-desktop-lyrics-set-lock-state', !!locked),
  moveLyricsBy: (dx, dy) => ipcRenderer.invoke('minetune-desktop-lyrics-move-by', Number(dx) || 0, Number(dy) || 0),
  closeLyrics: () => ipcRenderer.invoke('minetune-desktop-lyrics-set-enabled', false, {}),
});
