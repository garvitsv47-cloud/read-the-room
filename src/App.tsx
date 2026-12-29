import { CSSProperties, FormEvent, useEffect, useState } from "react";
import { io } from "socket.io-client";
import QRCode from "qrcode";
import type { View } from "../server/room";

const socket = io();
const KEY = "rtr-seat";

type Reply = { ok: boolean; error?: string; code?: string; token?: string };

export default function App() {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [online, setOnline] = useState(socket.connected);

  function send(event: string, data: object = {}) {
    setError("");
    socket.emit(event, data, (r: Reply) => {
      if (!r.ok) setError(r.error ?? "Something went wrong.");
      else if (r.token) sessionStorage.setItem(KEY, JSON.stringify({ code: r.code, token: r.token }));
    });
  }

  useEffect(() => {
    const connect = () => {
      setOnline(true);
      const saved = sessionStorage.getItem(KEY);
      if (!saved) return;
      socket.emit("resume", JSON.parse(saved), (r: Reply) => {
        if (!r.ok) { sessionStorage.removeItem(KEY); setView(null); setError(r.error ?? ""); }
      });
    };
    const drop = () => setOnline(false);
    socket.on("connect", connect).on("disconnect", drop).on("state", setView);
    if (socket.connected) connect();
    return () => { socket.off("connect", connect).off("disconnect", drop).off("state", setView); };
  }, []);

  return (
    <main>
      {!online && <p className="banner">Reconnecting…</p>}
      {view ? <Game v={view} send={send} /> : <Join send={send} />}
      {error && <p className="error" role="alert">{error}</p>}
    </main>
  );
}

type Send = (event: string, data?: object) => void;

const initial = (name: string) => [...name][0]?.toUpperCase() ?? "?";

function Avatar({ name }: { name: string }) {
  // Same name, same colour, on every phone.
  const hue = [...name].reduce((n, c) => (n * 31 + c.codePointAt(0)!) % 360, 7);
  return <span className="avatar" style={{ "--hue": hue } as CSSProperties} aria-hidden="true">{initial(name)}</span>;
}

const PARTY = ["#ffd23f", "#ff5d8f", "#4de1c1", "#7aa8ff", "#c78bff"];

function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: 40 }, (_, i) => (
        <i key={i} style={{ left: `${(i * 37) % 100}%`, background: PARTY[i % PARTY.length],
          animationDelay: `${(i % 10) * 0.12}s`, animationDuration: `${2 + (i % 5) * 0.3}s` }} />
      ))}
    </div>
  );
}

function Join({ send }: { send: Send }) {
  const linked = (new URLSearchParams(location.search).get("room") ?? "").toUpperCase();
  const [name, setName] = useState("");
  const [code, setCode] = useState(linked);
  const [joining, setJoining] = useState(!!linked);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send(joining ? "join" : "create", { name, code });
  };
  return (
    <>
      <div className="hero">
        <div className="logo bounce" aria-hidden="true">🥳</div>
        <h1 className="title">Read the Room</h1>
        <p className="muted">How well do you know your colleagues?</p>
      </div>
      <ol className="steps">
        <li><b>1</b>Answer yes or no</li>
        <li><b>2</b>Guess how many said yes</li>
        <li><b>3</b>Closest guess wins</li>
      </ol>
      <form className="card" onSubmit={submit}>
        <div className="tabs">
          <button type="button" aria-pressed={!joining} onClick={() => setJoining(false)}>Host</button>
          <button type="button" aria-pressed={joining} onClick={() => setJoining(true)}>Join</button>
        </div>
        <label>Your name
          <input value={name} maxLength={16} required autoComplete="nickname" onChange={(e) => setName(e.target.value)} />
        </label>
        {joining && (
          <label>Room code
            <input className="code-input" value={code} maxLength={4} required autoCapitalize="characters" autoComplete="off"
              onChange={(e) => setCode(e.target.value.toUpperCase())} />
          </label>
        )}
        <button className="primary">{joining ? "Join game" : "Create room"}</button>
      </form>
    </>
  );
}

