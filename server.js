// The Price Is Right: live classroom game.
// No dependencies: Node's built-in http server + Server-Sent Events for live updates.
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const QRCode = require("./lib/qrcode");
const QRErrorCorrectLevel = require("./lib/qrcode/QRErrorCorrectLevel");

const PORT = process.env.PORT || 3000;
const HOST_PIN = (process.env.HOST_PIN || String(crypto.randomInt(1000, 10000))).trim();
const GAME = JSON.parse(fs.readFileSync(path.join(__dirname, "questions.json"), "utf8"));
const QS = GAME.questions;
const MAX_PLAYERS = 250;

// ---------------- game state (in memory; resets when the server restarts) ----------------
let state;
function freshState() {
  return {
    phase: "lobby",          // lobby | open | locked | revealed | final
    q: -1,                   // current question index
    players: new Map(),      // id -> { name, score, joinedAt }
    answers: QS.map(() => new Map()), // per question: id -> { value, at }
    results: QS.map(() => null),      // per question once revealed: { winners:[ids], points }
  };
}
state = freshState();

// ---------------- helpers ----------------
const money = (n) => "$" + Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function parseMoney(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const s = v.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n < 1e9 ? Math.round(n * 100) / 100 : null;
}
function cleanName(raw) {
  let n = String(raw || "").replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 20);
  return n;
}
function uniqueName(n) {
  const taken = new Set([...state.players.values()].map((p) => p.name.toLowerCase()));
  if (!taken.has(n.toLowerCase())) return n;
  for (let i = 2; i < 999; i++) if (!taken.has(`${n} ${i}`.toLowerCase())) return `${n} ${i}`;
  return n + " " + crypto.randomInt(1000, 9999);
}

