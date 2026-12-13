'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const mediaSession = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '05-playback', '19-media-session.js'), 'utf8');
const loader = fs.readFileSync(path.join(root, 'public', 'js', 'index-loader.js'), 'utf8');
const playerControls = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '05-playback', '14-player-controls.js'), 'utf8');
const coverDepth = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '02-visual', '15-ripples-cover-depth.js'), 'utf8');
const progressSeek = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '06-lyrics', '04-progress-seek.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'desktop', 'preload.js'), 'utf8');
const mainSource = fs.readFileSync(path.join(root, 'desktop', 'main.js'), 'utf8');

function namedFunctionSource(text, name) {
  const declaration = new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`).exec(text);
  if (!declaration) return '';
  const bodyStart = text.indexOf('{', declaration.index + declaration[0].length);
  if (bodyStart < 0) return '';
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let index = bodyStart; index < text.length; index += 1) {
    const character = text[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === quote) quote = '';
      continue;
    }
    if (character === '"' || character === "'" || character === '`') {
      quote = character;
      continue;
    }
    if (character === '{') depth += 1;
    if (character === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(declaration.index, index + 1);
    }
  }
  return '';
}

test('the media session module is loaded with the playback stack', () => {
  const moduleIndex = loader.indexOf("'js/modules/05-playback/19-media-session.js'");
  const cuefieldIndex = loader.indexOf("'js/modules/05-playback/18-cuefield-automix-integration.js'");
  assert.ok(moduleIndex > 0, 'index-loader must load the media session module');
  assert.ok(cuefieldIndex > 0 && moduleIndex > cuefieldIndex, 'it loads after the playback modules it depends on');
});

test('metadata, playback state and position come from the existing sync points', () => {
  const trackInfo = namedFunctionSource(coverDepth, 'updateControlTrackInfo');
  assert.ok(trackInfo, 'expected updateControlTrackInfo()');
  assert.match(trackInfo, /syncMediaSessionMetadata\(song\)/, 'track changes must feed the media session');

  const playIcon = namedFunctionSource(playerControls, 'setPlayIcon');
  assert.ok(playIcon, 'expected setPlayIcon()');
  assert.match(playIcon, /syncMediaSessionPlaybackState\(!!p\)/, 'play/pause must follow the media session');

  const progress = namedFunctionSource(progressSeek, 'updatePlaybackProgressUi');
  assert.ok(progress, 'expected updatePlaybackProgressUi()');
  assert.match(progress, /syncMediaSessionPosition\(\)/, 'progress must publish the SMTC scrubber position');
});

test('the session publishes real metadata and registers the transport actions', () => {
  const metadata = namedFunctionSource(mediaSession, 'syncMediaSessionMetadata');
  assert.ok(metadata, 'expected syncMediaSessionMetadata()');
  assert.match(metadata, /new MediaMetadata\(/);
  assert.match(metadata, /artist: artist/);
  assert.match(metadata, /artwork: mediaSessionArtwork/);
  assert.match(metadata, /api\.metadata = null/, 'an empty track must clear the flyout instead of keeping stale data');

  const init = namedFunctionSource(mediaSession, 'initMediaSessionBridge');
  assert.ok(init, 'expected initMediaSessionBridge()');
  assert.match(init, /'play', 'pause', 'nexttrack', 'previoustrack', 'stop', 'seekto', 'seekbackward', 'seekforward'/);
  assert.match(init, /api\.setActionHandler/, 'the transport actions must be registered');

  const handler = namedFunctionSource(mediaSession, 'handleMediaSessionAction');
  assert.ok(handler, 'expected handleMediaSessionAction()');
  assert.match(handler, /case 'nexttrack':[\s\S]{0,80}nextTrack\(true\)/);
  assert.match(handler, /case 'previoustrack':[\s\S]{0,80}prevTrack\(true\)/);
  assert.match(handler, /case 'pause':[\s\S]{0,80}togglePlay\(\)/);
});

test('artwork accepts real covers and rejects script or file URLs', () => {
  const artworkSource = namedFunctionSource(mediaSession, 'mediaSessionArtwork');
  assert.ok(artworkSource, 'expected mediaSessionArtwork()');
  const artwork = vm.runInNewContext(`(${artworkSource})`, {
    coverUrlWithSize: (url) => url,
    URL,
    location: { href: 'http://127.0.0.1:3000/' },
    String,
  });
  // Arrays come from another vm realm, so compare shapes rather than prototypes.
  assert.equal(artwork('').length, 0, 'a missing cover must not create an artwork entry');
  assert.equal(artwork('https://p1.music.126.net/cover.jpg')[0].src, 'https://p1.music.126.net/cover.jpg');
  assert.equal(artwork('data:image/png;base64,AAAA')[0].type, 'image/png');
  assert.equal(artwork('minetune-local://music/a.png')[0].src, 'minetune-local://music/a.png',
    'local library covers use the app scheme');
  assert.equal(artwork('javascript:alert(1)').length, 0, 'script URLs must never reach the media flyout');
  assert.equal(artwork('file:///C:/Windows/win.ini').length, 0, 'raw file URLs are not valid artwork');
});

test('the renderer hands media keys over to Windows once its session works', () => {
  assert.match(mediaSession, /reportMediaSessionSupport\(true\)/);
  assert.match(preload, /reportMediaSessionSupport:\s*\(supported\) => ipcRenderer\.invoke\('minetune-media-session-support'/);

  const handlerStart = mainSource.indexOf("'minetune-media-session-support'");
  assert.ok(handlerStart > 0, 'expected the media session support IPC handler');
  const handler = mainSource.slice(handlerStart, handlerStart + 900);
  assert.match(handler, /if \(supported === true\) unregisterMediaKeyShortcuts\(\);/,
    'a working media session must drop the global media-key shortcuts');
  assert.match(handler, /else registerMediaKeyShortcuts\(\);/, 'without a media session the global fallback must stay available');
  assert.match(handler, /registeredMediaKeys: Array\.from\(registeredMediaKeys\)/, 'the handover must be observable');
});

test('Chromium keeps the Windows media session service enabled', () => {
  assert.match(mainSource, /CHROMIUM_MEDIA_SESSION_FEATURES = \['MediaSessionService', 'HardwareMediaKeyHandling'\]/);
  assert.match(mainSource, /app\.commandLine\.appendSwitch\('enable-features', merged\.join\(','\)\)/,
    'existing enable-features values must be merged, not replaced');
});

test('QA instances can isolate the Chromium sessionData from a running profile', () => {
  const readCache = namedFunctionSource(mainSource, 'readCacheSettings');
  assert.ok(readCache, 'expected readCacheSettings()');
  assert.match(readCache, /process\.env\.MINETUNE_STARTUP_QA_CACHE_ROOT/);
  assert.match(readCache, /return normalizeCacheSettings\(\{ rootPath: qaRoot \}\)/,
    'sharing Chromium sessionData with another instance silently disables the media session service');
});
