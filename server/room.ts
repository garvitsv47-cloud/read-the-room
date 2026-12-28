// One room = one game. The server owns all state and timers.
import { randomUUID } from "node:crypto";
import { QUESTIONS } from "./questions";
import {
  MAX_PLAYERS, MIN_PLAYERS, Standing, advancersPerTable,
  points, rank, shuffle, splitTables,
} from "./rules";

export type Phase = "lobby" | "question" | "reveal" | "stageEnd" | "finished";

export interface Timing { question: number; reveal: number; stageEnd: number }

interface Player extends Standing {
  token: string;
  name: string;
  connected: boolean;
  table: number | null; // null = waiting or knocked out
  pick?: { answer: boolean; guess: number };
  gained: number;
}

export class Room {
  phase: Phase = "lobby";
  players = new Map<string, Player>();
  hostId = "";
  touched = Date.now();
  private tables: string[][] = [];
  private stage = 0;
  private round = 0;
  private rounds = 0;
  private deck: string[] = [];
  private results: { yes: number; answered: number }[] = [];
  private advancing = new Set<string>();
  private deadline = 0;
  private duration = 0;
  private startedAt = 0;
  private timer?: NodeJS.Timeout;
  private joined = 0;

  constructor(
    readonly code: string,
    private readonly timing: Timing,
    private readonly onChange: () => void,
  ) {}