function score(qi) {
  const q = QS[qi], ans = state.answers[qi];
  const winners = [];
  if (q.type === "guess") {
    let best = -1;
    for (const [, a] of ans) if (a.value <= q.answer && a.value > best) best = a.value;
    if (best >= 0) for (const [id, a] of ans) if (a.value === best) winners.push(id);
  } else if (q.type === "choice") {
    for (const [id, a] of ans) if (a.value === q.answer) winners.push(id);
  } else if (q.type === "exact") {
    for (const [id, a] of ans) if (Math.abs(a.value - q.answer) < 0.005) winners.push(id);
  }
  return { winners, points: q.points };
}
function applyResult(qi) {
  if (state.results[qi]) return;
  const r = score(qi);
  for (const id of r.winners) { const p = state.players.get(id); if (p) p.score += r.points; }
  state.results[qi] = r;
}
function undoResult(qi) {
  const r = state.results[qi];
  if (!r) return;
  for (const id of r.winners) { const p = state.players.get(id); if (p) p.score -= r.points; }
  state.results[qi] = null;
}
function leaderboard() {
  return [...state.players.entries()].map(([id, p]) => ({ id, name: p.name, score: p.score }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

// What everyone may see about a question (answers hidden until revealed)
function publicQuestion(qi, revealed) {
  const q = QS[qi];
  if (!q) return null;
  const out = { index: qi, total: QS.length, type: q.type, round: q.round, points: q.points, emoji: q.emoji,
    title: q.title, detail: q.detail, prompt: q.prompt, price: q.price, hint: q.hint };
  if (q.options) out.options = q.options.map((o) => ({ key: o.key, emoji: o.emoji, name: o.name, detail: o.detail, priceText: revealed ? o.priceText : undefined }));
  if (q.items) out.items = q.items.map((i) => ({ emoji: i.emoji, name: i.name, detail: i.detail, priceText: revealed ? i.priceText : undefined }));
  if (revealed) { out.answer = q.answer; out.answerText = q.answerText; out.explain = q.explain; out.source = q.source; }
  return out;
}
function fmtAnswer(q, v) { return q.type === "choice" ? v : money(v); }

function hostView() {
  const qi = state.q, q = QS[qi], revealed = state.phase === "revealed";
  const showValues = state.phase === "locked" || revealed;
  let answers = [];
  if (q) {
    const r = state.results[qi];
    const win = new Set(r ? r.winners : []);
    answers = [...state.answers[qi].entries()].map(([id, a]) => {
      const p = state.players.get(id);
      return { name: p ? p.name : "?", value: showValues ? fmtAnswer(q, a.value) : null, raw: showValues ? a.value : null,
        winner: revealed && win.has(id), over: revealed && q.type === "guess" && a.value > q.answer, at: a.at };
    });
    if (showValues) {
      if (q.type === "choice") answers.sort((a, b) => a.value.localeCompare(b.value) || a.at - b.at);
      else answers.sort((a, b) => a.raw - b.raw);
    } else answers.sort((a, b) => a.at - b.at);
  }
  return { role: "host", title: GAME.title, subtitle: GAME.subtitle, phase: state.phase, q: qi, total: QS.length,
    question: q ? publicQuestion(qi, revealed) : null, answers, answeredCount: q ? state.answers[qi].size : 0,
    players: leaderboard(), winnersCount: q && state.results[qi] ? state.results[qi].winners.length : 0,
    choiceCounts: q && q.type === "choice" && showValues ? ["A", "B"].map((k) => [...state.answers[qi].values()].filter((a) => a.value === k).length) : null };
}
function playerView(id) {
  const p = state.players.get(id);
  if (!p) return { role: "player", known: false };
  const qi = state.q, q = QS[qi], revealed = state.phase === "revealed";
  const lb = leaderboard();
  const v = { role: "player", known: true, name: p.name, score: p.score, rank: lb.findIndex((x) => x.id === id) + 1, playerCount: lb.length,
    phase: state.phase, title: GAME.title, question: q ? publicQuestion(qi, revealed) : null };
  if (q) {
    const a = state.answers[qi].get(id);
    v.myAnswer = a ? fmtAnswer(q, a.value) : null;
    if (revealed && state.results[qi]) v.won = state.results[qi].winners.includes(id);
    if (revealed && a && q.type === "guess") v.wentOver = a.value > q.answer;
  }
  return v;
}

// ---------------- live updates (Server-Sent Events) ----------------
const clients = new Set();
let pending = false;
function broadcast() {
  if (pending) return;
  pending = true;
  setTimeout(() => {   // coalesce bursts (30 students answering at once)
    pending = false;
    let hv = null;
    for (const c of clients) {
      const data = c.role === "host" ? (hv = hv || JSON.stringify(hostView())) : JSON.stringify(playerView(c.id));
      c.res.write(`data: ${data}\n\n`);
    }
  }, 120);
}
setInterval(() => { for (const c of clients) c.res.write(": ping\n\n"); }, 20000);

// ---------------- HTTP ----------------
function send(res, code, body, type = "application/json") {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve) => {
    let b = "";
    req.on("data", (c) => { b += c; if (b.length > 10000) req.destroy(); });
    req.on("end", () => { try { resolve(JSON.parse(b || "{}")); } catch { resolve({}); } });
  });
}
function baseUrl(req) {
  const proto = (req.headers["x-forwarded-proto"] || "http").split(",")[0].trim();
  return `${proto}://${req.headers.host}`;
}
function qrSvg(text) {
  const qr = new QRCode(-1, QRErrorCorrectLevel.M);
  qr.addData(text); qr.make();
  const n = qr.getModuleCount(), m = 4;
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + m},${r + m}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#24104A"/></svg>`;
}
const pin = (v) => typeof v === "string" && v.length === HOST_PIN.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(HOST_PIN));
const PAGES = { "/": "play.html", "/play": "play.html", "/host": "host.html" };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  try {
    if (req.method === "GET" && PAGES[p]) {
      return send(res, 200, fs.readFileSync(path.join(__dirname, "public", PAGES[p]), "utf8"), "text/html; charset=utf-8");
    }
    if (req.method === "GET" && p === "/qr.svg") return send(res, 200, qrSvg(baseUrl(req) + "/"), "image/svg+xml");
    if (req.method === "GET" && p === "/health") return send(res, 200, { ok: true });

    if (req.method === "GET" && p === "/events") {
      const role = url.searchParams.get("role");
      if (role === "host" && !pin(url.searchParams.get("pin") || "")) return send(res, 403, { error: "bad pin" });
      const id = url.searchParams.get("id") || "";
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" });
      const c = { res, role: role === "host" ? "host" : "player", id };
      clients.add(c);
      res.write(`retry: 2000\ndata: ${JSON.stringify(c.role === "host" ? hostView() : playerView(id))}\n\n`);
      req.on("close", () => clients.delete(c));
      return;
    }

    if (req.method === "POST" && p === "/api/join") {
      const b = await readBody(req);
      if (b.id && state.players.has(b.id)) return send(res, 200, { id: b.id, name: state.players.get(b.id).name });
      const name = cleanName(b.name);
      if (!name) return send(res, 400, { error: "Please type your name." });
      if (state.players.size >= MAX_PLAYERS) return send(res, 400, { error: "The game is full." });
      const id = crypto.randomBytes(12).toString("hex");
      const nm = uniqueName(name);
      state.players.set(id, { name: nm, score: 0, joinedAt: Date.now() });
      broadcast();
      return send(res, 200, { id, name: nm });
    }

    if (req.method === "POST" && p === "/api/answer") {
      const b = await readBody(req);
      const pl = state.players.get(b.id);
      if (!pl) return send(res, 400, { error: "Please join again." });
      if (state.phase !== "open") return send(res, 400, { error: "Answers are locked." });
      const q = QS[state.q];
      let value;
      if (q.type === "choice") { value = b.value === "A" || b.value === "B" ? b.value : null; }
      else value = parseMoney(b.value);
      if (value === null) return send(res, 400, { error: q.type === "choice" ? "Tap A or B." : "Type a dollar amount, like 4.10" });
      state.answers[state.q].set(b.id, { value, at: Date.now() });
      broadcast();
      return send(res, 200, { ok: true, value: fmtAnswer(q, value) });
    }

    if (req.method === "POST" && p === "/api/host") {
      const b = await readBody(req);
      if (!pin(String(b.pin || ""))) return send(res, 403, { error: "Wrong teacher PIN." });
      const a = b.action;
      if (a === "check") return send(res, 200, { ok: true });
      if (a === "start" || a === "next") {
        if (state.q >= QS.length - 1) state.phase = "final";
        else { state.q += 1; state.phase = "open"; }
      } else if (a === "back") {
        if (state.phase === "final") state.phase = "revealed";
        else if (state.q > 0) { state.q -= 1; state.phase = state.results[state.q] ? "revealed" : "open"; }
      } else if (a === "lock") { if (state.phase === "open") state.phase = "locked"; }
      else if (a === "unlock") { if (state.phase === "locked") state.phase = "open"; }
      else if (a === "reveal") { if (state.q >= 0) { applyResult(state.q); state.phase = "revealed"; } }
      else if (a === "unreveal") { if (state.phase === "revealed") { undoResult(state.q); state.phase = "locked"; } }
      else if (a === "final") { state.phase = "final"; }
      else if (a === "remove") {
        const hit = [...state.players.entries()].find(([, v]) => v.name === b.name);
        if (hit) { state.players.delete(hit[0]); state.answers.forEach((m) => m.delete(hit[0])); }
      }
      else if (a === "reset") { state = freshState(); }
      else return send(res, 400, { error: "unknown action" });
      broadcast();
      return send(res, 200, { ok: true });
    }
    send(res, 404, { error: "not found" });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: "server error" });
  }
});

server.listen(PORT, () => {
  console.log(`Price Is Right game running on port ${PORT}`);
  console.log(`Teacher screen: /host   Teacher PIN: ${process.env.HOST_PIN ? "(set by HOST_PIN)" : HOST_PIN}`);
});
