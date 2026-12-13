#!/usr/bin/env node
'use strict';

// Live check for the system media session (Windows SMTC) integration.
//
// Requires a running MineTune with --remote-debugging-port, started with its
// own profile AND its own Chromium sessionData. Sharing that directory with a
// second running instance locks the profile and silently disables the media
// session service, which looks exactly like a broken integration:
//
//   $qa = "$env:TEMP\minetune-smtc-qa"
//   $env:MINETUNE_STARTUP_QA_USER_DATA = $qa
//   $env:MINETUNE_STARTUP_QA_VISIBLE = '1'
//   $env:MINETUNE_STARTUP_QA_CACHE_ROOT = "$qa\cache"
//   electron . --remote-debugging-port=9341
//
// Then: node scripts/check-media-session-live.js 9341
//
// Verifies against the real Windows media stack:
//   1. the page publishes a media session and hands the media keys over from
//      the global-shortcut fallback (registeredMediaKeys becomes empty),
//   2. the real sync hooks feed metadata and playback state,
//   3. Windows lists the session with our probe title (GlobalSystemMedia
//      TransportControlsSessionManager),
//   4. a real hardware media play/pause key pauses playback through SMTC,
//   5. the metadata survives the round trip.
//
// The audio source is a generated silent WAV so the check never needs network
// or the user's library.

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const port = Number(process.argv[2] || 0);
assert(Number.isInteger(port) && port > 0,
  'Usage: node scripts/check-media-session-live.js <remote-debugging-port>');

const PROBE_TITLE = 'MineTune SMTC Probe';
const PROBE_ARTIST = 'MineTune QA';
// 1x1 transparent PNG so the artwork path runs without network access.
const PROBE_COVER = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class CdpClient {
  constructor(socket) {
    this.socket = socket;
    this.sequence = 0;
    this.pending = new Map();
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (!message.id || !this.pending.has(message.id)) return;
      const pending = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message || 'CDP request failed'));
      else pending.resolve(message.result);
    });
  }

  static async connect(url) {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    return new CdpClient(socket);
  }

  call(method, params = {}) {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const response = await this.call('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (response.exceptionDetails) {
      throw new Error(response.exceptionDetails.exception && response.exceptionDetails.exception.description
        || response.exceptionDetails.text || 'Renderer evaluation failed');
    }
    return response.result && response.result.value;
  }

  close() {
    try { this.socket.close(); } catch (_) { }
  }
}

async function mainTarget(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    try {
      const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
      const target = targets.find((item) => item.type === 'page'
        && /127\.0\.0\.1/.test(String(item.url || ''))
        && !/\/wallpaper\.html(?:[?#]|$)/.test(String(item.url || '')));
      if (target && target.webSocketDebuggerUrl) return target;
    } catch (_) { }
    await sleep(150);
  }
  throw new Error('MineTune CDP target was not ready');
}

async function waitForReady(client, timeoutMs = 40000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() <= deadline) {
    last = await client.evaluate(`(() => ({
      splash: !!document.getElementById('splash'),
      shell: !!document.body && document.body.classList.contains('desktop-shell'),
      mediaSession: typeof mediaSessionSupported === 'function',
      desktopApi: !!(window.desktopWindow && typeof desktopWindow.reportMediaSessionSupport === 'function'),
    }))()`).catch((error) => ({ error: String(error && error.message || error) }));
    if (last && last.shell && last.mediaSession) return last;
    if (last && last.splash) {
      await client.evaluate('(() => { const splash = document.getElementById("splash"); if (splash) splash.click(); return true; })()').catch(() => { });
    }
    await sleep(400);
  }
  throw new Error('MineTune renderer was not ready: ' + JSON.stringify(last));
}

function silentWavDataUrl(seconds = 30, sampleRate = 8000) {
  const samples = seconds * sampleRate;
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples * 2, 40);
  // A very quiet 220 Hz tone keeps Chromium's audible-media heuristics happy.
  for (let index = 0; index < samples; index += 1) {
    const value = Math.sin((index / sampleRate) * 2 * Math.PI * 220) * 240;
    buffer.writeInt16LE(Math.round(value), 44 + index * 2);
  }
  return 'data:audio/wav;base64,' + buffer.toString('base64');
}

