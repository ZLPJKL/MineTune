function logoutApiFailed(result) {
  return !result || result.ok === false;
}
async function requestAccountLogout(url) {
  var result = await apiJson(url, { method: 'POST' });
  if (logoutApiFailed(result)) {
    var error = new Error((result && result.error) || 'LOGOUT_API_FAILED');
    error.result = result;
    throw error;
  }
  return result;
}
async function clearDesktopLoginSessionChecked(methodName) {
  var desktopLoginApi = window.desktopWindow;
  if (!desktopLoginApi || typeof desktopLoginApi[methodName] !== 'function') {
    return { ok: true, skipped: true };
  }
  var result = await Promise.resolve().then(function () { return desktopLoginApi[methodName](); });
  if (result && result.ok === false) {
    var error = new Error(result.error || 'DESKTOP_LOGIN_CLEAR_FAILED');
    error.result = result;
    throw error;
  }
  return result || { ok: true };
}

function refreshUiAfterProviderLogout(reason) {
  if (typeof clearPlaylistPanelDetailForSessionChange === 'function') clearPlaylistPanelDetailForSessionChange();
  if (typeof homeDiscoverState !== 'undefined' && homeDiscoverState) {
    if (typeof homeDiscoverToken !== 'undefined') homeDiscoverToken += 1;
    homeDiscoverState.loading = false;
    homeDiscoverState.loaded = false;
    homeDiscoverState.error = '';
    homeDiscoverState.songs = [];
    homeDiscoverState.playlists = [];
    homeDiscoverState.podcasts = [];
    homeDiscoverState.loggedIn = hasAnyPlatformLogin();
  }
  if (typeof rebuildUserPlaylistsFromCatalog === 'function') {
    rebuildUserPlaylistsFromCatalog({ animate: false, preserveScroll: true, reason: reason || 'provider-logout' });
  } else if (typeof renderUserPlaylistsList === 'function') {
    renderUserPlaylistsList({ animate: false, preserveScroll: true });
  }
  if (typeof renderMyPodcastCollections === 'function') renderMyPodcastCollections({ animate: false });
  if (typeof safeShelfRebuild === 'function') safeShelfRebuild(reason || 'provider-logout', true);
  if (typeof renderHomeDiscover === 'function') renderHomeDiscover();
  if (typeof hasAnyPlatformLogin === 'function' && hasAnyPlatformLogin() && typeof loadHomeDiscover === 'function') {
    loadHomeDiscover(true);
  }
}

