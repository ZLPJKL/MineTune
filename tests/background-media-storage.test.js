'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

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

test('background media accepts IDB references and keeps legacy/runtime fallback separate', async () => {
  const source = read('public/js/modules/02-visual/06-custom-background-colorlab.js');
  const context = { atob, Blob, Uint8Array };
  const code = [
    namedFunctionSource(source, 'normalizeCustomBackgroundImage'),
    namedFunctionSource(source, 'normalizeCustomBackgroundMedia'),
    namedFunctionSource(source, 'customBackgroundDataUrlToBlob'),
    namedFunctionSource(source, 'persistentCustomBackgroundMedia'),
    'globalThis.normalizeMedia = normalizeCustomBackgroundMedia;',
    'globalThis.persistMedia = persistentCustomBackgroundMedia;',
    'globalThis.dataUrlToBlob = customBackgroundDataUrlToBlob;',
  ].join('\n');
  vm.runInNewContext(code, context);

  const image = context.normalizeMedia({
    type: 'image',
    id: 'bg-image-1',
    name: 'cover.webp',
    mime: 'image/webp',
    size: 4096,
  });
  assert.equal(image.type, 'image');
  assert.equal(image.id, 'bg-image-1');
  assert.equal(image.src, '');
  const persisted = context.persistMedia(Object.assign({}, image, {
    src: 'data:image/webp;base64,AAAA',
    runtimeOnly: true,
  }));
  assert.equal(persisted.type, 'image');
  assert.equal(persisted.id, 'bg-image-1');
  assert.equal(persisted.name, 'cover.webp');
  assert.equal(persisted.mime, 'image/webp');
  assert.equal(persisted.size, 4096);
  assert.equal(Object.prototype.hasOwnProperty.call(persisted, 'src'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(persisted, 'runtimeOnly'), false);

  const runtime = context.normalizeMedia({
    type: 'image',
    src: 'data:image/png;base64,AAAA',
    runtimeOnly: true,
  });
  assert.equal(runtime.runtimeOnly, true);
  assert.equal(context.persistMedia(runtime), null);

  const video = context.normalizeMedia({ type: 'video', id: 'bg-video-1', name: 'clip.mp4' });
  assert.equal(video.id, 'bg-video-1');
  assert.equal(context.persistMedia(video).id, 'bg-video-1');

  const blob = context.dataUrlToBlob('data:image/png;base64,AQID');
  assert.equal(blob.type, 'image/png');
  assert.deepEqual(Array.from(new Uint8Array(await blob.arrayBuffer())), [1, 2, 3]);
});

test('background image uploads use IndexedDB and runtime-only failures are not autosaved', () => {
  const controls = read('public/js/modules/07-fx/02-accent-background-controls.js');
  const persistence = read('public/js/modules/02-visual/04-visual-settings-persistence.js');
  const storage = read('public/js/modules/02-visual/06-custom-background-colorlab.js');
  const startup = read('public/js/modules/10-shell/05-startup-bindings.js');
  const resetBindings = read('public/js/modules/07-fx/07-bindings-shelf-immersive.js');
  const presetArchive = read('public/js/modules/07-fx/00-preset-archive-data.js');
  assert.match(controls, /putCustomBackgroundBlob\(id, blob/);
  assert.match(controls, /type: 'image',\s*id: id/);
  assert.match(controls, /background video store failed/);
  assert.match(controls, /runtimeOnly: true/);
  assert.match(controls, /function failCustomBackgroundImageLoad\(id, error\)/);
  assert.match(controls, /customBgImageRetryCount < 3/);
  assert.match(controls, /function resolveCustomBackgroundImage\(media, forceRetry\)/);
  assert.match(controls, /resolveCustomBackgroundImage\(active, true\)/);
  assert.match(controls, /protectCustomBackgroundBlob\(id\)/);
  assert.match(controls, /deleteCustomBackgroundBlob\(id\)/);
  assert.match(controls, /beginCustomBackgroundRuntimeFallback\(\)/);
  assert.match(controls, /clearCustomBackgroundRuntimeFallback\(\)/);
  assert.match(persistence, /persistentCustomBackgroundMedia\(rawBackgroundMedia\)/);
  assert.match(persistence, /customBackgroundRuntimeFallback/);
  assert.match(persistence, /backgroundAlbumCover: saveBackgroundAlbumCover/);
  assert.match(startup, /migrateLegacyBackgroundMediaToIndexedDb/);
  assert.match(startup, /garbageCollectCustomBackgroundBlobs/);
  assert.match(storage, /async function deleteCustomBackgroundBlob\(id\)/);
  assert.match(storage, /async function garbageCollectCustomBackgroundBlobs\(\)/);
  assert.match(storage, /function cancelPendingCustomBackgroundUpload\(\)/);
  assert.match(storage, /function beginCustomBackgroundRuntimeFallback\(\)/);
  assert.match(storage, /function clearCustomBackgroundRuntimeFallback\(\)/);
  assert.match(resetBindings, /cancelPendingCustomBackgroundUpload\(\)/);
  assert.match(resetBindings, /clearCustomBackgroundRuntimeFallback\(\)/);
  assert.match(presetArchive, /cancelPendingCustomBackgroundUpload\(\)/);
});
