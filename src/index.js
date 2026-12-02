import { DurableObject } from "cloudflare:workers";

// Um único "clube" guardado num Durable Object (SQLite, plano gratuito).
// O resultado e as cédulas só saem do servidor quando todos tiverem votado.

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
const fail = (msg, status = 400) => json({ error: msg }, status);

async function hash(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const randomId = (n = 8) => {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return [...bytes].map((b) => abc[b % abc.length]).join("");
};
const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

const EMPTY = { admin: null, salt: null, round: 1, blockOwn: false, members: [], votes: {}, pins: {}, fails: {} };
const MAX_FAILS = 5;
const LOCK_MS = 10 * 60 * 1000;

export class Club extends DurableObject {
  async load() {
    return { ...EMPTY, ...((await this.ctx.storage.get("club")) || {}) };
  }
  async save(s) {
    await this.ctx.storage.put("club", s);
  }

  view(s) {
    const ids = s.members.map((m) => m.id);
    const voted = ids.filter((id) => s.votes[id]);
    const done = ids.length > 0 && voted.length === ids.length;
    return {
      configured: !!s.admin,
      round: s.round,
      blockOwn: s.blockOwn,
      members: s.members,
      voted,
      hasPin: ids.filter((id) => s.pins[id]),
      done,
      ballots: done ? s.votes : null,
    };
  }

  parseMembers(list, old = []) {
    if (!Array.isArray(list)) return null;
    const out = [];
    for (const m of list.slice(0, 30)) {
      const name = clean(m?.name, 40);
      const book = clean(m?.book, 120);
      if (!name) continue;
      const keep = old.find((o) => o.id === m?.id);
      out.push({ id: keep ? keep.id : randomId(6), name, book });
    }
    return out;
  }

  async checkAdmin(s, code) {
    return !!s.admin && (await hash(s.salt + "admin:" + clean(code, 40).toLowerCase())) === s.admin;
  }

  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api/, "");
    const s = await this.load();

    if (req.method === "GET" && path === "/state") return json(this.view(s));
    if (req.method !== "POST") return fail("Rota não encontrada", 404);

    let body;
    try {
      body = await req.json();
    } catch {
      return fail("Pedido inválido");
    }

    if (path === "/setup") {
      if (s.admin) return fail("O clube já foi configurado", 409);
      const members = this.parseMembers(body.members);
      if (!members || members.length < 2) return fail("Cadastre pelo menos duas pessoas");
      if (members.filter((m) => m.book).length < 3) return fail("Cadastre pelo menos três livros");
      const code = randomId(8);
      const next = { ...EMPTY, salt: randomId(16), members, blockOwn: !!body.blockOwn };
      next.admin = await hash(next.salt + "admin:" + code);
      await this.save(next);
      return json({ ok: true, adminCode: code, state: this.view(next) });
    }

    if (path === "/vote") {
      const view = this.view(s);
      if (view.done) return fail("A votação já terminou", 409);
      const member = s.members.find((m) => m.id === body.member);
      if (!member) return fail("Escolha seu nome");
      const pin = clean(body.pin, 12);
      if (!/^\d{4,8}$/.test(pin)) return fail("O PIN precisa ter de 4 a 8 números");

      const lock = s.fails[member.id];
      if (lock && lock.n >= MAX_FAILS && Date.now() - lock.at < LOCK_MS)
        return fail("Muitas tentativas erradas. Espere 10 minutos ou peça ao organizador para liberar seu PIN", 429);

      const pinHash = await hash(s.salt + member.id + ":" + pin);
      if (s.pins[member.id] && s.pins[member.id] !== pinHash) {
        const n = lock && Date.now() - lock.at < LOCK_MS ? lock.n + 1 : 1;
        s.fails[member.id] = { n, at: Date.now() };
        await this.save(s);
        return fail("PIN incorreto", 403);
      }

      const picks = Array.isArray(body.picks) ? body.picks.slice(0, 3) : [];
      const valid = (id) => s.members.some((m) => m.id === id && m.book);
      if (picks.length !== 3 || !picks.every(valid)) return fail("Escolha os três livros");
      if (new Set(picks).size !== 3) return fail("Cada livro só pode aparecer uma vez");
      if (s.blockOwn && picks.includes(member.id)) return fail("Não vale votar no próprio livro");

      s.pins[member.id] = pinHash;
      s.votes[member.id] = picks;
      delete s.fails[member.id];
      await this.save(s);
      return json({ ok: true, state: this.view(s) });
    }

    if (path === "/admin") {
      if (!(await this.checkAdmin(s, body.code))) return fail("Código do organizador incorreto", 403);
      const action = body.action;
      if (action === "check") return json({ ok: true, state: this.view(s) });
      if (action === "reset") {
        s.votes = {};
        s.fails = {};
        s.round += 1;
      } else if (action === "unlock") {
        if (!s.members.some((m) => m.id === body.member)) return fail("Pessoa não encontrada");
        delete s.pins[body.member];
        delete s.fails[body.member];
      } else if (action === "members") {
        const members = this.parseMembers(body.members, s.members);
        if (!members || members.length < 2) return fail("Cadastre pelo menos duas pessoas");
        if (members.filter((m) => m.book).length < 3) return fail("Cadastre pelo menos três livros");
        const ids = new Set(members.map((m) => m.id));
        for (const id of Object.keys(s.pins)) if (!ids.has(id)) delete s.pins[id];
        s.members = members;
        s.blockOwn = !!body.blockOwn;
        s.votes = {};
        s.fails = {};
        s.round += 1;
      } else return fail("Ação desconhecida");
      await this.save(s);
      return json({ ok: true, state: this.view(s) });
    }

    return fail("Rota não encontrada", 404);
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/")) {
      const stub = env.CLUB.get(env.CLUB.idFromName("clube"));
      return stub.fetch(req);
    }
    return env.ASSETS.fetch(req);
  },
};
