import { test } from "node:test";
import assert from "node:assert/strict";
import { points, splitTables } from "../server/rules";
import { Room } from "../server/room";

test("scoring", () => {
  assert.deepEqual([0, 1, 2, 3].map((d) => points(3 + d, 3)), [100, 60, 30, 0]);
});

test("tables stay between 4 and 8 once the office is split", () => {
  for (let n = 9; n <= 200; n++) {
    const sizes = splitTables(Array.from({ length: n }, (_, i) => i)).map((t) => t.length);
    assert.ok(Math.min(...sizes) >= 4 && Math.max(...sizes) <= 8, `n=${n}`);
  }
});

test("duplicate names, host handover and resume", () => {
  const room = new Room("TEST", { question: 1000, reveal: 1000, stageEnd: 1000 }, () => {});
  const a = room.join("Asha");
  const b = room.join("asha");
  const c = room.join("Ben");
  assert.equal(b.name, "asha 2");
  room.start(a.id);
  room.disconnect(a.id);
  assert.equal(room.hostId, b.id);
  assert.equal(room.resume(a.token)?.id, a.id);
  assert.throws(() => room.submit(c.id, true, 99));
  room.destroy();
});

test("refreshing in the lobby keeps your seat", () => {
  const room = new Room("LOBY", { question: 1000, reveal: 1000, stageEnd: 1000 }, () => {});
  const a = room.join("Asha");
  room.disconnect(a.id);
  assert.equal(room.view(a.id).board.length, 0);
  assert.equal(room.resume(a.token)?.id, a.id);
  room.destroy();
});

test("starting the game notifies players", () => {
  let updates = 0;
  const room = new Room("STRT", { question: 1000, reveal: 1000, stageEnd: 1000 }, () => updates++);
  const host = room.join("A");
  room.join("B");
  room.join("C");
  updates = 0;
  room.start(host.id);
  assert.ok(updates > 0);
  room.destroy();
});

function threePlayers() {
  const room = new Room("FEAT", { question: 1000, reveal: 1000, stageEnd: 1000 }, () => {});
  const [a, b, c] = ["A", "B", "C"].map((n) => room.join(n));
  return { room, a, b, c };
}

test("only the host approves questions, and approved ones are asked first", () => {
  const { room, a, b } = threePlayers();
  room.suggest(b.id, "Would you wear pyjamas to work");
  assert.equal(room.view(b.id).suggestions.length, 0);
  const [s] = room.view(a.id).suggestions;
  assert.throws(() => room.approve(b.id, s.id, true));
  room.approve(a.id, s.id, true);
  room.start(a.id);
  assert.equal(room.view(a.id).question, "Would you wear pyjamas to work?");
  room.destroy();
});

test("double down pays 200 or costs 30, and the report counts answers", () => {
  const { room, a, b, c } = threePlayers();
  room.start(a.id);
  room.submit(a.id, true, 2, true);
  room.submit(b.id, true, 0, true);
  room.submit(c.id, false, 2);
  assert.equal(room.view(a.id).you.gained, 200);
  assert.equal(room.view(b.id).you.gained, -30);
  assert.equal(room.view(c.id).you.gained, 100);
  assert.equal(room.view(a.id).doubleUsed, true);
  room.destroy();
});
