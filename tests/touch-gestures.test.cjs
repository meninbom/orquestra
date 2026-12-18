const test = require("node:test");
const assert = require("node:assert/strict");
const { pinchView, isDoubleTap, swipeDirection, MIN_ZOOM, MAX_ZOOM } = require("../.qa/touch-gestures.cjs");

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
const worldAt = (view, p) => ({ x: (p.x - view.x) / view.z, y: (p.y - view.y) / view.z });

test("pinch keeps the world point under the fingers and scales by finger distance", () => {
  const start = { x: 40, y: -20, z: 0.5 };
  const from = [{ x: 100, y: 200 }, { x: 200, y: 200 }];
  const to = [{ x: 50, y: 260 }, { x: 250, y: 260 }];
  const next = pinchView(start, from, to);
  close(next.z, 1);
  const before = worldAt(start, { x: 150, y: 200 });
  const after = worldAt(next, { x: 150, y: 260 });
  close(after.x, before.x);
  close(after.y, before.y);
});

test("two-finger drag without spreading only pans", () => {
  const start = { x: 0, y: 0, z: 1 };
  const next = pinchView(start, [{ x: 10, y: 10 }, { x: 60, y: 10 }], [{ x: 40, y: 50 }, { x: 90, y: 50 }]);
  assert.deepEqual(next, { x: 30, y: 40, z: 1 });
});

test("pinch zoom is clamped to the editor's limits", () => {
  const start = { x: 0, y: 0, z: 1 };
  assert.equal(pinchView(start, [{ x: 0, y: 0 }, { x: 100, y: 0 }], [{ x: 0, y: 0 }, { x: 1, y: 0 }]).z, MIN_ZOOM);
  assert.equal(pinchView(start, [{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 0, y: 0 }, { x: 900, y: 0 }]).z, MAX_ZOOM);
});

test("double tap needs two taps close in time and space", () => {
  assert.equal(isDoubleTap(null, { t: 100, x: 0, y: 0 }), false);
  assert.equal(isDoubleTap({ t: 0, x: 10, y: 10 }, { t: 250, x: 20, y: 18 }), true);
  assert.equal(isDoubleTap({ t: 0, x: 10, y: 10 }, { t: 500, x: 10, y: 10 }), false);
  assert.equal(isDoubleTap({ t: 0, x: 10, y: 10 }, { t: 100, x: 90, y: 10 }), false);
});

test("presentation swipes are horizontal, long enough and quick", () => {
  assert.equal(swipeDirection(-120, 10, 300), "next");
  assert.equal(swipeDirection(120, -10, 300), "previous");
  assert.equal(swipeDirection(-30, 0, 200), null);
  assert.equal(swipeDirection(-100, 90, 200), null);
  assert.equal(swipeDirection(-200, 0, 1500), null);
});
