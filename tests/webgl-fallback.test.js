'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rendererSource = fs.readFileSync(
  path.join(__dirname, '..', 'public', 'js', 'modules', '01-scene', '00-renderer-quality.js'),
  'utf8',
);

function loadRenderer(webglRenderer) {
  const start = rendererSource.indexOf('function createFallbackRenderer()');
  const end = rendererSource.indexOf('\nrenderer.setClearColor(', start);
  assert.notEqual(start, -1, 'renderer fallback helper must exist');
  assert.notEqual(end, -1, 'renderer setup must be testable');
  const canvas = { style: {}, width: 0, height: 0 };
  const sandbox = {
    document: {
      createElement: (tagName) => {
        assert.equal(tagName, 'canvas');
        return canvas;
      },
    },
    window: { devicePixelRatio: 1.5 },
    THREE: { WebGLRenderer: webglRenderer },
    console: { warn: () => {} },
  };
  vm.runInNewContext(rendererSource.slice(start, end), sandbox);
  return { canvas, renderer: sandbox.renderer };
}

test('renderer falls back cleanly when a WebGL context cannot be created', () => {
  const { canvas, renderer } = loadRenderer(function () {
    throw new Error('Error creating WebGL context.');
  });
  assert.equal(renderer.__minetuneFallback, true);
  assert.equal(renderer.domElement, canvas);
  assert.equal(renderer.capabilities.isWebGL2, false);
  assert.ok(renderer.capabilities.maxTextureSize > 0);
  assert.equal(renderer.capabilities.getMaxAnisotropy(), 1);
  assert.equal(renderer.info.memory.geometries, 0);
  assert.equal(renderer.info.render.calls, 0);
  assert.doesNotThrow(() => {
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(2);
    renderer.setSize(800, 600);
    renderer.render();
    renderer.compile();
    renderer.initTexture();
    renderer.renderLists.dispose();
  });
  assert.equal(renderer.getPixelRatio(), 2);
  assert.equal(canvas.width, 1600);
  assert.equal(canvas.height, 1200);
  assert.equal(canvas.style.width, '800px');
  assert.equal(canvas.style.height, '600px');
});

test('renderer keeps a real WebGL renderer when creation succeeds', () => {
  const realRenderer = { marker: 'webgl' };
  const { renderer } = loadRenderer(function () {
    return realRenderer;
  });
  assert.equal(renderer, realRenderer);
  assert.equal(renderer.__minetuneFallback, undefined);
});
