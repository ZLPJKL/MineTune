'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dashboard = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '05-playback', '03a-home-dashboard.js'), 'utf8');
const discover = fs.readFileSync(path.join(root, 'public', 'js', 'modules', '05-playback', '03-home-discover-weather.js'), 'utf8');
const serverSource = fs.readFileSync(path.join(root, 'server.js'), 'utf8');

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

test('the random entry waits for an in-flight home sync instead of reporting no songs', () => {
  const candidates = namedFunctionSource(dashboard, 'homeRandomCandidates');
  assert.ok(candidates, 'expected homeRandomCandidates()');
  assert.match(candidates, /waitForHomeDiscoverIdle\(/, 'it must wait for the running discover request');
  assert.match(candidates, /!homeDiscoverState\.loading/, 'it must not call loadHomeDiscover while another sync runs');
});

test('a failed provider payload surfaces as an error instead of a VIP upsell', () => {
  const candidates = namedFunctionSource(dashboard, 'homeRandomCandidates');
  assert.match(candidates, /if \(!songs\.length && data && data\.error\) throw new Error/, 'qishui errors must throw');
  assert.match(candidates, /if \(!qqSongs\.length && qqData && qqData\.error\) throw new Error/, 'qq errors must throw');
});

test('the home discover request cannot hang the random entry forever', () => {
  assert.match(discover, /apiJson\('\/api\/discover\/home\?t=' \+ Date\.now\(\), \{ timeoutMs: 15000 \}\)/);
});

test('the platform panel opens on the first logged-in platform', () => {
  const charts = namedFunctionSource(dashboard, 'openHomeDashboardCharts');
  assert.ok(charts, 'expected openHomeDashboardCharts()');
  assert.doesNotMatch(charts, /'netease'/, 'hardcoding netease leaves QQ-only accounts staring at an empty tab');
  assert.match(charts, /openHomePlatformRecommendations\(\)/);
});

test('QQ fallback playlists are labelled as playlists, not as liked songs', () => {
  assert.match(dashboard, /source === 'qq' && feedState\.mode === 'playlist'/, 'the renderer needs a fallback label branch');
  assert.match(serverSource, /mode = 'playlist';/, 'the server must report when it fell back to a playlist');
  assert.match(serverSource, /mode,\n\s*source,/, 'the fallback mode must reach the client');
});

test('daily recommendations fill in missing privilege rows for VIP filtering', () => {
  const discoverHome = namedFunctionSource(serverSource, 'handleDiscoverHome');
  assert.ok(discoverHome, 'expected handleDiscoverHome()');
  assert.match(discoverHome, /if \(!privileges\.length && Array\.isArray\(raw\) && raw\.length && userCookie\)/, 'privileges may be missing from the discovery payload');
  assert.match(discoverHome, /song_detail\(\{ ids: ids\.join\(','\), cookie: userCookie \}\)/, 'fall back to the detail endpoint to learn the real rights');
  assert.match(discoverHome, /NETEASE_DISCOVER_PRIVILEGE_TIMEOUT_MS/, 'the lookup needs a budget');
});

test('the QQ recommendation fallback chain stays inside the client timeout', () => {
  assert.match(serverSource, /const QQ_RECOMMENDATIONS_BUDGET_MS = 11000;/);
  const routeStart = serverSource.indexOf("'/api/qq/recommendations'");
  assert.ok(routeStart > 0, 'expected the QQ recommendations route');
  const route = serverSource.slice(routeStart, routeStart + 3000);
  assert.match(route, /const deadline = Date\.now\(\) \+ QQ_RECOMMENDATIONS_BUDGET_MS;/);
  assert.match(route, /if \(Date\.now\(\) >= deadline\) break;/, 'the playlist loop must stop once the budget is gone');
  assert.match(route, /QQ_RECOMMENDATIONS_TIMEOUT/, 'the liked lookup needs its own timeout');
});

test('an empty random pool reports the provider message instead of a VIP pitch', () => {
  const play = namedFunctionSource(dashboard, 'playHomeRandomSong');
  assert.match(play, /homeRandomLastNote \|\|/, 'the provider message must win over the VIP upsell copy');
  assert.match(namedFunctionSource(dashboard, 'homeRandomCandidates'), /homeRandomLastNote = String\(data\.message\)/);
});