const SMTC_QUERY_SCRIPT = `
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]
function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}
# A bare WinRT type literal only resolves after the assembly-qualified name has
# been loaded once, so keep the explicit forms.
$managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media,ContentType=WindowsRuntime]
$mediaPropertiesType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties,Windows.Media,ContentType=WindowsRuntime]
$manager = Await ($managerType::RequestAsync()) $managerType
$result = @()
foreach ($session in $manager.GetSessions()) {
  $props = Await ($session.TryGetMediaPropertiesAsync()) $mediaPropertiesType
  $result += [pscustomobject]@{
    app = $session.SourceAppUserModelId
    title = [string]$props.Title
    artist = [string]$props.Artist
    status = [string]$session.GetPlaybackInfo().PlaybackStatus
  }
}
$result | ConvertTo-Json -Compress -Depth 4
if ($env:MINETUNE_SMTC_PRESS_PLAYPAUSE -eq "1") {
  Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class MineTuneMediaKeys {
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
}
"@
  [MineTuneMediaKeys]::keybd_event(0xB3, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 80
  [MineTuneMediaKeys]::keybd_event(0xB3, 0, 2, [UIntPtr]::Zero)
}
`;

function runSmtcQuery(pressPlayPause) {
  const scriptPath = path.join(os.tmpdir(), 'minetune-smtc-query-' + process.pid + '.ps1');
  fs.writeFileSync(scriptPath, SMTC_QUERY_SCRIPT, 'utf8');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
    encoding: 'utf8',
    timeout: 30000,
    env: { ...process.env, MINETUNE_SMTC_PRESS_PLAYPAUSE: pressPlayPause ? '1' : '0' },
    windowsHide: true,
  });
  if (result.error) throw new Error('SMTC query failed: ' + result.error.message);
  if (result.status !== 0) throw new Error('SMTC query exited ' + result.status + ': ' + String(result.stderr || '').slice(0, 400));
  const text = String(result.stdout || '').trim();
  if (!text) return [];
  const parsed = JSON.parse(text);
  return Array.isArray(parsed) ? parsed : [parsed];
}

