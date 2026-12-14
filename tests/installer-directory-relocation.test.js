'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appRoot = path.resolve(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(appRoot, relativePath), 'utf8');
}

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

const packageData = JSON.parse(read('package.json'));
const installerText = read('build/installer.nsh');
const mainText = read('desktop/main.js');

test('installer restores native directory selection while keeping the dedicated-folder guard', () => {
  assert.equal(packageData.build.nsis.allowToChangeInstallationDirectory, true);
  assert.match(installerText, /!macro customPageAfterChangeDir/);
  assert.match(installerText, /Page custom MineTuneInstallDirConfirmPage/);
  assert.match(installerText, /MineTuneDirCheckOnly == "1"/);
  assert.match(installerText, /StrCpy \$MineTuneDirCheckResult "0"/);
  assert.match(installerText, /EnableWindow \$0 0/);
  assert.ok(installerText.indexOf('Function MineTuneValidateInstallDir') >= 0);
  assert.ok(installerText.indexOf('!macro customPageAfterChangeDir') > installerText.indexOf('Function MineTuneValidateInstallDir'));
});

test('uninstaller accepts owned folders after relocation/rename', () => {
  assert.match(installerText, /A moved\/renamed install still carries the ownership marker/);
  assert.match(installerText, /Push "\$0"\s+Call un\.MineTuneInstallDirLooksOwned/);
});

test('relocated install registration and managed shortcuts are repaired on startup', () => {
  const selfHeal = namedFunctionSource(mainText, 'ensureInstallRegistryEntry');
  const shortcutRepair = namedFunctionSource(mainText, 'repairManagedAppShortcuts');
  const shortcutWriter = namedFunctionSource(mainText, 'repairExistingAppShortcut');
  assert.ok(selfHeal, 'expected ensureInstallRegistryEntry()');
  assert.ok(shortcutRepair, 'expected repairManagedAppShortcuts()');
  assert.ok(shortcutWriter, 'expected repairExistingAppShortcut()');
  assert.match(selfHeal, /MINETUNE_UNINSTALL_GUID, 'InstallLocation'/);
  assert.match(selfHeal, /repairManagedAppShortcuts\(installDir, exeFile\)/);
  assert.match(shortcutRepair, /app\.getPath\('desktop'\)/);
  assert.match(shortcutRepair, /'Start Menu', 'Programs'/);
  assert.match(shortcutRepair, /'User Pinned', 'TaskBar'/);
});

test('shortcut writer replaces stale targets and leaves correct or missing shortcuts alone', () => {
  const functionSource = namedFunctionSource(mainText, 'repairExistingAppShortcut');
  assert.ok(functionSource, 'expected repairExistingAppShortcut()');
  const shortcutPath = 'C:\\Users\\user\\Desktop\\MineTune.lnk';
  const iconPath = 'D:\\New\\MineTune\\resources\\app\\build\\icon.ico';
  const newExe = 'D:\\New\\MineTune\\MineTune.exe';
  const newDir = path.dirname(newExe);
  let shortcutExists = true;
  let link = {
    target: 'D:\\Old\\MineTune\\MineTune.exe',
    args: '--keep',
    description: 'Existing shortcut',
    toastActivatorClsid: '{12345678-1234-1234-1234-1234567890AB}',
  };
  const writes = [];
  const sandbox = {
    fs: { existsSync: (file) => (file === shortcutPath ? shortcutExists : file === iconPath) },
    path,
    shell: {
      readShortcutLink: (file) => {
        assert.equal(file, shortcutPath);
        return link;
      },
      writeShortcutLink: (file, operation, details) => {
        writes.push({ file, operation, details });
        return true;
      },
    },
    process,
    APP_NAME: 'MineTune',
    APP_ICON_ICO: iconPath,
    APP_USER_MODEL_ID: 'com.minetune.desktop',
    console,
  };
  vm.runInNewContext(functionSource + '\nglobalThis.run = repairExistingAppShortcut;', sandbox);

  assert.equal(sandbox.run(shortcutPath, newExe, newDir), true);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].file, shortcutPath);
  assert.equal(writes[0].operation, 'replace');
  assert.deepEqual(JSON.parse(JSON.stringify(writes[0].details)), {
    target: newExe,
    args: '--keep',
    cwd: newDir,
    description: 'Existing shortcut',
    icon: iconPath,
    iconIndex: 0,
    appUserModelId: 'com.minetune.desktop',
    toastActivatorClsid: '{12345678-1234-1234-1234-1234567890AB}',
  });

  link = { ...link, target: newExe };
  assert.equal(sandbox.run(shortcutPath, newExe, newDir), false);
  assert.equal(writes.length, 1);

  shortcutExists = false;
  link = { ...link, target: 'D:\\Old\\MineTune\\MineTune.exe' };
  assert.equal(sandbox.run(shortcutPath, newExe, newDir), false);
  assert.equal(writes.length, 1);
});
