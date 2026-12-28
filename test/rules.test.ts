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
