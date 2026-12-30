'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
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

function nsisFunctionSource(text, name) {
  const declaration = new RegExp(`Function\\s+${name}\\s*\\r?\\n`).exec(text);
  if (!declaration) return '';
  const end = text.indexOf('FunctionEnd', declaration.index + declaration[0].length);
  if (end < 0) return '';
  return text.slice(declaration.index, end + 'FunctionEnd'.length);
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

test('directory verification expands a drive root to the dedicated app folder', () => {
  const verify = nsisFunctionSource(installerText, '.onVerifyInstDir');
  assert.ok(verify, 'expected .onVerifyInstDir callback');
  assert.match(verify, /MineTuneDirVerifyGuard/);
  assert.match(verify, /Call MineTuneNormalizeInstallDir/);
  assert.match(verify, /GetDlgItem \$1 \$0 1019/);
  assert.match(verify, /user32::GetFocus/);
  assert.match(verify, /SendMessage \$1 \$\{WM_SETTEXT\} 0 "STR:\$INSTDIR"/);
  assert.match(installerText, /AllowRootDirInstall true/);
  assert.match(installerText, /\$\{If\} \$0 == 2[\s\S]*\$\{ElseIf\} \$0 == 3[\s\S]*\$\{AndIf\} \$3 == "\\"/);
});

test('fresh installs default to D:\\MineTune and fall back to the per-user C: folder without D:', () => {
  const installModeMacro = installerText.slice(
    installerText.indexOf('!macro customInstallmode'),
    installerText.indexOf('!macroend', installerText.indexOf('!macro customInstallmode')),
  );
  assert.ok(installModeMacro.includes('!insertmacro setInstallModePerUser'), 'the forced per-user mode must run explicitly');
  assert.ok(installModeMacro.includes('Call MineTuneUsePreferredInstallDir'), 'the preferred folder must be reapplied after the template resets $INSTDIR');
  assert.match(installModeMacro, /MineTuneExplicitInstallDir == "0"/);
  assert.match(installModeMacro, /MineTuneUserPickedDir == "0"/);
  assert.match(installModeMacro, /StrCpy \$MineTuneExplicitInstallDir "1"/);
  assert.match(installModeMacro, /Abort/);
  assert.doesNotMatch(installerText, /MUI_PAGE_CUSTOMFUNCTION_SHOW MineTunePrepareInstallDirPage/);

  const preferred = nsisFunctionSource(installerText, 'MineTuneUsePreferredInstallDir');
  assert.ok(preferred, 'expected MineTuneUsePreferredInstallDir()');
  assert.ok(preferred.indexOf('"/D="') < preferred.indexOf('MineTuneUseRegisteredInstallDir'));
  assert.ok(preferred.indexOf('MineTuneUseRegisteredInstallDir') < preferred.indexOf('MineTuneUseFirstAvailableInstallDir'));

  const firstAvailable = nsisFunctionSource(installerText, 'MineTuneUseFirstAvailableInstallDir');
  assert.ok(firstAvailable, 'expected MineTuneUseFirstAvailableInstallDir()');
  assert.ok(firstAvailable.includes('IfFileExists "D:\\*.*" driveD 0'));
  assert.ok(firstAvailable.includes('StrCpy $INSTDIR "D:\\${MINETUNE_INSTALL_DIR_NAME}"'));
  assert.ok(firstAvailable.includes('StrCpy $INSTDIR "$LOCALAPPDATA\\Programs\\${MINETUNE_INSTALL_DIR_NAME}"'));
  assert.ok(firstAvailable.indexOf('IfFileExists "D:') < firstAvailable.indexOf('$LOCALAPPDATA'));
  assert.doesNotMatch(firstAvailable, /drive[E-Z]:/, 'a missing D: drive must fall back to C:, not E-Z');
});

test('uninstaller accepts owned folders after relocation/rename', () => {
  assert.match(installerText, /A moved\/renamed install still carries the ownership marker/);
  assert.match(installerText, /Push "\$0"\s+Call un\.MineTuneInstallDirLooksOwned/);
});

test('relocated install registration and managed shortcuts are repaired on startup', () => {
  const selfHeal = namedFunctionSource(mainText, 'ensureInstallRegistryEntry');
  const shortcutRepair = namedFunctionSource(mainText, 'repairManagedAppShortcuts');
  const shortcutWriter = namedFunctionSource(mainText, 'repairExistingAppShortcut');
  const guidBuilder = namedFunctionSource(mainText, 'electronBuilderNsisGuid');
  assert.ok(selfHeal, 'expected ensureInstallRegistryEntry()');
  assert.ok(shortcutRepair, 'expected repairManagedAppShortcuts()');
  assert.ok(shortcutWriter, 'expected repairExistingAppShortcut()');
  assert.match(selfHeal, /MINETUNE_UNINSTALL_GUID, 'InstallLocation'/);
  assert.match(selfHeal, /repairManagedAppShortcuts\(installDir, exeFile\)/);
  assert.match(selfHeal, /appId=' \+ APP_USER_MODEL_ID/);
  assert.match(selfHeal, /APP_NAME \+ '\.exe'/);
  assert.match(selfHeal, /'Uninstall ' \+ APP_NAME \+ '\.exe'/);
  assert.doesNotMatch(selfHeal, /com\.minetune\.desktop|MineTune\.exe|Uninstall MineTune\.exe/);
  const sandbox = { crypto, Buffer };
  vm.runInNewContext(guidBuilder + '\nglobalThis.guidFor = electronBuilderNsisGuid;', sandbox);
  assert.equal(sandbox.guidFor('com.minetune.desktop'), '264e9b1a-882b-599a-a562-478eabe3394e');
  assert.equal(sandbox.guidFor('com.minetune.beat.internal'), 'ba312554-0405-572f-96db-fb81ee36d232');
  assert.match(shortcutRepair, /app\.getPath\('desktop'\)/);
  assert.match(shortcutRepair, /'Start Menu', 'Programs'/);
  assert.match(shortcutRepair, /'User Pinned', 'TaskBar'/);
});

test('shortcut writer replaces stale targets and leaves correct or missing shortcuts alone', () => {
  const functionSource = namedFunctionSource(mainText, 'repairExistingAppShortcut');
  assert.ok(functionSource, 'expected repairExistingAppShortcut()');
  const shortcutPath = 'C:\\Users\\user\\Desktop\\MineTune.lnk';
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
    fs: { existsSync: (file) => (file === shortcutPath ? shortcutExists : false) },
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
    icon: newExe,
    iconIndex: 0,
    appUserModelId: 'com.minetune.desktop',
    toastActivatorClsid: '{12345678-1234-1234-1234-1234567890AB}',
  });

  link = { ...link, target: newExe, icon: newExe, iconIndex: 0 };
  assert.equal(sandbox.run(shortcutPath, newExe, newDir), false);
  assert.equal(writes.length, 1);

  link = { ...link, icon: 'C:\\Users\\user\\AppData\\Local\\Programs\\MineTune\\resources\\app.asar\\build\\icon.ico' };
  assert.equal(sandbox.run(shortcutPath, newExe, newDir), true, 'a stale asar icon must be repaired even when the target matches');
  assert.equal(writes.length, 2);
  assert.equal(writes[1].details.icon, newExe);

  link = { ...link, icon: 'C:\\Users\\user\\Pictures\\mine.ico', iconIndex: 2 };
  assert.equal(sandbox.run(shortcutPath, newExe, newDir), false, 'user-customized shortcut icons must not be overwritten');
  assert.equal(writes.length, 2);

  shortcutExists = false;
  link = { ...link, target: 'D:\\Old\\MineTune\\MineTune.exe' };
  assert.equal(sandbox.run(shortcutPath, newExe, newDir), false);
  assert.equal(writes.length, 2);
});

