function songFromListenRecord(record) {
  if (!record) return null;
  var provider = record.sourceKey || '';
  if (!provider && record.type === 'qq') provider = 'qq';
  if (!provider) provider = record.mid ? 'qq' : 'netease';
  return {
    provider: provider,
    source: provider,
    type: record.type || (provider === 'qq' ? 'qq' : 'song'),
    id: record.id || record.mid || record.key || '',
    mid: record.mid || '',
    songmid: record.mid || '',
    mediaMid: record.mediaMid || '',
    name: record.name || '继续听',
    artist: record.artist || '',
    cover: record.cover || '',
  };
}
async function playHomeRecent(record) {
  record = record || homeListenSummary().recent;
  if (!record) {
    showToast('还没有听歌记录');
    return;
  }
  var song = songFromListenRecord(record);
  if (!song || (!song.id && !song.mid)) {
    runHomeSearch(record.name || '');
    return;
  }
  activeRadioContext = null;
  if (typeof cancelPendingPlaylistInitialLoad === 'function') cancelPendingPlaylistInitialLoad('home-recent');
  playQueue = [cloneSong(song)];
  currentIdx = 0;
  safeRenderQueuePanel('home-recent-song');
  safeShelfRebuild('home-recent-song', true);
  forcePlaybackControlsInteractive();
  await playQueueAt(0);
}
var homeInsightControlsBound = false;

function homeInsightTopArtists(limit) {
  var list = Object.keys(listenStatsState && listenStatsState.artists || {}).map(function (key) {
    return listenStatsState.artists[key];
  });
  list.sort(function (a, b) {
    return (Number(b.plays) - Number(a.plays)) || (Number(b.listenMs) - Number(a.listenMs));
  });
  return list.slice(0, Math.max(1, Number(limit) || 5));
}

function homeInsightTopSongs(limit) {
  var list = Object.keys(listenStatsState && listenStatsState.songs || {}).map(function (key) {
    return listenStatsState.songs[key];
  });
  list.sort(function (a, b) {
    return (Number(b.plays) - Number(a.plays)) || (Number(b.listenMs) - Number(a.listenMs));
  });
  return list.slice(0, Math.max(1, Number(limit) || 6));
}

function homeInsightTotalListenMs() {
  var songs = listenStatsState && listenStatsState.songs || {};
  return Object.keys(songs).reduce(function (sum, key) {
    return sum + Math.max(0, Number(songs[key] && songs[key].listenMs) || 0);
  }, 0);
}

function renderHomeInsight() {
  var body = document.getElementById('home-insight-body');
  if (!body) return;
  var summary = homeListenSummary();
  var today = typeof homeDashboardTodayListenMetrics === 'function'
    ? homeDashboardTodayListenMetrics()
    : { listenMs: 0, songCount: 0, streak: 0 };
  var artists = homeInsightTopArtists(5);
  var songs = homeInsightTopSongs(6);
  var maxArtistPlays = artists.reduce(function (max, artist) {
    return Math.max(max, Number(artist.plays) || 0);
  }, 1);
  var html = '<div class="home-insight-summary">' +
    '<div class="home-insight-stat"><strong>' + escHtml(homeDashboardListenDurationText(today.listenMs)) + '</strong><span>今日聆听</span></div>' +
    '<div class="home-insight-stat"><strong>' + escHtml(String(today.songCount || 0)) + ' 首</strong><span>今日歌曲</span></div>' +
    '<div class="home-insight-stat"><strong>' + escHtml(String(today.streak || 0)) + ' 天</strong><span>连续聆听</span></div>' +
    '<div class="home-insight-stat"><strong>' + escHtml(String(summary.totalPlays || 0)) + ' 次</strong><span>累计播放</span></div>' +
    '</div>';
  html += '<div class="home-insight-stat" style="margin-top:8px">' +
    '<strong>' + escHtml(homeDashboardListenDurationText(homeInsightTotalListenMs())) + '</strong>' +
    '<span>累计聆听时长 · ' + escHtml(summary.topArtist && summary.topArtist.name ? '最常听 ' + summary.topArtist.name : '还没有形成长期偏好') + '</span>' +
    '</div>';
  if (artists.length) {
    html += '<section class="home-insight-section"><h3>常听歌手</h3><div class="home-insight-artist-list">' +
      artists.map(function (artist) {
        var width = Math.max(8, Math.round((Number(artist.plays) || 0) / maxArtistPlays * 100));
        return '<div class="home-insight-artist">' +
          '<div><div class="home-insight-artist-name">' + escHtml(artist.name || '未知歌手') + '</div>' +
          '<div class="home-insight-artist-track"><i style="width:' + width + '%"></i></div></div>' +
          '<span class="home-insight-artist-count">' + escHtml(String(Number(artist.plays) || 0)) + ' 次</span>' +
          '</div>';
      }).join('') + '</div></section>';
  }
  if (songs.length) {
    html += '<section class="home-insight-section"><h3>常听歌曲</h3><div class="home-insight-song-grid">' +
      songs.map(function (song) {
        var cover = song.cover || '';
        var coverStyle = cover && typeof cssImageUrl === 'function'
          ? ' style="background-image:url(&quot;' + escHtml(cssImageUrl(cover)) + '&quot;)"'
          : '';
        return '<div class="home-insight-song">' +
          '<span class="home-insight-song-cover"' + coverStyle + '></span>' +
          '<span class="home-insight-song-copy"><strong>' + escHtml(song.name || '未知歌曲') + '</strong>' +
          '<span>' + escHtml((song.artist || '未知歌手') + ' · ' + (Number(song.plays) || 0) + ' 次') + '</span></span>' +
          '</div>';
      }).join('') + '</div></section>';
  }
  if (!artists.length && !songs.length) {
    html += '<div class="home-insight-empty"><strong>还没有足够的听歌记录</strong>' +
      '<span>播放几首歌后，这里会显示常听歌手、歌曲和聆听时长。</span></div>';
  }
  body.innerHTML = html;
}

function closeHomeInsight() {
  var mask = document.getElementById('home-insight-mask');
  if (!mask) return;
  mask.classList.remove('show');
  mask.setAttribute('aria-hidden', 'true');
}

function openHomeInsight() {
  var mask = document.getElementById('home-insight-mask');
  if (!mask) return;
  renderHomeInsight();
  mask.classList.add('show');
  mask.setAttribute('aria-hidden', 'false');
  if (!homeInsightControlsBound) {
    homeInsightControlsBound = true;
    mask.addEventListener('click', function (event) {
      if (event.target === mask) closeHomeInsight();
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && mask.classList.contains('show')) closeHomeInsight();
    });
  }
}
function handleHomeTileClick(index) {
  var row = document.getElementById('home-tile-row');
  var item = row && row._homeTiles && row._homeTiles[index];
  if (!item) return;
  if (item.kind === 'recent') playHomeRecent(item.record);
  else if (item.kind === 'profile') openHomeInsight();
  else if (item.kind === 'song') playHomeSong(item.index);
  else if (item.kind === 'login') showLoginModal({ source: 'home-tile' });
  else if (item.kind === 'local') openHomeLocalImport();
  else if (item.kind === 'guide') openHomeProductGuide();
  else if (item.kind === 'playlist') openHomePlaylist(item.index);
  else if (item.kind === 'podcast') openHomePodcast(item.index);
  else if (item.kind === 'podcastSearch') { setSearchMode('podcast'); loadPodcastHot(); }
  else if (item.kind === 'library') openHomeLibrary();
  else runHomeSearch(item.query || item.title || '');
}
