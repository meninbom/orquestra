const test = require("node:test");
const assert = require("node:assert/strict");
const { initialBoard } = require("../.qa/model.cjs");
const {
  createRoomId, roomFromHash, remoteLink, relaySocketUrl,
  sanitizeRemoteState, sanitizeRemoteCommand, buildRemoteState,
} = require("../.qa/remote-protocol.cjs");

test("room ids are long, url-safe and read back from the link", () => {
  const room = createRoomId();
  assert.match(room, /^[A-Za-z0-9_-]{22,64}$/);
  assert.notEqual(createRoomId(), room);
  const link = remoteLink({ protocol: "https:", origin: "https://exemplo.dev", pathname: "/" }, room);
  assert.equal(link, `https://exemplo.dev/#remote=${room}`);
  assert.equal(roomFromHash(`#remote=${room}`), room);
  assert.equal(roomFromHash("#remote=curto"), null);
  assert.equal(roomFromHash("#outra=coisa"), null);
  assert.equal(remoteLink({ protocol: "file:", origin: "null", pathname: "/index.html" }, room), null);
  assert.equal(relaySocketUrl({ protocol: "https:", host: "exemplo.dev" }, room, "host"), `wss://exemplo.dev/api/remote/${room}?role=host`);
  assert.equal(relaySocketUrl({ protocol: "http:", host: "127.0.0.1:8787" }, room, "remote"), `ws://127.0.0.1:8787/api/remote/${room}?role=remote`);
});

test("remote state carries notes separately and survives sanitizing", () => {
  const board = initialBoard();
  board.scenes[0].presenterNotes = "Lembrar do exemplo";
  const state = buildRemoteState({
    title: board.title, scenes: board.scenes, index: 0, step: 0, light: false, playing: false,
    timer: { elapsedMs: 0, startedAt: 1000 }, now: 4000,
  });
  assert.equal(state.notes, "Lembrar do exemplo");
  assert.equal("presenterNotes" in state.current.scene, false);
  assert.equal(state.timer.running, true);
  assert.equal(state.timer.elapsedMs, 3000);
  assert.equal(state.sections.length, board.scenes.length);
  const clean = sanitizeRemoteState(JSON.parse(JSON.stringify(state)));
  assert.ok(clean);
  assert.equal(clean.notes, state.notes);
  assert.equal(clean.current.index, 0);
  assert.equal(sanitizeRemoteState({ ...state, notes: 12 }), null);
  assert.equal(sanitizeRemoteState(null), null);
});

test("next points to the following step, then the next section, then the end", () => {
  const board = initialBoard();
  const last = board.scenes.length - 1;
  const at = (index, step) => buildRemoteState({
    title: "t", scenes: board.scenes, index, step, light: false, playing: false,
    timer: { elapsedMs: 0, startedAt: null }, now: 0,
  });
  const first = at(0, 0);
  if (first.maxStep > 0) {
    assert.deepEqual({ index: first.next.index, step: first.next.step }, { index: 0, step: 1 });
    assert.equal(first.next.scene, undefined);
  }
  const endOfFirst = at(0, first.maxStep);
  if (last > 0) assert.equal(endOfFirst.next.index, 1);
  const finalState = at(last, at(last, 0).maxStep);
  assert.equal(finalState.next, null);
});

test("commands from the phone are checked before reaching the presenter", () => {
  assert.deepEqual(sanitizeRemoteCommand({ type: "next" }, 3), { type: "next" });
  assert.deepEqual(sanitizeRemoteCommand({ type: "select", index: 2 }, 3), { type: "select", index: 2 });
  assert.equal(sanitizeRemoteCommand({ type: "select", index: 3 }, 3), null);
  assert.equal(sanitizeRemoteCommand({ type: "select", index: 1.5 }, 3), null);
  assert.deepEqual(sanitizeRemoteCommand({ type: "timer", action: "reset" }, 3), { type: "timer", action: "reset" });
  assert.equal(sanitizeRemoteCommand({ type: "timer", action: "apagar" }, 3), null);
  assert.equal(sanitizeRemoteCommand({ type: "eval" }, 3), null);
  assert.equal(sanitizeRemoteCommand("next", 3), null);
});