  join(rawName: string): Player {
    if (this.players.size >= MAX_PLAYERS) throw new Error("This room is full.");
    const base = rawName.replace(/\s+/g, " ").trim().slice(0, 16);
    if (!base) throw new Error("Enter your name.");
    const taken = new Set([...this.players.values()].map((p) => p.name.toLowerCase()));
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}`;
    const player: Player = {
      id: randomUUID(), token: randomUUID(), name, connected: true, table: null,
      score: 0, exact: 0, error: 0, timeMs: 0, order: this.joined++, gained: 0,
    };
    this.players.set(player.id, player);
    if (!this.hostId) this.hostId = player.id;
    this.changed();
    return player;
  }

  resume(token: string): Player | undefined {
    const player = [...this.players.values()].find((p) => p.token === token);
    if (player) {
      player.connected = true;
      if (!this.players.get(this.hostId)?.connected) this.hostId = player.id;
      this.changed();
    }
    return player;
  }

  disconnect(id: string) {
    const player = this.players.get(id);
    if (!player) return;
    player.connected = false;
    if (this.hostId === id) {
      this.hostId = [...this.players.values()].find((p) => p.connected)?.id ?? "";
    }
    this.changed();
    this.endRoundIfDone();
  }

  start(id: string) {
    this.requireHost(id);
    if (this.phase !== "lobby") throw new Error("The game has already started.");
    const ready = this.connected();
    if (ready.length < MIN_PLAYERS) throw new Error(`Need at least ${MIN_PLAYERS} players.`);
    this.deck = shuffle(QUESTIONS);
    this.stage = 0;
    this.beginStage(shuffle(ready.map((p) => p.id)));
  }

  reset(id: string) {
    this.requireHost(id);
    if (this.phase !== "finished") throw new Error("The game is still running.");
    clearTimeout(this.timer);
    for (const p of [...this.players.values()]) {
      if (!p.connected) this.players.delete(p.id);
      else Object.assign(p, { table: null, score: 0, exact: 0, error: 0, timeMs: 0, gained: 0, pick: undefined });
    }
    this.phase = "lobby";
    this.changed();
  }

  submit(id: string, answer: unknown, guess: unknown) {
    const p = this.players.get(id);
    if (this.phase !== "question" || !p || p.table === null) throw new Error("Not your round.");
    if (p.pick) throw new Error("Already locked in.");
    const size = this.tables[p.table].length;
    if (typeof answer !== "boolean" || !Number.isInteger(guess) || (guess as number) < 0 || (guess as number) > size) {
      throw new Error("Invalid answer.");
    }
    p.pick = { answer, guess: guess as number };
    p.timeMs += Date.now() - this.startedAt;
    this.changed();
    this.endRoundIfDone();
  }

  destroy() { clearTimeout(this.timer); }

  private requireHost(id: string) {
    if (id !== this.hostId) throw new Error("Only the host can do that.");
  }

  private connected() {
    return [...this.players.values()].filter((p) => p.connected);
  }

  private beginStage(ids: string[]) {
    this.stage++;
    this.tables = splitTables(ids);
    this.rounds = this.tables.length === 1 ? 7 : 5;
    this.round = 0;
    for (const p of this.players.values()) {
      Object.assign(p, { table: null, score: 0, exact: 0, error: 0, timeMs: 0 });
    }
    this.tables.forEach((t, i) => t.forEach((id) => (this.players.get(id)!.table = i)));
    this.beginRound();
  }

  private beginRound() {
    this.round++;
    for (const p of this.players.values()) { p.pick = undefined; p.gained = 0; }
    if (!this.deck.length) this.deck = shuffle(QUESTIONS);
    this.question = this.deck.pop()!;
    this.phase = "question";
    this.startedAt = Date.now();
    this.schedule(this.timing.question, () => this.reveal());
    this.changed();
  }

  private question = "";

  private endRoundIfDone() {
    if (this.phase !== "question") return;
    const waiting = this.connected().filter((p) => p.table !== null && !p.pick);
    if (waiting.length === 0) this.reveal();
  }

  private reveal() {
    if (this.phase !== "question") return;
    this.results = this.tables.map((ids) => {
      const members = ids.map((id) => this.players.get(id)!);
      const picks = members.filter((p) => p.pick);
      const yes = picks.filter((p) => p.pick!.answer).length;
      for (const p of members) {
        if (!p.pick) { p.error += ids.length; p.timeMs += this.timing.question; continue; }
        p.gained = points(p.pick.guess, yes);
        p.score += p.gained;
        p.error += Math.abs(p.pick.guess - yes);
        if (p.pick.guess === yes) p.exact++;
      }
      return { yes, answered: picks.length };
    });
    this.phase = "reveal";
    this.schedule(this.timing.reveal, () => this.afterReveal());
    this.changed();
  }

  private afterReveal() {
    if (this.round < this.rounds) return this.beginRound(), this.changed();
    if (this.tables.length === 1) { this.phase = "finished"; return this.changed(); }
    const take = advancersPerTable(this.tables.length);
    this.advancing = new Set(
      this.tables.flatMap((ids) =>
        rank(ids.map((id) => this.players.get(id)!)).filter((p) => p.connected).slice(0, take).map((p) => p.id),
      ),
    );
    if (this.advancing.size < 2) { this.phase = "finished"; return this.changed(); }
    this.phase = "stageEnd";
    this.schedule(this.timing.stageEnd, () => {
      this.beginStage(shuffle([...this.advancing]));
      this.changed();
    });
    this.changed();
  }

  private schedule(ms: number, fn: () => void) {
    clearTimeout(this.timer);
    this.deadline = Date.now() + ms;
    this.duration = ms;
    this.timer = setTimeout(fn, ms);
  }

  private changed() {
    this.touched = Date.now();
    this.onChange();
  }

  /** What one player is allowed to see. Other people's answers are never sent. */
  view(id: string) {
    const me = this.players.get(id);
    const table = me?.table ?? null;
    const members = table === null
      ? [...this.players.values()]
      : this.tables[table].map((pid) => this.players.get(pid)!);
    const playing = this.phase !== "lobby";
    const seated = [...this.players.values()].filter((p) => p.table !== null);
    return {
      code: this.code,
      phase: this.phase,
      you: { id, name: me?.name ?? "", isHost: id === this.hostId, seated: table !== null,
        locked: !!me?.pick, pick: me?.pick ?? null, gained: me?.gained ?? 0,
        advancing: this.advancing.has(id) },
      total: this.connected().length,
      stage: this.stage,
      isFinal: this.tables.length === 1,
      tableNumber: table === null ? null : table + 1,
      tableCount: this.tables.length,
      tableSize: table === null ? 0 : this.tables[table].length,
      round: this.round,
      rounds: this.rounds,
      question: playing ? this.question : "",
      msLeft: ["question", "reveal", "stageEnd"].includes(this.phase) ? Math.max(0, this.deadline - Date.now()) : 0,
      msTotal: this.duration,
      lockedCount: seated.filter((p) => p.pick).length,
      seatedCount: seated.length,
      result: this.phase === "reveal" && table !== null ? this.results[table] : null,
      winner: this.phase === "finished" ? rank(seated)[0]?.name ?? "" : "",
      board: rank(members.filter((p) => playing || p.connected)).map((p) => ({ id: p.id, name: p.name, score: p.score, connected: p.connected })),
    };
  }
}

export type View = ReturnType<Room["view"]>;
