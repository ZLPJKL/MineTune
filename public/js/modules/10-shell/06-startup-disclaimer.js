// First-run disclaimer for this non-official fork. The full text lives in
// DISCLAIMER.md; this modal shows the legally important points once and can be
// reopened from the update panel.
var STARTUP_DISCLAIMER_ACCEPT_KEY = 'minetune-disclaimer-accepted-v1';
var startupDisclaimerRetryTimer = 0;

function startupDisclaimerAccepted() {
  try {
    return window.localStorage.getItem(STARTUP_DISCLAIMER_ACCEPT_KEY) === '1';
  } catch (_) {
    return false;
  }
}

function startupDisclaimerModalElement() {
  return document.getElementById('disclaimer-modal');
}

function openStartupDisclaimer() {
  var mask = startupDisclaimerModalElement();
  if (!mask) return false;
  if (startupDisclaimerRetryTimer) {
    clearTimeout(startupDisclaimerRetryTimer);
    startupDisclaimerRetryTimer = 0;
  }
  mask.classList.add('show');
  mask.setAttribute('aria-hidden', 'false');
  var button = mask.querySelector('.disclaimer-accept-btn');
  if (button && typeof button.focus === 'function') {
    try { button.focus({ preventScroll: true }); } catch (_) { button.focus(); }
  }
  return true;
}

function closeStartupDisclaimer() {
  var mask = startupDisclaimerModalElement();
  if (!mask) return;
  mask.classList.remove('show');
  mask.setAttribute('aria-hidden', 'true');
}

function acceptStartupDisclaimer() {
  try {
    window.localStorage.setItem(STARTUP_DISCLAIMER_ACCEPT_KEY, '1');
  } catch (_) {}
  closeStartupDisclaimer();
}

function initStartupDisclaimer() {
  if (startupDisclaimerAccepted()) return;
  var mask = startupDisclaimerModalElement();
  if (!mask) return;
  if (startupDisclaimerRetryTimer) return;
  var attempts = 0;
  // Never stack on top of the login easter-egg gate or the startup login guide.
  // The splash overlay can outlive its animation in hidden/offscreen windows, so
  // after a bounded wait the disclaimer opens anyway instead of never showing.
  var tryShow = function () {
    attempts += 1;
    var modalOpen = !!document.querySelector('.modal-mask.show');
    var splashActive = document.body.classList.contains('splash-active');
    if (!modalOpen && (!splashActive || attempts >= 8)) {
      startupDisclaimerRetryTimer = 0;
      openStartupDisclaimer();
      return;
    }
    if (attempts >= 30) {
      startupDisclaimerRetryTimer = 0;
      return;
    }
    startupDisclaimerRetryTimer = setTimeout(tryShow, 1000);
  };
  tryShow();
}

document.addEventListener('keydown', function (event) {
  if (event.key !== 'Escape') return;
  var mask = startupDisclaimerModalElement();
  if (!mask || !mask.classList.contains('show')) return;
  acceptStartupDisclaimer();
});
