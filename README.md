# Read the Room

Answer a light yes/no question, then guess how many at your table said yes.
Exact guess: 100 points. Off by one: 60. Off by two: 30.

## Run it (Node 20 or newer)

    npm install
    npm run dev                 # open http://localhost:5173
    npm test
    npm run build && npm start  # production, http://localhost:3000
    npm run bots -- 100         # load test, with the production server running

## How it works

- 3 to 8 players: one table, 7 rounds.
- 9 or more: tables of 4 to 8 play 5 rounds; the best players advance until a final of 7 rounds.
- The server owns timers and scores. Phones only send one answer per round.
- Individual answers are never sent to other players, only the totals.
- A refresh or dropped connection rejoins the same seat.

## Current limits

- Rooms live in memory, so a server restart ends running games.
- One server only, and at most 200 players per room.
- No rate limiting on room creation or joining.
