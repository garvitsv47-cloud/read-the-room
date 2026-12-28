# Read the Room

A phone-browser party game for colleagues. Answer a light yes/no question, then guess how many people at your table said yes.

**Play:** https://read-the-room-1.onrender.com/ (free hosting, so the first visit after a quiet spell can take about a minute)

## How to play

1. One person hosts. Others join by QR code or a 4-letter room code. You need at least 3 players.
2. Answer yes or no, and guess your table's "yes" count.
3. Exact guess: 100 points. Off by one: 60. Off by two: 30.
4. **Double Down** (once per stage): 200 for an exact guess, otherwise -30.
5. The game ends with a **Room report**: what split the room most, and what it agreed on.

## Choices I made

**Why this game.** A break is short and not everyone is a gamer. There is one rule to learn, no typing is needed to play, and nothing depends on fast reflexes or trivia knowledge. The results give people something to talk about.

**Work-safe by design.** Only totals are shown, never who answered what (a unanimous result does reveal it, so the questions are kept light). Players can suggest their own questions, but the host approves each one first.

**Tournament.** With 9 or more players, the room splits into tables of 4 to 8 that play 5 rounds in parallel. The best connected players advance until one final table plays 7 rounds. Small tables mean each person's answer still matters, and nobody waits for a turn.

**Server in charge.** Timers, scores and rules live on the server, so phones cannot drift apart or edit their score. Each phone receives only what its player is allowed to see.

**Tech.** React and TypeScript on the client, Node and Socket.IO on the server, deployed as one service. Game state is in memory: games last a few minutes, so a database would add work without much benefit at this size.

**When things go wrong.** A refresh or locked phone rejoins the same seat. If the host leaves, another player takes over. A round ends early once every connected player has answered. Late joiners watch and play the next game.

## Testing

- Automated tests for scoring, table splitting, host handover, reconnecting, question approval and Double Down.
- A script that plays a full tournament with 100 bot players.
- Played on real phones.

## Limits, and what I would do next

- A server restart ends running games. Next step: store rooms in Redis.
- One server and 200 players per room. More servers would need shared state.
- No rate limiting yet.
- Closing the browser tab loses your seat.
- A big-screen view for the host would suit office events.

## Run it locally

Needs Node 20 or newer.

    npm install
    npm run dev                 # http://localhost:5173
    npm test
    npm run build && npm start  # http://localhost:3000
    npm run bots -- 100         # load test, with the server running

I built this with help from AI tools.
