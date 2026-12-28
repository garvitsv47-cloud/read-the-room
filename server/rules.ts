// Pure game rules: no sockets, no timers, easy to test.
export const MIN_PLAYERS = 3;
export const MAX_TABLE = 8;
export const MAX_PLAYERS = 200;

export function points(guess: number, actual: number): number {
  return [100, 60, 30][Math.abs(guess - actual)] ?? 0;
}

/** Split ids into the fewest tables of at most MAX_TABLE, sizes differing by at most 1. */
export function splitTables<T>(ids: T[]): T[][] {
  const count = Math.max(1, Math.ceil(ids.length / MAX_TABLE));
  const tables: T[][] = Array.from({ length: count }, () => []);
  ids.forEach((id, i) => tables[i % count].push(id));
  return tables;
}

export function advancersPerTable(tableCount: number): number {
  if (tableCount === 2) return 3;
  if (tableCount === 3) return 2;
  return 1;
}

export interface Standing {
  id: string;
  score: number;
  exact: number;
  error: number;
  timeMs: number;
  order: number;
}

/** Best first: score, exact guesses, smaller total miss, faster, then join order. */
export function rank<T extends Standing>(players: T[]): T[] {
  return [...players].sort(
    (a, b) =>
      b.score - a.score ||
      b.exact - a.exact ||
      a.error - b.error ||
      a.timeMs - b.timeMs ||
      a.order - b.order,
  );
}

export function shuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
