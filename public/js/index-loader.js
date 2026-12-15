'use strict';

(function loadMineTuneIndexModules() {
  const modulePaths = [
    'js/modules/00-state/00-core-stores.js',
    'js/modules/00-state/01-perf-render-state.js',
    'js/modules/00-state/02-preferences-ui-modes.js',
    'js/modules/00-state/03-beat-dj-state.js',
    'js/modules/00-state/04-fx-defaults.js',
    'js/modules/00-state/05-packaged-fx-archive.js',
    'js/modules/00-state/06-fx-runtime-layout.js',
    'js/modules/00-state/07-ui-playback-runtime.js',
    'js/modules/00-state/08-desktop-render-power.js',
    'js/modules/00-state/09-performance-probe.js',
    'js/modules/00-state/10-frame-scheduler.js',
    'js/modules/00-state/11-system-memory-controls.js',
    'js/modules/01-scene/00-renderer-quality.js',
    'js/modules/01-scene/01-orbit-free-camera.js',
    'js/modules/01-scene/02-beat-camera-runtime.js',
    'js/modules/01-scene/03-focus-cinema-camera.js',
    'js/modules/01-scene/04-bottom-controls-cursor.js',
    'js/modules/02-visual/00-pointer-cover-particles.js',
    'js/modules/02-visual/01-float-skull-backcover.js',
    'js/modules/02-visual/02-lyrics-state-layout.js',
    'js/modules/02-visual/03-lyrics-star-river.js',
    'js/modules/02-visual/04-visual-settings-persistence.js',
    'js/modules/02-visual/05-lyrics-fonts-texture.js',
    'js/modules/02-visual/06-custom-background-colorlab.js',
    'js/modules/02-visual/07-lyrics-palette-text-utils.js',
    'js/modules/02-visual/08-lyrics-display-modes.js',
    'js/modules/02-visual/09-lyrics-payloads.js',
    'js/modules/02-visual/10-lyrics-mask-textures.js',
    'js/modules/02-visual/11-lyrics-shaders.js',
    'js/modules/02-visual/12-lyrics-row-layers.js',
    'js/modules/02-visual/13-lyrics-mesh-build.js',
    'js/modules/02-visual/14-stage-lyrics-rendering.js',
    'js/modules/02-visual/15-ripples-cover-depth.js',
    'sonic-topography-preset.js',
    'sonic-workshop-preset.js',
    'js/modules/03-beat/00-tempo-worker-cache-prefetch.js',
    'js/modules/03-beat/01-audio-beat-analysis.js',
    'js/modules/03-beat/02-podcast-dj-analysis.js',
    'js/modules/03-beat/03-local-beat-cache-modal.js',
    'js/modules/03-beat/04-beat-map-runtime.js',
    'js/modules/03-beat/05-cover-loading-crop.js',
    'js/modules/04-shelf/00-layout-hover.js',
    'js/modules/04-shelf/01-manager-core.js',
    'js/modules/04-shelf/02-rebuild-panel-sync.js',
    'js/modules/04-shelf/03-content-list-manager.js',
    'js/modules/04-shelf/04-cover-api-helpers.js',
    'js/modules/04-shelf/05-card-interactions.js',
    'js/modules/04-shelf/06-keyboard-camera-events.js',
    'js/modules/05-playback/00-api-quality-output.js',
    'js/modules/05-playback/01-cover-custom-map.js',
    'js/modules/05-playback/02-listen-stats.js',
    'js/modules/05-playback/03-home-discover-weather.js',
    'js/modules/05-playback/03a-home-dashboard.js',
    'js/modules/05-playback/04-home-empty-wallpaper.js',
    'js/modules/05-playback/05-home-actions.js',
    'js/modules/05-playback/06-track-detail-lyrics-actions.js',
    'js/modules/05-playback/07-search.js',
    'js/modules/05-playback/08-audio-graph-controls.js',
    'js/modules/05-playback/09-queue-snapshot-autoplay.js',
    'js/modules/05-playback/10-queue-actions.js',
    'js/modules/05-playback/11-provider-fallback.js',
    'js/modules/05-playback/12-playback-switch-core.js',
    'js/modules/05-playback/13-playback-start-audio.js',
    'js/modules/05-playback/14-player-controls.js',
    'js/modules/05-playback/15-control-glass-animations.js',
    'js/modules/05-playback/16-cuefield-automix-core.js',
    'js/modules/05-playback/17-cuefield-timeline-executor.js',
    'js/modules/05-playback/17a-cuefield-bridge-engine.js',
    'js/modules/05-playback/17b-cuefield-source-loop.js',
    'js/modules/05-playback/18-cuefield-automix-integration.js',
    'js/modules/05-playback/19-media-session.js',
    'js/modules/06-lyrics/00-lyrics-fetch-parse.js',
    'js/modules/06-lyrics/00-built-in-playlists.js',
    'js/modules/06-lyrics/01-playlist-panel-shell.js',
    'js/modules/06-lyrics/02-playlist-detail.js',
    'js/modules/06-lyrics/03-podcast-playlist-loaders.js',
    'js/modules/06-lyrics/04-progress-seek.js',
    'js/modules/06-lyrics/05-upload-dragdrop.js',
    'js/modules/06-lyrics/06-lyric-timing-offset.js',
    'js/modules/07-fx/00-preset-archive-data.js',
    'js/modules/07-fx/01-lyric-color-controls.js',
    'js/modules/07-fx/02-accent-background-controls.js',
    'js/modules/07-fx/03-cover-picker-fonts.js',
    'js/modules/07-fx/04-preset-grid-uniforms.js',
    'js/modules/07-fx/05-fx-panel-performance.js',
    'js/modules/07-fx/06-hotkeys.js',
    'js/modules/07-fx/07-bindings-shelf-immersive.js',
    'js/modules/07-fx/08-cache-storage-settings.js',
    'js/modules/08-account/00-update-preview.js',
    'js/modules/08-account/01-login-modal-utils.js',
    'js/modules/08-account/02-login-status.js',
    'js/modules/08-account/03-login-modal-flows.js',
    'js/modules/08-account/04-user-modal-logout.js',
    'js/modules/08-account/05-startup-login-guide.js',
    'js/modules/09-idle-toast-libraries.js',
    'js/modules/10-shell/00-gesture-control.js',
    'js/modules/10-shell/01-viewport-resize-shortcuts.js',
    'js/modules/10-shell/02-peek-panels-upload.js',
    'js/modules/10-shell/03-splash.js',
    'js/modules/10-shell/04-desktop-overlay-fullscreen.js',
    'js/modules/10-shell/05-startup-bindings.js',
    'js/modules/10-shell/06-startup-disclaimer.js',
    'js/modules/11-main-loop.js',
  ];

  // Feature-specific modules stay out of the startup bundle and are loaded
  // asynchronously when their UI is opened (and warmed up at idle after load).
  const lazyModuleGroups = {
    fxWorkspace: [
      'js/modules/07-fx/09-console-workspace.js',
      'js/modules/07-fx/03-wallpaper-engine-library.js',
    ],
    sonicMonitor: [
      'js/modules/03-beat/06-sonic-audio-monitor.js',
    ],
  };
  const lazyGroupPromises = Object.create(null);
  const lazyScriptPromises = Object.create(null);
  const lazyLoadedGroups = Object.create(null);

  const loadLazyScript = function (modulePath) {
    if (lazyScriptPromises[modulePath]) return lazyScriptPromises[modulePath];
    lazyScriptPromises[modulePath] = new Promise(function (resolve, reject) {
      const script = document.createElement('script');
      script.src = modulePath;
      script.async = false;
      script.onload = function () { resolve(); };
      script.onerror = function () {
        delete lazyScriptPromises[modulePath];
        if (script.parentNode) script.parentNode.removeChild(script);
        reject(new Error('Failed to load lazy module: ' + modulePath));
      };
      (document.head || document.documentElement).appendChild(script);
    });
    return lazyScriptPromises[modulePath];
  };

  const loadLazyGroup = function (groupName) {
    if (!Object.prototype.hasOwnProperty.call(lazyModuleGroups, groupName)) {
      return Promise.reject(new Error('Unknown lazy module group: ' + groupName));
    }
    if (!lazyGroupPromises[groupName]) {
      lazyGroupPromises[groupName] = lazyModuleGroups[groupName].reduce(function (chain, modulePath) {
        return chain.then(function () { return loadLazyScript(modulePath); });
      }, Promise.resolve()).then(function () {
        lazyLoadedGroups[groupName] = true;
        if (groupName === 'fxWorkspace') {
          if (typeof organizeFxConsoleWorkspace === 'function') organizeFxConsoleWorkspace();
          if (typeof initFxConsoleSearchAndHistory === 'function') initFxConsoleSearchAndHistory();
        } else if (groupName === 'sonicMonitor') {
          if (typeof bindSonicAudioMonitorControls === 'function') bindSonicAudioMonitorControls();
        }
      }).catch(function (error) {
        delete lazyGroupPromises[groupName];
        throw error;
      });
    }
    return lazyGroupPromises[groupName];
  };

  window.MineTuneLazyModules = {
    groups: Object.keys(lazyModuleGroups),
    loadedGroups: lazyLoadedGroups,
    loadGroup: loadLazyGroup,
    load: function (groups) {
      const list = Array.isArray(groups) ? groups : [groups];
      return Promise.all(list.map(loadLazyGroup));
    },
  };

  let lazyWarmupScheduled = false;
  function scheduleLazyModuleWarmup() {
    if (lazyWarmupScheduled) return;
    lazyWarmupScheduled = true;
    const warm = function () {
      loadLazyGroup('fxWorkspace').catch(function () {});
      loadLazyGroup('sonicMonitor').catch(function () {});
    };
    const schedule = function () {
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(warm, { timeout: 3500 });
      } else {
        setTimeout(warm, 1800);
      }
    };
    if (document.readyState === 'complete') schedule();
    else window.addEventListener('load', function () { setTimeout(schedule, 600); }, { once: true });
  }

  // Direct file:// pages (offline tests and diagnostics) cannot reach the
  // local HTTP bundle route, so keep the original concatenation fallback.
  if (location.protocol !== 'http:' && location.protocol !== 'https:') {
    const readModule = function (modulePath) {
      const request = new XMLHttpRequest();
      request.open('GET', modulePath, false);
      request.send(null);
      if ((request.status < 200 || request.status >= 300) && request.status !== 0) {
        throw new Error('Failed to load MineTune module: ' + modulePath + ' (' + request.status + ')');
      }
      return request.responseText;
    };
    const fallbackScript = document.createElement('script');
    fallbackScript.text = modulePaths.map(readModule).join('') + '\n//# sourceURL=minetune-index-modules.js\n';
    if (document.currentScript && document.currentScript.parentNode) {
      document.currentScript.parentNode.insertBefore(fallbackScript, document.currentScript.nextSibling);
    } else {
      document.head.appendChild(fallbackScript);
    }
    scheduleLazyModuleWarmup();
    return;
  }

  // The local server concatenates modulePaths in this exact order into one
  // bundle. Loading it as a parser-blocking script keeps the original
  // pre-DOMContentLoaded execution and cross-module hoisting semantics.
  const bundleSrc = 'js/minetune-index-bundle.js';
  if (document.readyState === 'loading') {
    document.write('<script src="' + bundleSrc + '"><\/script>');
  } else {
    const script = document.createElement('script');
    script.src = bundleSrc;
    script.async = false;
    document.head.appendChild(script);
  }
  scheduleLazyModuleWarmup();
})();