test('installer only quarantines legacy uninstallers and trusts owned relocated installs', () => {
  const quarantine = nsisFunctionSource(installerText, 'MineTuneOldInstallPathNeedsQuarantine');
  const disable = nsisFunctionSource(installerText, 'MineTuneDisableUnsafeOldUninstallers');
  assert.ok(quarantine, 'expected MineTuneOldInstallPathNeedsQuarantine()');
  assert.ok(disable, 'expected MineTuneDisableUnsafeOldUninstallers()');
  assert.ok(
    quarantine.indexOf('MINETUNE_INSTALL_MARKER') < quarantine.indexOf('Call MineTuneNormalizeInstallDir'),
    'ownership marker must be checked before path normalization',
  );
  assert.match(quarantine, /StrCpy \$0 "\$MineTuneQuarantineResult"/);
  assert.match(quarantine, /Push \$1[\s\S]*Push \$4[\s\S]*Pop \$4[\s\S]*Pop \$3[\s\S]*Pop \$2[\s\S]*Pop \$1/);
  assert.match(disable, /StrCpy \$MineTuneOldInstallUnsafe "0"/);
  assert.doesNotMatch(disable, /StrCpy \$2 "1"/);
  assert.doesNotMatch(disable, /\$\{If\} \$2 == "1"/);
});

test('installer recognizes existing install directories without relying on clobbered NSIS registers', () => {
  const adopt = nsisFunctionSource(installerText, 'MineTuneExistingInstallPathCanBeAdopted');
  assert.ok(adopt, 'expected MineTuneExistingInstallPathCanBeAdopted()');
  assert.match(adopt, /MineTuneAdoptPath/);
  assert.match(adopt, /MineTuneAdoptNormalized/);
  assert.match(adopt, /MineTuneAdoptResult/);
  assert.match(adopt, /Push \$1[\s\S]*Push \$4[\s\S]*Pop \$4[\s\S]*Pop \$3[\s\S]*Pop \$2[\s\S]*Pop \$1/);
  assert.doesNotMatch(adopt, /\$\{If\} \$2 != \$3/);
});

test('uninstaller retries locked-file cleanup and uses a path-independent process stop', () => {
  const remove = nsisFunctionSource(installerText, 'un.MineTuneRemoveInstalledFiles');
  assert.ok(remove, 'expected un.MineTuneRemoveInstalledFiles()');
  assert.match(remove, /taskkill \/F \/IM/);
  assert.match(remove, /MineTuneRemoveRetry/);
  assert.match(remove, /\$\{AndIf\} \$R1 < 6/);
  assert.match(remove, /CopyFiles \/SILENT .*Uninstall \$\{PRODUCT_FILENAME\}\.exe/);
  assert.doesNotMatch(remove, /Uninstall MineTune\.exe/);
  assert.doesNotMatch(remove, /Call un\.MineTuneHasLeftovers\s*\r?\n\s*Pop \$0/);
});