async function main() {
  const target = await mainTarget();
  const client = await CdpClient.connect(target.webSocketDebuggerUrl);
  try {
    await waitForReady(client);
    const setup = await client.evaluate(`(async () => {
      const supported = typeof mediaSessionSupported === 'function' && mediaSessionSupported();
      const handover = await window.desktopWindow.reportMediaSessionSupport(supported);
      const wavUrl = ${JSON.stringify(silentWavDataUrl())};
      if (!audio) {
        audio = new Audio();
        audio.crossOrigin = 'anonymous';
        if (typeof bindPlaybackProgressEvents === 'function') bindPlaybackProgressEvents(audio);
        if (typeof applyVolumeToAudio === 'function') applyVolumeToAudio();
      }
      audio.volume = 0.02;
      audio.loop = true;
      audio.src = wavUrl;
      await audio.play();
      syncMediaSessionMetadata({ name: ${JSON.stringify(PROBE_TITLE)}, artist: ${JSON.stringify(PROBE_ARTIST)}, album: 'SMTC', cover: ${JSON.stringify(PROBE_COVER)} });
      syncMediaSessionPlaybackState(true);
      return {
        supported,
        handover,
        paused: audio.paused,
        metadataTitle: navigator.mediaSession && navigator.mediaSession.metadata ? navigator.mediaSession.metadata.title : '',
        artworkCount: navigator.mediaSession && navigator.mediaSession.metadata && navigator.mediaSession.metadata.artwork
          ? navigator.mediaSession.metadata.artwork.length : 0,
        playbackState: navigator.mediaSession ? navigator.mediaSession.playbackState : '',
      };
    })()`);
    assert.equal(setup.supported, true, 'the page does not expose a media session');
    assert.equal(setup.handover && setup.handover.ok, true, 'the renderer could not report media session support');
    assert.equal(setup.handover.globalFallback, false, 'the global media-key fallback must be dropped');
    assert.deepEqual(setup.handover.registeredMediaKeys, [], 'global media keys are still registered');
    assert.equal(setup.paused, false, 'probe audio did not start');
    assert.equal(setup.metadataTitle, PROBE_TITLE, 'media session metadata did not reach the page');
    assert.ok(setup.artworkCount >= 1, 'the media session metadata carries no artwork');
    assert.equal(setup.playbackState, 'playing', 'media session playbackState did not switch to playing');

    // The integration must work through the app's own sync points, not only
    // when called directly: updateControlTrackInfo() and setPlayIcon() are the
    // hooks wired into track changes and play/pause.
    const hooks = await client.evaluate(`(() => {
      const before = navigator.mediaSession.metadata ? navigator.mediaSession.metadata.title : '';
      updateControlTrackInfo({ name: 'Hook Title', artist: 'Hook Artist', album: 'Hook Album' });
      const title = navigator.mediaSession.metadata ? navigator.mediaSession.metadata.title : '';
      const artist = navigator.mediaSession.metadata ? navigator.mediaSession.metadata.artist : '';
      setPlayIcon(false);
      const pausedState = navigator.mediaSession.playbackState;
      setPlayIcon(true);
      const playingState = navigator.mediaSession.playbackState;
      return { before, title, artist, pausedState, playingState };
    })()`);
    assert.equal(hooks.title, 'Hook Title', 'updateControlTrackInfo did not feed the media session');
    assert.equal(hooks.artist, 'Hook Artist', 'media session artist did not follow the track');
    assert.equal(hooks.pausedState, 'paused', 'setPlayIcon(false) did not pause the media session');
    assert.equal(hooks.playingState, 'playing', 'setPlayIcon(true) did not resume the media session');

    // Restore the probe metadata for the Windows round trip.
    await client.evaluate(`(() => {
      syncMediaSessionMetadata({ name: ${JSON.stringify(PROBE_TITLE)}, artist: ${JSON.stringify(PROBE_ARTIST)}, album: 'SMTC', cover: '' });
      syncMediaSessionPlaybackState(true);
      return true;
    })()`);

    await sleep(1200);
    const before = runSmtcQuery(false);
    const ourSession = before.find((item) => item && item.title === PROBE_TITLE);
    assert.ok(ourSession, 'Windows did not list the probe session: ' + JSON.stringify(before));
    assert.equal(ourSession.artist, PROBE_ARTIST, 'Windows shows a different artist: ' + JSON.stringify(ourSession));

    runSmtcQuery(true);
    await sleep(1400);
    const afterKey = await client.evaluate(`(() => ({
      paused: audio.paused,
      playbackState: navigator.mediaSession ? navigator.mediaSession.playbackState : '',
      metadataTitle: navigator.mediaSession && navigator.mediaSession.metadata ? navigator.mediaSession.metadata.title : '',
    }))()`);
    assert.equal(afterKey.paused, true, 'the hardware media key did not pause playback through SMTC');
    assert.equal(afterKey.metadataTitle, PROBE_TITLE, 'metadata was lost after the media key round trip');
    assert.equal(afterKey.playbackState, 'paused', 'playbackState did not follow the SMTC pause');

    // A paused session must keep receiving media keys, otherwise play cannot
    // resume from the keyboard once the user pauses.
    runSmtcQuery(true);
    await sleep(1600);
    const resumed = await client.evaluate(`(() => ({
      paused: audio.paused,
      playbackState: navigator.mediaSession ? navigator.mediaSession.playbackState : '',
    }))()`);
    assert.equal(resumed.paused, false, 'the hardware media key did not resume playback through SMTC');
    assert.equal(resumed.playbackState, 'playing', 'playbackState did not follow the SMTC resume');

    console.log(JSON.stringify({
      ok: true,
      mediaSessionSupported: true,
      globalFallbackDropped: true,
      windowsSession: { app: ourSession.app, title: ourSession.title, artist: ourSession.artist, status: ourSession.status },
      hardwareMediaKeyPausedPlayback: true,
      hardwareMediaKeyResumedPlayback: true,
      metadataSurvivedKeyRoundTrip: true,
      manualHardwareChecksStillRequired: [
        'Check the volume/media flyout shows the real track cover while a song plays.',
      ],
    }, null, 2));
  } finally {
    try {
      await client.evaluate(`(() => {
        try { audio.pause(); audio.loop = false; audio.removeAttribute('src'); audio.load(); } catch (_) { }
        try { if (navigator.mediaSession) { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; } } catch (_) { }
        return true;
      })()`);
    } catch (_) { }
    client.close();
  }
}

main().catch((error) => {
  console.error(error && error.stack || error);
  process.exitCode = 1;
});