function Game({ v, send }: { v: View; send: Send }) {
  if (v.phase === "lobby") return <Lobby v={v} send={send} />;
  const header = (
    <header>
      <span className="pill">{v.tableCount > 1 ? `Stage ${v.stage} · Table ${v.tableNumber ?? "–"}` : v.stage > 1 ? "🏆 Final" : "Room " + v.code}</span>
      <span className="pill">Round {v.round}/{v.rounds}</span>
    </header>
  );
  if (v.phase === "finished") {
    return (
      <>
        <Confetti />
        <div className="hero pop">
          <div className="logo bounce" aria-hidden="true">🏆</div>
          <h1>{v.winner} wins!</h1>
        </div>
        {v.you.seated && <Board v={v} />}
        <Report v={v} />
        {v.you.isHost ? <button className="primary" onClick={() => send("reset")}>Play again</button>
          : <p className="muted">Waiting for the host to restart.</p>}
      </>
    );
  }
  if (!v.you.seated) {
    return <>{header}<div className="card"><h2>You're watching</h2><p>{v.question}</p><p className="muted">You'll be in the next game.</p></div></>;
  }
  if (v.phase === "stageEnd") {
    return <>{header}<Timer v={v} /><h2>{v.you.advancing ? "You're through! 🎉" : "Good game! Cheer on the finalists."}</h2><Board v={v} /></>;
  }
  if (v.phase === "reveal") {
    const yes = v.result?.yes ?? 0;
    const answered = v.result?.answered ?? 0;
    return (
      <>
        {v.you.pick?.guess === yes && <Confetti />}
        {header}
        <Timer v={v} />
        <div className="card pop">
          <p className="muted">{v.question}</p>
          <p className="huge">{yes}<small> of {answered}</small></p>
          <p>said yes</p>
          <div className="meter"><i style={{ width: `${answered ? (yes / answered) * 100 : 0}%` }} /></div>
          <p className={v.you.gained > 0 ? "verdict good" : "verdict"}>
            {!v.you.pick ? "You missed this one 😴"
              : `${v.you.pick.guess === yes ? "🎯 Spot on!" : v.you.gained > 0 ? "So close! 🔥" : "Plot twist! 😅"}${v.you.pick.double ? " ⚡ Double Down." : ""} You guessed ${v.you.pick.guess}: ${v.you.gained > 0 ? "+" : ""}${v.you.gained}`}
          </p>
        </div>
        <Board v={v} />
      </>
    );
  }
  return <>{header}<Timer v={v} /><Question key={`${v.stage}-${v.round}`} v={v} send={send} /></>;
}

function Question({ v, send }: { v: View; send: Send }) {
  const [answer, setAnswer] = useState<boolean | null>(null);
  const [guess, setGuess] = useState<number | null>(null);
  const [double, setDouble] = useState(false);
  if (v.you.locked) {
    return (
      <div className="card pop">
        <div className="logo bounce" aria-hidden="true">🤞</div>
        <h2>Locked in!</h2>
        <p className="muted">{v.lockedCount} of {v.seatedCount} players are done</p>
        <div className="meter"><i style={{ width: `${(v.lockedCount / v.seatedCount) * 100}%` }} /></div>
      </div>
    );
  }
  return (
    <>
      <h2 className="question">{v.question}</h2>
      <section className="card">
        <h3>Your answer</h3>
        <div className="row">
          {[true, false].map((a) => (
            <button key={String(a)} className="choice" aria-pressed={answer === a} onClick={() => setAnswer(a)}>
              <span aria-hidden="true">{a ? "👍" : "👎"}</span>{a ? "Yes" : "No"}
            </button>
          ))}
        </div>
        <p className="muted small">Only the total is ever shown.</p>
      </section>
      <section className="card">
        <h3>How many of {v.tableSize} will say yes?</h3>
        <div className="grid">
          {Array.from({ length: v.tableSize + 1 }, (_, n) => (
            <button key={n} aria-pressed={guess === n} onClick={() => setGuess(n)}>{n}</button>
          ))}
        </div>
      </section>
      <button className="double" aria-pressed={double} disabled={v.doubleUsed} onClick={() => setDouble(!double)}>
        {v.doubleUsed ? "⚡ Double Down used" : <>⚡ Double Down{double ? " is ON" : ""}<small>Exact: 200 points. Otherwise: −30. One use.</small></>}
      </button>
      <div className="dock">
        <button className="primary" disabled={answer === null || guess === null} onClick={() => send("submit", { answer, guess, double })}>
          {answer === null ? "Pick yes or no" : guess === null ? "Now pick a number" : "Lock it in"}
        </button>
      </div>
    </>
  );
}