function loggedProviderCount() {
  return ['netease', 'qq', 'kugou'].filter(function (key) { return hasPlatformLogin(key); }).length;
}
function updateUserModalUi() {
  activeAccountProvider = firstLoggedProvider();
  var st = platformStatus(activeAccountProvider);
  var meta = platformMeta(activeAccountProvider);
  var chip = document.getElementById('account-provider-chip');
  var avatar = document.getElementById('user-modal-avatar');
  var name = document.getElementById('user-modal-name');
  var vipEl = document.getElementById('user-modal-vip');
  var hint = document.getElementById('account-hint');
  var logoutBtn = document.getElementById('account-logout-btn');
  var addNetease = document.getElementById('account-add-netease');
  var addQQ = document.getElementById('account-add-qq');
  var addKugou = document.getElementById('account-add-kugou');
  if (chip) {
    chip.className = 'account-provider-chip ' + activeAccountProvider;
    chip.innerHTML = '<span class="account-source-dot ' + meta.dot + '"></span><span>' + meta.label + '</span>';
  }
  if (avatar) avatar.src = providerAvatarSrc(activeAccountProvider, st);
  if (name) name.textContent = (st && st.nickname) || meta.label;
  if (vipEl) {
    if (activeAccountProvider === 'netease') {
      var neVipLevel = providerVipLevel('netease', st);
      var vipLabel = neVipLevel === 'svip' ? '网易云 SVIP' : (neVipLevel === 'vip' ? '网易云 VIP' : '普通用户');
      vipEl.textContent = 'UID: ' + ((st && st.userId) || '-') + '  /  ' + vipLabel;
      vipEl.style.color = hasProviderVip('netease', st) ? 'rgba(244,210,138,0.86)' : 'rgba(255,255,255,0.5)';
    } else if (activeAccountProvider === 'kugou') {
      var kgVipLevel = providerVipLevel('kugou', st);
      var kgVipLabel = kgVipLevel === 'svip' ? '酷狗 SVIP 会员' : (kgVipLevel === 'vip' ? '酷狗 VIP 会员' : '酷狗音乐会话');
      vipEl.textContent = 'UID: ' + ((st && st.userId) || '-') + '  /  ' + kgVipLabel;
      vipEl.style.color = hasProviderVip('kugou', st) ? 'rgba(86,224,255,0.86)' : 'rgba(86,224,255,0.58)';
    } else if (activeAccountProvider === 'spotify') {
      var spProduct = st && st.product === 'premium' ? 'Spotify Premium' : (st && st.product ? ('Spotify ' + String(st.product).toUpperCase()) : 'Spotify 方案未知');
      vipEl.textContent = 'ID: ' + ((st && st.userId) || '-') + '  /  ' + spProduct + '  /  可同步歌单和 Liked Songs';
      vipEl.style.color = hasProviderVip('spotify', st) ? 'rgba(30,215,96,0.86)' : 'rgba(30,215,96,0.60)';
    } else {
      var qqVipLevel = providerVipLevel('qq', st);
      var qqAuthNeedsLogin = qqLoginNeedsAuthorizationRefresh(st);
      var qqVipPending = !qqAuthNeedsLogin && typeof qqMembershipNeedsSync === 'function' && qqMembershipNeedsSync(st);
      var qqVipLabel = qqAuthNeedsLogin ? 'QQ 播放授权需重登' : (qqVipPending ? 'QQ 会员待同步' : (qqVipLevel === 'svip' ? 'QQ SVIP 会员' : (qqVipLevel === 'vip' ? 'QQ VIP 会员' : 'QQ 音乐会话')));
      vipEl.textContent = 'UID: ' + ((st && st.userId) || '-') + '  /  ' + qqVipLabel;
      vipEl.style.color = (qqAuthNeedsLogin || qqVipPending) ? 'rgba(255,232,174,0.86)' : (hasProviderVip('qq', st) ? 'rgba(0,245,212,0.82)' : 'rgba(0,245,212,0.58)');
    }
  }
  ['netease', 'qq', 'kugou', 'both'].forEach(function (key) {
    var btn = document.getElementById('user-provider-' + key);
    if (btn) btn.classList.toggle('active', key === 'both' ? dualAccountMode : (!dualAccountMode && activeAccountProvider === key));
  });
  if (addNetease) addNetease.style.display = hasPlatformLogin('netease') ? 'none' : '';
  if (addQQ) addQQ.textContent = hasPlatformLogin('qq') ? '查看 QQ 音乐' : '补登 QQ 音乐';
  if (addKugou) addKugou.textContent = hasPlatformLogin('kugou') ? '查看酷狗音乐' : '补登酷狗音乐';
  if (logoutBtn) logoutBtn.textContent =
    activeAccountProvider === 'qq' ? '退出 QQ 音乐' :
    (activeAccountProvider === 'kugou' ? '退出酷狗音乐' :
    (activeAccountProvider === 'spotify' ? '退出 Spotify' : '退出网易云'));
  if (hint) hint.textContent = dualAccountMode
    ? '右上角已切换为多平台并排展示。'
    : '可切换右上角展示的平台；“我两个都要”会并排显示当前已登录的平台。';
}
function showUserModal() {
  if (!hasAnyPlatformLogin()) return showLoginModal();
  updateUserModalUi();
  openGsapModal(document.getElementById('user-modal'));
  if (qqLoginStatus && qqLoginStatus.loggedIn && typeof refreshQQVipStatusNow === 'function') {
    refreshQQVipStatusNow('account-modal')
      .then(updateUserModalUi)
      .catch(function (e) { console.warn('QQ VIP modal refresh failed:', e); });
  }
}
function closeUserModal() { closeGsapModal(document.getElementById('user-modal')); }
function setActiveAccountProvider(provider) {
  provider = provider === 'qq' ? 'qq' : (provider === 'kugou' ? 'kugou' : (provider === 'spotify' ? 'spotify' : 'netease'));
  if (!hasPlatformLogin(provider)) {
    openProviderLogin(provider);
    return;
  }
  activeAccountProvider = provider;
  dualAccountMode = false;
  renderUserBtn();
  updateUserModalUi();
}
function enableDualAccountView() {
  if (loggedProviderCount() < 2) {
    openProviderLogin(firstLoggedProvider() === 'netease' ? 'qq' : 'netease');
    return;
  }
  dualAccountMode = true;
  renderUserBtn();
  updateUserModalUi();
  showToast('已启用多平台账号展示');
}
function requestDualLoginMode() {
  enableDualAccountView();
}
function openProviderLogin(provider) {
  provider = provider === 'qq' ? 'qq' : (provider === 'kugou' ? 'kugou' : (provider === 'spotify' ? 'spotify' : 'netease'));
  closeUserModal();
  loginProvider = provider;
  showLoginModal({ provider: provider });
}

