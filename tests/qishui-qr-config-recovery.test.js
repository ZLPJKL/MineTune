'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createQishuiQrLoginBridge } = require('../qishui-qr-login');

const stubAuth = {
  configure() { },
  async getQrCode() {
    return { message: 'success', data: { token: 'token', qrcode: 'data:image/png;base64,TEST' } };
  },
  async checkQrConnect() {
    return { message: 'success', data: { error_code: 1, status: '2' } };
  },
  async clear() { },
};

test('an unreadable encrypted Qishui config is backed up instead of being silently overwritten', (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-qishui-config-'));
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  const configFile = path.join(tempDir, '.qishui-qr-login.json');
  const ciphertext = 'MTENC1:' + Buffer.from('not-decryptable-in-plain-node').toString('base64');
  fs.writeFileSync(configFile, ciphertext, 'utf8');

  const bridge = createQishuiQrLoginBridge({ auth: stubAuth, configFile });
  assert.equal(bridge.getStatus().loggedIn, false, 'an undecryptable config reports a signed-out state');

  const backups = fs.readdirSync(tempDir).filter((name) => name.includes('.unreadable-'));
  assert.equal(backups.length, 1, 'the ciphertext must be preserved before any rewrite can destroy it');
  const backup = fs.readFileSync(path.join(tempDir, backups[0]), 'utf8');
  assert.equal(backup, ciphertext, 'the backup keeps the original bytes so a restored key can still recover it');

  // A second launch with the same unreadable file must not pile up backups.
  createQishuiQrLoginBridge({ auth: stubAuth, configFile });
  const backupsAfterSecondLaunch = fs.readdirSync(tempDir).filter((name) => name.includes('.unreadable-'));
  assert.equal(backupsAfterSecondLaunch.length, 1, 'repeated launches keep a single backup');
});

test('the Qishui config is written atomically', (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minetune-qishui-config-'));
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  const configFile = path.join(tempDir, '.qishui-qr-login.json');

  const bridge = createQishuiQrLoginBridge({ auth: stubAuth, configFile });
  bridge._test.updateConfig({ cookie: 'sessionid=test-session' });

  assert.equal(fs.existsSync(configFile + '.tmp'), false, 'no temporary file may be left behind');
  const written = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.equal(written.cookie, 'sessionid=test-session');
});
