// Load test: npm run bots -- 100 http://localhost:3000
import { io, Socket } from "socket.io-client";

const total = Number(process.argv[2] ?? 100);
const url = process.argv[3] ?? "http://localhost:3000";
const began = Date.now();

function ask(s: Socket, event: string, data: object = {}) {
  return new Promise<any>((resolve, reject) =>
    s.timeout(10_000).emit(event, data, (err: Error | null, r: any) =>
      err || !r.ok ? reject(err ?? new Error(r.error)) : resolve(r)));
}

let errors = 0;
let done = 0;
let code = "";
const stages = new Set<number>();

async function bot(i: number) {
  const s = io(url, { transports: ["websocket"] });
  let answered = "";
  let finished = false;
  s.on("state", (v) => {
    stages.add(v.stage);
    const key = `${v.stage}-${v.round}`;
    if (v.phase === "question" && v.you.seated && !v.you.locked && answered !== key) {
      answered = key;
      setTimeout(() => ask(s, "submit", {
        answer: Math.random() < 0.5,
        guess: Math.floor(Math.random() * (v.tableSize + 1)),
        double: !v.doubleUsed && Math.random() < 0.2,
      }).catch(() => errors++), Math.random() * 500);
    }
    if (v.phase === "finished" && !finished) {
      finished = true;
      if (++done === total) {
        console.log({ players: total, finished: done, stages: stages.size - (stages.has(0) ? 1 : 0),
          errors, seconds: (Date.now() - began) / 1000 });
        process.exit(errors ? 1 : 0);
      }
    }
  });
  const r = await ask(s, i === 0 ? "create" : "join", { name: `Bot ${i}`, code });
  if (i === 0) code = r.code;
  return s;
}

const host = await bot(0);
await Promise.all(Array.from({ length: total - 1 }, (_, i) => bot(i + 1)));
await ask(host, "start");
setTimeout(() => { console.error(`Timed out: ${done}/${total} finished`); process.exit(1); }, 300_000);
