'use strict';

function createConcurrencyLimiter(options) {
  options = options || {};
  const maxActive = Math.max(1, Math.floor(Number(options.maxActive) || 1));
  const maxQueue = Math.max(0, Math.floor(Number(options.maxQueue) || 0));
  let active = 0;
  const waiters = [];

  function makeRelease() {
    let released = false;
    return function release() {
      if (released) return;
      released = true;
      active = Math.max(0, active - 1);
      drain();
    };
  }

  function drain() {
    while (active < maxActive && waiters.length) {
      const waiter = waiters.shift();
      if (waiter.cancelled) continue;
      active += 1;
      waiter.resolve(makeRelease());
    }
  }

  function acquire(res) {
    if (res && (res.destroyed || res.writableEnded)) return Promise.resolve(null);
    if (active < maxActive) {
      active += 1;
      return Promise.resolve(makeRelease());
    }
    if (maxQueue <= 0 || waiters.length >= maxQueue) return Promise.resolve(null);
    return new Promise((resolve) => {
      const waiter = { cancelled: false, resolve: null };
      const onClose = () => {
        if (waiter.cancelled) return;
        waiter.cancelled = true;
        const index = waiters.indexOf(waiter);
        if (index >= 0) waiters.splice(index, 1);
        resolve(null);
      };
      waiter.resolve = (release) => {
        if (res && typeof res.removeListener === 'function') res.removeListener('close', onClose);
        resolve(release);
      };
      if (res && typeof res.once === 'function') res.once('close', onClose);
      waiters.push(waiter);
    });
  }

  return {
    acquire,
    snapshot() {
      return { active, queued: waiters.length, maxActive, maxQueue };
    },
  };
}

module.exports = { createConcurrencyLimiter };
