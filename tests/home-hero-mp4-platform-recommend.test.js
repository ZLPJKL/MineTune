'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appRoot = path.resolve(__dirname, '..');
const indexHtml = fs.readFileSync(path.join(appRoot, 'public', 'index.html'), 'utf8');
const dashboardScript = fs.readFileSync(
  path.join(appRoot, 'public', 'js', 'modules', '05-playback', '03a-home-dashboard.js'),
  'utf8',
);
const homeActionsScript = fs.readFileSync(
  path.join(appRoot, 'public', 'js', 'modules', '05-playback', '05-home-actions.js'),
  'utf8',
);
const indexCss = fs.readFileSync(path.join(appRoot, 'public', 'css', 'index.css'), 'utf8');

function namedFunctionSource(source, name) {
  const declaration = new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`).exec(source);
  if (!declaration) return '';
  const bodyStart = source.indexOf('{', declaration.index + declaration[0].length);
  if (bodyStart < 0) return '';
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let index = bodyStart; index < source.length; index += 1) {
    const character = source[index];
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
      if (depth === 0) return source.slice(declaration.index, index + 1);
    }
  }
  return '';
}

test('home hero picker only exposes MP4 files and validates the selected file', () => {
  assert.match(
    indexHtml,
    /id="home-dashboard-video-input"[^>]*type="file"[^>]*accept="\.mp4,video\/mp4"/,
  );
  const validatorSource = namedFunctionSource(dashboardScript, 'homeDashboardIsMp4File');
  assert.ok(validatorSource, 'expected homeDashboardIsMp4File()');
  const isMp4 = vm.runInNewContext(`(${validatorSource})`);
  assert.equal(isMp4({ name: 'hero.mp4', type: 'video/mp4' }), true);
  assert.equal(isMp4({ name: 'hero.MP4', type: '' }), true);
  assert.equal(isMp4({ name: 'hero.webm', type: 'video/webm' }), false);
  assert.equal(isMp4({ name: 'hero.mp4', type: 'video/quicktime' }), false);
});

test('home hero video has isolated persistence and never enters global wallpaper paths', () => {
  assert.match(dashboardScript, /HOME_DASHBOARD_VIDEO_DB_NAME\s*=\s*['"]minetune-home-dashboard-video-v1['"]/);
  assert.match(dashboardScript, /HOME_DASHBOARD_VIDEO_BLOB_ID\s*=\s*['"]home-hero-video['"]/);
  assert.match(dashboardScript, /HOME_DASHBOARD_VIDEO_META_KEY\s*=\s*['"]minetune-home-dashboard-video-meta-v1['"]/);
  const videoFunctions = [
    'homeDashboardOpenVideoDb',
    'homeDashboardPutVideoBlob',
    'homeDashboardGetVideoBlob',
    'homeDashboardAttachVideo',
    'handleHomeDashboardVideoFile',
  ].map((name) => namedFunctionSource(dashboardScript, name)).join('\n');
  for (const forbidden of ['openCustomBackgroundDb', 'CUSTOM_BG_', 'wallpaper-engine', '.pak', 'DWM']) {
    assert.equal(videoFunctions.includes(forbidden), false, `home MP4 path must not use ${forbidden}`);
  }
});

test('home hero video is low-impact and releases its object URL off home', () => {
  const attach = namedFunctionSource(dashboardScript, 'homeDashboardAttachVideo');
  const release = namedFunctionSource(dashboardScript, 'homeDashboardReleaseVideoSource');
  const shouldPlay = namedFunctionSource(dashboardScript, 'homeDashboardVideoShouldPlay');
  assert.match(attach, /video\.muted\s*=\s*true/);
  assert.match(attach, /video\.loop\s*=\s*true/);
  assert.match(attach, /video\.playsInline\s*=\s*true/);
  assert.match(attach, /video\.preload\s*=\s*['"]metadata['"]/);
  assert.match(release, /video\.pause\s*\(/);
  assert.match(release, /video\.removeAttribute\s*\(\s*['"]src['"]\s*\)/);
  assert.match(release, /video\.load\s*\(/);
  assert.match(release, /URL\.revokeObjectURL/);
  assert.match(shouldPlay, /!document\.hidden/);
  assert.match(shouldPlay, /emptyHomeActive/);
  assert.match(shouldPlay, /empty-home-active/);
  assert.match(dashboardScript, /document\.addEventListener\(\s*['"]visibilitychange['"]/);
  assert.match(dashboardScript, /new\s+MutationObserver/);
  assert.match(indexCss, /#empty-home\s+\.home-dashboard-video\s*\{[\s\S]*?object-fit:\s*cover;[\s\S]*?pointer-events:\s*none;/);
});

test('platform recommendation entry uses real feeds and does not synthesize radio searches', () => {
  assert.match(indexHtml, /id="home-platform-recommend-mask"/);
  for (const source of ['netease', 'qishui', 'qq']) {
    assert.match(indexHtml, new RegExp(`data-home-recommend-source="${source}"`));
  }
  // Spotify was removed as a provider (server answers PROVIDER_REMOVED), so the
  // recommendation tab must not come back without restoring the server routes.
  assert.doesNotMatch(indexHtml, /data-home-recommend-source="spotify"/);
  // Kugou was removed as a provider together with its server routes.
  assert.doesNotMatch(indexHtml, /data-home-recommend-source="kugou"/);
  const openRadio = namedFunctionSource(dashboardScript, 'openHomeDashboardRadio');
  assert.match(openRadio, /openHomePlatformRecommendations\s*\(/);
  assert.doesNotMatch(openRadio, /runHomeSearch|通勤|深夜|专注|私人电台/);
  const openCharts = namedFunctionSource(dashboardScript, 'openHomeDashboardCharts');
  // No hardcoded provider: the panel picks the first logged-in platform, so a
  // QQ-only or Qishui-only account does not open an empty Netease tab.
  assert.match(openCharts, /openHomePlatformRecommendations\s*\(\s*\)/);
  assert.doesNotMatch(openCharts, /runHomeSearch|今日热歌/);
  const neteaseLoader = namedFunctionSource(dashboardScript, 'loadHomePlatformNeteaseRecommendations');
  assert.match(neteaseLoader, /loadHomeDiscover\s*\(/);
  assert.match(neteaseLoader, /\/api\/podcast\/hot/);
  const feedConfig = namedFunctionSource(dashboardScript, 'homePlatformRecommendationFeedConfig');
  assert.match(feedConfig, /\/api\/qishui\/feed/);
  assert.match(feedConfig, /\/api\/qq\/recommendations/);
  assert.match(dashboardScript, /qq:\s*\{\s*loading:\s*false/);
  assert.doesNotMatch(feedConfig, /\/api\/kugou\//);
  assert.doesNotMatch(feedConfig, /\/api\/spotify\//);
  assert.match(feedConfig, /\/api\/qq\/recommendations/);
  assert.doesNotMatch(feedConfig, /search/);
  assert.match(namedFunctionSource(dashboardScript, 'loadHomePlatformFeedRecommendations'), /apiJson\s*\(\s*config\.endpoint/);
  assert.match(namedFunctionSource(dashboardScript, 'loadHomePlatformFeedRecommendations'), /feedState\.fallback/);
  assert.match(namedFunctionSource(dashboardScript, 'loadHomePlatformFeedRecommendations'), /feedState\.mode/);
  assert.match(namedFunctionSource(dashboardScript, 'renderHomePlatformRecommendations'), /liked-affinity/);
  assert.match(namedFunctionSource(dashboardScript, 'renderHomePlatformRecommendations'), /personal-top/);
  assert.match(dashboardScript, /当前版本没有可验证的平台推荐接口，未使用关键词搜索替代/);
  const discoverySongs = namedFunctionSource(dashboardScript, 'homeDashboardDiscoverySongs');
  assert.doesNotMatch(discoverySongs, /homeWeatherRadioState/);
  const randomEntry = indexHtml.match(/<button id="home-random-entry"[\s\S]*?<\/button>/)[0];
  assert.match(randomEntry, /playHomeRandomSong\s*\(/);
  assert.match(randomEntry, /SHUFFLE · 随机播放/);
  assert.doesNotMatch(randomEntry, /openHomeDashboardRadio\s*\(/);
  const randomPlay = namedFunctionSource(dashboardScript, 'playHomeRandomSong');
  assert.match(randomPlay, /homeRandomProvider\s*\(/);
  assert.match(randomPlay, /homeRandomVipLevel\s*\(/);
  assert.match(randomPlay, /homeRandomCandidates\s*\(/);
  assert.match(namedFunctionSource(dashboardScript, 'homeRandomEligible'), /songRequiresVip/);
  assert.match(namedFunctionSource(dashboardScript, 'homeRandomEligible'), /plLevel/);
  assert.match(namedFunctionSource(dashboardScript, 'homeRandomCandidates'), /homeDiscoverState\.songs/);
  assert.match(namedFunctionSource(dashboardScript, 'homeRandomCandidates'), /\/api\/qishui\/feed/);
  assert.match(namedFunctionSource(dashboardScript, 'homeRandomCandidates'), /\/api\/qq\/recommendations/);
  assert.match(namedFunctionSource(dashboardScript, 'playHomeRandomSongNow'), /playQueueAt\s*\(\s*currentIdx/);
});

test('view preferences opens the listening profile instead of searching an artist', () => {
  assert.match(indexHtml, /id="home-insight-mask"/);
  const openInsight = namedFunctionSource(homeActionsScript, 'openHomeInsight');
  assert.ok(openInsight, 'expected openHomeInsight()');
  assert.match(openInsight, /renderHomeInsight\s*\(/);
  assert.doesNotMatch(openInsight, /runHomeSearch/);
  assert.match(homeActionsScript, /homeInsightTopArtists/);
  assert.match(homeActionsScript, /homeInsightTopSongs/);
});