var logoutAllAccountsBusy = false;
var logoutAllAccountsConfirmUntil = 0;
var logoutAllAccountsConfirmTimer = null;

function clearLogoutAllAccountsConfirmation() {
  logoutAllAccountsConfirmUntil = 0;
  if (logoutAllAccountsConfirmTimer) {
    window.clearTimeout(logoutAllAccountsConfirmTimer);
    logoutAllAccountsConfirmTimer = null;
  }
  var button = document.getElementById('login-reset-all-btn');
  if (button) {
    button.classList.remove('confirming');
    if (!logoutAllAccountsBusy) button.textContent = '退出登录';
  }
}

function armLogoutAllAccountsConfirmation() {
  logoutAllAccountsConfirmUntil = Date.now() + 5000;
  var button = document.getElementById('login-reset-all-btn');
  if (button) {
    button.classList.add('confirming');
    button.textContent = '再次点击确认';
  }
  if (typeof showToast === 'function') showToast('再次点击“退出登录”以清除全部平台 Cookie');
  if (logoutAllAccountsConfirmTimer) window.clearTimeout(logoutAllAccountsConfirmTimer);
  logoutAllAccountsConfirmTimer = window.setTimeout(clearLogoutAllAccountsConfirmation, 5000);
}

function resetAllProviderRendererLoginState() {
  invalidateLoginStatusRefresh();
  loginStatus = { loggedIn: false, vipType: 0, vipLevel: 'none', isVip: false, isSvip: false, vipLabel: '无VIP' };
  qqLoginStatus = { provider: 'qq', loggedIn: false, preview: false, nickname: 'QQ 音乐', userId: '', avatar: '', vipType: 0, vipLevel: 'none', isVip: false, isSvip: false };
  kugouLoginStatus = { provider: 'kugou', loggedIn: false, preview: false, nickname: '酷狗音乐', userId: '', avatar: '', vipType: 0, vipLevel: 'none', isVip: false, isSvip: false, playbackKeyReady: false };
  spotifyLoginStatus = { provider: 'spotify', loggedIn: false, configured: false, oauthConfigured: false, oauthMissing: [], preview: false, nickname: 'Spotify', userId: '', avatar: '', product: '', vipType: 0, vipLevel: 'none', isVip: false, isSvip: false, playbackKeyReady: false, playbackMode: 'recommend-match', tokenConfigured: false, tokenFileExists: false, credentialsFileExists: false, localConfigMissing: false };
  loginStatusChecked = true;
  loginStatusCheckFailed = false;
  neteasePlaylists = [];
  qqPlaylists = [];
  kugouPlaylists = [];
  spotifyPlaylists = [];
  userPlaylists = (builtInPlaylists || []).slice();
  myPodcastCollections = [];
  myPodcastItems = {};
  likedSongMap = {};
  dualAccountMode = false;
  activeAccountProvider = 'netease';
  playlistCatalogRevision += 1;
  if (typeof clearQQPlaybackVipEvidence === 'function') clearQQPlaybackVipEvidence();
  if (typeof homeDiscoverState !== 'undefined' && homeDiscoverState) {
    homeDiscoverState.loading = false;
    homeDiscoverState.loaded = true;
    homeDiscoverState.loggedIn = false;
    homeDiscoverState.mode = 'starter';
    homeDiscoverState.songs = [];
    homeDiscoverState.playlists = [];
    homeDiscoverState.podcasts = [];
  }
  if (typeof clearLoginWorkflowVerifiedSession === 'function') clearLoginWorkflowVerifiedSession();
  if (typeof resetPlaylistCatalogSyncState === 'function') resetPlaylistCatalogSyncState('logout-all');
}

