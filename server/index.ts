import express from "express";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { Server, Socket } from "socket.io";
import { Room, Timing } from "./room";

const seconds = (name: string, fallback: number) => Number(process.env[name] ?? fallback) * 1000;
const timing: Timing = {
  question: seconds("QUESTION_SECONDS", 25),
  reveal: seconds("REVEAL_SECONDS", 8),
  stageEnd: seconds("STAGE_SECONDS", 10),
};

const app = express();
const dist = fileURLToPath(new URL("../dist", import.meta.url));
app.use(express.static(dist));
app.get("/health", (_req, res) => { res.send("ok"); });

const http = createServer(app);
const io = new Server(http, { maxHttpBufferSize: 4096 });

const rooms = new Map<string, Room>();
const seats = new Map<string, { room: Room; playerId: string }>(); // socket id -> seat
const pending = new Set<Room>();

/** Batch updates so 100 quick answers don't become 10,000 messages. */
function queueBroadcast(room: Room) {
  if (pending.has(room)) return;
  pending.add(room);
  setTimeout(() => {
    pending.delete(room);
    for (const [socketId, seat] of seats) {
      if (seat.room === room) io.to(socketId).emit("state", room.view(seat.playerId));
    }
  }, 60);
}

function newRoom(): Room {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  let code: string;
  do code = Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join("");
  while (rooms.has(code));
  const room: Room = new Room(code, timing, () => queueBroadcast(room));
  rooms.set(code, room);
  return room;
}

function findRoom(code: unknown): Room {
  const room = rooms.get(String(code ?? "").toUpperCase());
  if (!room) throw new Error("Room not found. Check the code.");
  return room;
}

function leave(socket: Socket) {
  const seat = seats.get(socket.id);
  if (!seat) return;
  seats.delete(socket.id);
  // Keep the player online if another tab or a newer connection still holds the seat.
  const stillHeld = [...seats.values()].some((s) => s.playerId === seat.playerId);
  if (!stillHeld) seat.room.disconnect(seat.playerId);
}

io.on("connection", (socket) => {
  const on = (event: string, handler: (data: any) => object | void) => {
    socket.on(event, (data: unknown, ack: unknown) => {
      const reply = typeof ack === "function" ? ack : () => {};
      try { reply({ ok: true, ...handler(data ?? {}) }); }
      catch (e) { reply({ ok: false, error: e instanceof Error ? e.message : "Something went wrong." }); }
    });
  };

  const sit = (room: Room, player: { id: string; token: string }) => {
    seats.set(socket.id, { room, playerId: player.id });
    queueBroadcast(room);
    return { code: room.code, token: player.token };
  };
  const seat = () => {
    const s = seats.get(socket.id);
    if (!s) throw new Error("Join a room first.");
    return s;
  };

  on("create", ({ name }) => {
    leave(socket);
    const room = newRoom();
    try { return sit(room, room.join(String(name ?? ""))); }
    catch (e) { rooms.delete(room.code); throw e; }
  });
  on("join", ({ code, name }) => {
    leave(socket);
    const room = findRoom(code);
    return sit(room, room.join(String(name ?? "")));
  });
  on("resume", ({ code, token }) => {
    const room = findRoom(code);
    const player = room.resume(String(token));
    if (!player) throw new Error("Your seat has expired. Join again.");
    return sit(room, player);
  });
  on("start", () => { const s = seat(); s.room.start(s.playerId); });
  on("reset", () => { const s = seat(); s.room.reset(s.playerId); });
  on("submit", ({ answer, guess, double }) => { const s = seat(); s.room.submit(s.playerId, answer, guess, double); });
  on("suggest", ({ text }) => { const s = seat(); s.room.suggest(s.playerId, text); });
  on("approve", ({ id, approved }) => { const s = seat(); s.room.approve(s.playerId, id, approved); });

  socket.on("disconnect", () => leave(socket));
});

setInterval(() => {
  for (const [code, room] of rooms) {
    const empty = ![...seats.values()].some((s) => s.room === room);
    if (empty && Date.now() - room.touched > 30 * 60_000) { room.destroy(); rooms.delete(code); }
  }
}, 60_000);

const port = Number(process.env.PORT ?? 3000);
http.listen(port, () => console.log(`Read the Room on http://localhost:${port}`));
