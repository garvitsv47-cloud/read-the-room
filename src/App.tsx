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
        {v.you.gained === 100 && <Confetti />}
        {header}
        <Timer v={v} />
        <div className="card pop">
          <p className="muted">{v.question}</p>
          <p className="huge">{yes}<small> of {answered}</small></p>
          <p>said yes</p>
          <div className="meter"><i style={{ width: `${answered ? (yes / answered) * 100 : 0}%` }} /></div>
          <p className={v.you.gained ? "verdict good" : "verdict"}>
            {!v.you.pick ? "You missed this one 😴"
              : `${v.you.gained === 100 ? "🎯 Spot on!" : v.you.gained ? "So close! 🔥" : "Plot twist! 😅"} You guessed ${v.you.pick.guess}: +${v.you.gained}`}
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
      <div className="dock">
        <button className="primary" disabled={answer === null || guess === null} onClick={() => send("submit", { answer, guess })}>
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