function Lobby({ v, send }: { v: View; send: Send }) {
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}/?room=${v.code}`;
  useEffect(() => { QRCode.toDataURL(link, { margin: 1, width: 360 }).then(setQr); }, [link]);
  // The clipboard only works on https or localhost.
  const copy = () => navigator.clipboard.writeText(link).then(() => setCopied(true));
  return (
    <>
      <div className="card">
        <p className="muted">Room code</p>
        <h1 className="code">{v.code}</h1>
        {qr && <img className="qr" src={qr} alt={`QR code to join room ${v.code}`} />}
        {window.isSecureContext && <button className="ghost" onClick={copy}>{copied ? "Link copied ✓" : "Copy invite link"}</button>}
      </div>
      <h3>{v.total} {v.total === 1 ? "player" : "players"} in</h3>
      <ul className="chips">{v.board.map((p) => <li key={p.id} className="pop"><Avatar name={p.name} />{p.name}</li>)}</ul>
      <Suggest v={v} send={send} />
      <div className="dock">
        {v.you.isHost
          ? <button className="primary" disabled={v.total < 3} onClick={() => send("start")}>
              {v.total < 3 ? `Waiting for ${3 - v.total} more` : v.total > 8 ? "Start tournament" : "Start game"}
            </button>
          : <p className="muted">Waiting for the host to start…</p>}
      </div>
    </>
  );
}

function Suggest({ v, send }: { v: View; send: Send }) {
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send("suggest", { text });
  };
  return (
    <section className="card">
      <h3>✍️ Add your own question</h3>
      <form onSubmit={submit}>
        <input value={text} minLength={8} maxLength={90} required aria-label="Your yes or no question"
          placeholder="Would you…? Do you…?" onChange={(e) => setText(e.target.value)} />
        <button className="ghost">{v.mySuggestion ? "Replace my question" : "Send to host"}</button>
      </form>
      {v.mySuggestion && <p className="muted small">Sent: {v.mySuggestion}</p>}
      {v.you.isHost && v.suggestions.length > 0 && (
        <ul className="review">
          {v.suggestions.map((s) => (
            <li key={s.id}>
              <span>{s.text}</span>
              <button aria-pressed={s.approved} onClick={() => send("approve", { id: s.id, approved: !s.approved })}>
                {s.approved ? "Added ✓" : "Add"}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">{v.suggestionCount} sent, {v.approvedCount} added by the host.</p>
    </section>
  );
}

function Report({ v }: { v: View }) {
  if (!v.report?.divisive) return null;
  const { divisive, agreed, all } = v.report;
  return (
    <section className="card">
      <h2>📊 Room report</h2>
      <p className="muted">Split the room most</p>
      <p><b>{divisive.question}</b><br />{divisive.percent}% said yes</p>
      {agreed && <>
        <p className="muted">Everyone most agreed</p>
        <p><b>{agreed.question}</b><br />{agreed.percent}% said yes</p>
      </>}
      <details>
        <summary>All questions</summary>
        {all.map((r) => <p key={r.question} className="small">{r.question} <b>{r.percent}% yes</b></p>)}
      </details>
    </section>
  );
}

function Board({ v }: { v: View }) {
  return (
    <ol className="board">
      {v.board.map((p, i) => (
        <li key={p.id} className={p.id === v.you.id ? "me" : ""}>
          <span className="place">{["🥇", "🥈", "🥉"][i] ?? i + 1}</span>
          <Avatar name={p.name} />
          <span className="who">{p.name}{p.id === v.you.id ? " (you)" : ""}{p.connected ? "" : " · away"}</span>
          <b>{p.score}</b>
        </li>
      ))}
    </ol>
  );
}

function Timer({ v }: { v: View }) {
  const [left, setLeft] = useState(v.msLeft);
  useEffect(() => {
    // Count down from the server's remaining time, so phone clocks don't matter.
    const end = Date.now() + v.msLeft;
    const tick = () => setLeft(Math.max(0, end - Date.now()));
    tick();
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [v]);
  const low = v.phase === "question" && left <= 5000;
  return (
    <div className={low ? "timer low" : "timer"}>
      <div className="meter"><i style={{ width: `${v.msTotal ? (left / v.msTotal) * 100 : 0}%` }} /></div>
      <span aria-label="seconds left">{Math.ceil(left / 1000)}s</span>
    </div>
  );
}
