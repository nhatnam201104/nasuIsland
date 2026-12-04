import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_PREFS,
  PREFS_SCHEMA_ID,
  clampHoverCenterHalfWidth,
  clampHoverDelayMs,
} from '../src/model.js';

test('prefs model: matches GSettings defaults and enforces hover bounds', () => {
  assert.equal(PREFS_SCHEMA_ID, 'org.gnome.shell.extensions.nasu-island');
  assert.equal(DEFAULT_PREFS.material, 'liquid-glass');
  assert.equal(DEFAULT_PREFS.topBarMode, 'seamless-full-width');
  assert.equal(DEFAULT_PREFS.language, 'vi');
  assert.equal(DEFAULT_PREFS.hoverCenterHalfWidthPx, 130);
  assert.equal(DEFAULT_PREFS.hoverDelayMs, 120);
  assert.equal(DEFAULT_PREFS.liveActivitiesEnabled, true);
  assert.equal(DEFAULT_PREFS.pulseViewMode, 'cards');

  assert.equal(clampHoverCenterHalfWidth(20), 60);
  assert.equal(clampHoverCenterHalfWidth(145.6), 146);
  assert.equal(clampHoverCenterHalfWidth(999), 320);
  assert.equal(clampHoverCenterHalfWidth(Number.NaN), 130);

  assert.equal(clampHoverDelayMs(-10), 0);
  assert.equal(clampHoverDelayMs(250), 250);
  assert.equal(clampHoverDelayMs(5000), 1000);
});