async function logoutAllAccounts() {
  if (logoutAllAccountsBusy) return;
  if (Date.now() > logoutAllAccountsConfirmUntil) {
    armLogoutAllAccountsConfirmation();
    return;
  }
  logoutAllAccountsBusy = true;
  var button = document.getElementById('login-reset-all-btn');
  clearLogoutAllAccountsConfirmation();
  if (button) {
    button.disabled = true;
    button.textContent = '正在清除…';
  }
  try {
    var results = await Promise.allSettled([
      requestAccountLogout('/api/logout'),
      requestAccountLogout('/api/qq/logout'),
      requestAccountLogout('/api/kugou/logout'),
      clearDesktopLoginSessionChecked('clearNeteaseMusicLogin'),
      clearDesktopLoginSessionChecked('clearQQMusicLogin'),
      clearDesktopLoginSessionChecked('clearKugouMusicLogin')
    ]);
    var failures = results.filter(function (item) {
      return item.status === 'rejected' || (item.value && item.value.ok === false);
    });
    if (failures.length) {
      console.warn('Logout all accounts incomplete:', failures.map(function (item) {
        return item.status === 'rejected'
          ? (item.reason && (item.reason.message || item.reason.code) || String(item.reason))
          : (item.value && item.value.error || 'LOGOUT_CLEANUP_FAILED');
      }));
      showToast('部分账号的登录凭据未能清除，请重试或重启');
      return;
    }
    var warnings = results.map(function (item) {
      return item.status === 'fulfilled' && item.value && item.value.warning ? String(item.value.warning) : '';
    }).filter(Boolean);
    resetAllProviderRendererLoginState();
    refreshUiAfterProviderLogout('logout-all-reset');
    closeCollectModal();
    closeUserModal();
    closeLoginModal();
    updateLikeButtons();
    safeRenderQueuePanel('logout-all-reset', { scrollCurrent: miniQueueOpen });
    renderUserBtn();
    safeShelfRebuild('logout-all-reset');
    homeSuppressed = false;
    homeForcedOpen = true;
    if (typeof setHomeControlsLocked === 'function') setHomeControlsLocked(true);
    if (typeof updateEmptyHomeVisibility === 'function') updateEmptyHomeVisibility({ forceLoad: false });
    if (typeof renderHomeDashboard === 'function') renderHomeDashboard();
    showToast(warnings.length ? '已退出全部账号（部分登录窗口清理失败）' : '已退出全部账号');
  } catch (error) {
    console.warn('Logout all accounts failed:', error);
    showToast('清理未完成，请重启后重试');
  } finally {
    logoutAllAccountsBusy = false;
    if (button) {
      button.disabled = false;
      button.classList.remove('confirming');
      button.textContent = '退出登录';
    }
  }
}

async function logoutActiveAccount() {
  if (activeAccountProvider === 'kugou') {
    try {
      await requestAccountLogout('/api/kugou/logout');
      await clearDesktopLoginSessionChecked('clearKugouMusicLogin');
    } catch (error) {
      console.warn('Kugou logout incomplete:', error);
      showToast('酷狗音乐登录凭据未能完全清除，请重试或重启');
      return;
    }
    invalidateLoginStatusRefresh('kugou');
    kugouLoginStatus = { provider: 'kugou', loggedIn: false, preview: false, nickname: '酷狗音乐', userId: '', avatar: '', vipType: 0, vipLevel: 'none', isVip: false, isSvip: false, playbackKeyReady: false };
    if (typeof clearLoginWorkflowVerifiedSession === 'function') clearLoginWorkflowVerifiedSession('kugou');
    if (typeof resetPlaylistCatalogProviderState === 'function') resetPlaylistCatalogProviderState('kugou', 'kugou-logout');
    else if (typeof resetPlaylistCatalogSyncState === 'function') resetPlaylistCatalogSyncState('kugou-logout');
    kugouPlaylists = [];
    userPlaylists = userPlaylists.filter(function (pl) { return pl.provider !== 'kugou'; });
    playlistCatalogRevision += 1;
    dualAccountMode = false;
    activeAccountProvider = firstLoggedProvider();
    renderUserBtn();
    if (hasAnyPlatformLogin()) updateUserModalUi();
    else closeUserModal();
    refreshUiAfterProviderLogout('kugou-logout');
    showToast('已退出酷狗音乐');
    return;
  }
  if (activeAccountProvider === 'qq') {
    try {
      await requestAccountLogout('/api/qq/logout');
      await clearDesktopLoginSessionChecked('clearQQMusicLogin');
    } catch (error) {
      console.warn('QQ logout incomplete:', error);
      showToast('QQ 音乐登录凭据未能完全清除，请重试或重启');
      return;
    }
    if (typeof clearQQPlaybackVipEvidence === 'function') clearQQPlaybackVipEvidence();
    invalidateLoginStatusRefresh('qq');
    qqLoginStatus = { provider: 'qq', loggedIn: false, preview: false, nickname: 'QQ 音乐', userId: '', avatar: '', vipType: 0, vipLevel: 'none', isVip: false, isSvip: false };
    if (typeof clearLoginWorkflowVerifiedSession === 'function') clearLoginWorkflowVerifiedSession('qq');
    if (typeof resetPlaylistCatalogProviderState === 'function') resetPlaylistCatalogProviderState('qq', 'qq-logout');
    else if (typeof resetPlaylistCatalogSyncState === 'function') resetPlaylistCatalogSyncState('qq-logout');
    qqPlaylists = [];
    userPlaylists = userPlaylists.filter(function (pl) { return pl.provider !== 'qq'; });
    playlistCatalogRevision += 1;
    dualAccountMode = false;
    activeAccountProvider = firstLoggedProvider();
    renderUserBtn();
    if (hasAnyPlatformLogin()) updateUserModalUi();
    else closeUserModal();
    refreshUiAfterProviderLogout('qq-logout');
    showToast('已退出 QQ 音乐');
    return;
  }
  doLogout();
}
async function doLogout() {
  try {
    await requestAccountLogout('/api/logout');
    await clearDesktopLoginSessionChecked('clearNeteaseMusicLogin');
  } catch (error) {
    console.warn('Netease logout incomplete:', error);
    showToast('网易云登录凭据未能完全清除，请重试或重启');
    return;
  }
  invalidateLoginStatusRefresh('netease');
  loginStatus = { loggedIn: false };
  if (typeof clearLoginWorkflowVerifiedSession === 'function') clearLoginWorkflowVerifiedSession('netease');
  if (typeof resetPlaylistCatalogProviderState === 'function') resetPlaylistCatalogProviderState('netease', 'netease-logout');
  else if (typeof resetPlaylistCatalogSyncState === 'function') resetPlaylistCatalogSyncState('netease-logout');
  neteasePlaylists = [];
  if (!hasPlatformLogin('netease') || loggedProviderCount() < 2) dualAccountMode = false;
  activeAccountProvider = firstLoggedProvider();
  playlistCatalogRevision += 1;
  myPodcastCollections = [];
  myPodcastItems = {};
  likedSongMap = {};
  closeCollectModal();
  updateLikeButtons();
  safeRenderQueuePanel('logout', { scrollCurrent: miniQueueOpen });
  renderUserBtn();
  safeShelfRebuild('logout');
  refreshUiAfterProviderLogout('netease-logout');
  closeUserModal();
  showToast('已退出登录');
}
