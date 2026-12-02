{
const COLORS = ['#2f56b0', '#c28a10', '#7a3b78', '#1d7f86', '#d9622b', '#4a5568', '#a23b5a'];
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  sget(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  sset(k, v) { try { sessionStorage.setItem(k, v); } catch {} },
};

let S = null;            // estado vindo do servidor
let mode = '';           // setup | vote | done
let sig = '';            // assinatura dos participantes, para saber quando redesenhar o formulário
let voter = store.get('clube-voter') || '';
let adminCode = store.sget('clube-admin') || '';
let adminOk = false;
let confirmReset = false;
let first = true;

const CFG = window.CLUBE_CONFIG || {};
const RPC = { '/state': 'clube_state', '/setup': 'clube_setup', '/vote': 'clube_vote', '/admin': 'clube_admin' };
const ARGS = {
  '/setup': (b) => ({ p_members: b.members, p_block_own: !!b.blockOwn }),
  '/vote': (b) => ({ p_member: b.member, p_pin: b.pin, p_picks: b.picks }),
  '/admin': (b) => ({ p_code: b.code, p_action: b.action, p_member: b.member ?? null, p_members: b.members ?? null, p_block_own: b.blockOwn ?? null }),
};

async function api(path, body) {
  if (!CFG.url || !CFG.key || CFG.url.includes('SEU-PROJETO')) throw new Error('Configure o endereço e a chave do Supabase em config.js');
  let res;
  try {
    res = await fetch(CFG.url.replace(/\/$/, '') + '/rest/v1/rpc/' + RPC[path], {
      method: 'POST',
      cache: 'no-store',
      headers: { apikey: CFG.key, 'content-type': 'application/json' },
      body: JSON.stringify(body ? ARGS[path](body) : {}),
    });
  } catch { throw new Error('Sem conexão com o servidor'); }
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok) throw new Error(data.message || 'Não consegui falar com o servidor');
  if (data && data.error) throw new Error(data.error);
  return data;
}

const mem = (id) => S.members.find((m) => m.id === id);
const books = () => S.members.filter((m) => m.book);
const color = (id) => COLORS[Math.max(0, S.members.findIndex((m) => m.id === id)) % COLORS.length];

function score() {
  const t = {};
  books().forEach((b) => (t[b.id] = { id: b.id, pts: 0, p: [0, 0, 0] }));
  Object.values(S.ballots || {}).forEach((v) => v.forEach((id, i) => { if (t[id]) { t[id].pts += 3 - i; t[id].p[i]++; } }));
  return Object.values(t).sort((a, b) => b.pts - a.pts || b.p[0] - a.p[0] || b.p[1] - a.p[1]);
}
const same = (a, b) => a.pts === b.pts && a.p[0] === b.p[0] && a.p[1] === b.p[1];

/* ---------- partes que atualizam a cada consulta ---------- */

function renderStatus() {
  if (mode === 'setup') { $('status').textContent = 'Cadastre quem participa e o livro que cada um sugeriu'; return; }
  const n = S.voted.length, tot = S.members.length;
  if (mode === 'done') {
    const r = score(), top = r.filter((x) => same(x, r[0]));
    const list = top.map((x) => '<b>' + esc(mem(x.id).book) + '</b>');
    const names = list.length > 1 ? list.slice(0, -1).join(', ') + ' e ' + list[list.length - 1] : list[0];
    $('status').innerHTML = top.length > 1 ? `Todos votaram · empate entre ${names}` : `Todos votaram · vence ${names} com ${r[0].pts} ${r[0].pts === 1 ? 'ponto' : 'pontos'}`;
    return;
  }
  const falta = tot - n;
  $('status').innerHTML = `<b>${n} de ${tot}</b> votaram · ${falta === 1 ? 'falta 1 pessoa' : `faltam ${falta} pessoas`} para abrir o resultado`;
}

function renderShelf() {
  $('legend').hidden = mode === 'setup';
  if (mode === 'setup') { $('shelf').innerHTML = ''; return; }
  const bs = books();
  if (!bs.length) { $('shelf').innerHTML = '<div class="shelf"><p class="empty">Nenhum livro cadastrado</p></div>'; return; }
  let html;
  if (mode === 'done') {
    const r = score(), max = Math.max(1, ...r.map((x) => x.pts)), ties = r.filter((x) => same(x, r[0])).length;
    html = bs.map((b, i) => {
      const x = r.find((y) => y.id === b.id), win = same(x, r[0]);
      return `<div class="spine${first ? ' in' : ''}" style="--i:${Math.min(i, 6)};background-color:${color(b.id)};height:${55 + 45 * x.pts / max}%">${win ? `<span class="ribbon">${ties > 1 ? 'Empate' : 'Vencedor'}</span>` : ''}<span class="pts">${x.pts}</span><span class="pl">${x.pts === 1 ? 'pt' : 'pts'}</span><span class="t" title="${esc(b.book)}">${esc(b.book)}</span><span class="who">${esc(b.name)}</span></div>`;
    }).join('');
    $('shelf').innerHTML = '<div class="shelf" role="img" aria-label="Pontuação final por livro">' + html + '</div>';
  } else {
    html = bs.map((b, i) => `<div class="spine${first ? ' in' : ''}" style="--i:${Math.min(i, 6)};background-color:${color(b.id)};height:92%"><span class="q" aria-hidden="true">?</span><span class="t" title="${esc(b.book)}">${esc(b.book)}</span><span class="who">${esc(b.name)}</span></div>`).join('');
    $('shelf').innerHTML = '<div class="shelf covered" role="img" aria-label="Livros na disputa, pontos escondidos até todos votarem">' + html + '</div>';
  }
  first = false;
}

function renderRoll() {
  const el = $('roll');
  if (!el) return;
  el.innerHTML = S.members.map((m) => S.voted.includes(m.id)
    ? `<li><span>${esc(m.name)}</span><span class="ok"><i class="mark" aria-hidden="true"></i>Votou</span></li>`
    : `<li><span>${esc(m.name)}</span><span class="no"><i class="wait" aria-hidden="true"></i>Falta votar</span></li>`).join('');
  const hint = $('pinHint');
  if (hint) hint.textContent = pinHint();
  const btn = $('voteBtn');
  if (btn) btn.textContent = S.voted.includes(voter) ? 'Trocar meu voto' : 'Registrar voto';
}

/* ---------- telas ---------- */

function memRow(m) {
  return `<div class="mem" data-id="${esc(m.id || '')}"><input type="text" value="${esc(m.name)}" placeholder="Nome" aria-label="Nome" maxlength="40"><input type="text" value="${esc(m.book)}" placeholder="Livro sugerido" aria-label="Livro sugerido" maxlength="120"><button type="button" class="x" aria-label="Remover"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div>`;
}
function readRows(root) {
  return [...root.querySelectorAll('.mem')].map((d) => {
    const [n, b] = d.querySelectorAll('input');
    return { id: d.dataset.id || undefined, name: n.value.trim(), book: b.value.trim() };
  }).filter((m) => m.name);
}

function renderSetup(newCode) {
  $('title').textContent = 'Monte a votação do clube';
  if (newCode) {
    $('main').innerHTML = `<div class="card">
      <h2>Votação criada</h2>
      <p>Este é o código do organizador. Ele serve para zerar votos, liberar o PIN de quem esqueceu e editar participantes. Guarde agora, ele não aparece de novo</p>
      <div class="code"><strong id="codeTxt">${esc(newCode)}</strong><button type="button" class="ghost" id="copyCode">Copiar</button></div>
      <div class="row"><button type="button" id="goVote">Ir para a votação</button></div>
    </div>`;
    return;
  }
  const rows = Array.from({ length: 5 }, () => ({ name: '', book: '' }));
  $('main').innerHTML = `<form class="card" id="setupForm">
    <h2>Participantes e sugestões</h2>
    <div id="setupRows">${rows.map(memRow).join('')}</div>
    <label class="check"><input type="checkbox" id="setupBlock"> Não deixar ninguém votar no próprio livro</label>
    <div class="row"><button type="submit">Criar votação</button><button type="button" class="ghost" id="addSetup">Adicionar pessoa</button></div>
    <p class="msg" id="setupMsg" role="status"></p>
  </form>`;
}

function pinHint() {
  if (!voter) return 'Cada pessoa cria um PIN no primeiro voto. Ele serve para trocar o voto depois';
  return (S.hasPin || []).includes(voter)
    ? 'Use o PIN que você criou no primeiro voto'
    : 'Crie um PIN de 4 a 8 números. Você vai usá-lo se quiser trocar o voto';
}

function renderVote() {
  $('title').textContent = 'Qual livro o clube lê agora?';
  if (voter && !mem(voter)) voter = '';
  const saved = voter ? JSON.parse(store.get(`clube-voto-${S.round}-${voter}`) || '[]') : [];
  const opts = (slot) => '<option value="">Escolha um livro</option>' + books()
    .filter((b) => !(S.blockOwn && b.id === voter))
    .map((b) => `<option value="${esc(b.id)}"${saved[slot] === b.id ? ' selected' : ''}>${esc(b.book)} (${esc(b.name)})</option>`).join('');
  $('main').innerHTML = `<div class="grid">
    <form class="card" id="vote" autocomplete="off">
      <h2>Sua cédula</h2>
      <label for="voter">Quem está votando?</label>
      <select id="voter"><option value="">Selecione seu nome</option>${S.members.map((m) => `<option value="${esc(m.id)}"${m.id === voter ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
      ${[0, 1, 2].map((i) => `<div class="pick"><b>${i + 1}º<small>${3 - i} pt${i < 2 ? 's' : ''}</small></b><select id="p${i}" aria-label="${i + 1}º lugar"${voter ? '' : ' disabled'}>${opts(i)}</select></div>`).join('')}
      <label for="pin">PIN</label>
      <input id="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off"${voter ? '' : ' disabled'}>
      <p class="hint" id="pinHint">${esc(pinHint())}</p>
      <div class="row"><button type="submit" id="voteBtn"${voter ? '' : ' disabled'}>${S.voted.includes(voter) ? 'Trocar meu voto' : 'Registrar voto'}</button></div>
      <p class="msg" id="voteMsg" role="status"></p>
      <p class="hint">Ninguém vê os votos nem os pontos até a última pessoa votar</p>
    </form>
    <div><h2>Quem já votou</h2><ul class="roll" id="roll"></ul></div>
  </div>`;
  renderRoll();
}

function renderDone() {
  $('title').textContent = 'O clube escolheu';
  const r = score();
  $('main').innerHTML = `<div class="grid">
    <div class="card">
      <h2>Pontos de cada livro</h2>
      ${r.map((x) => `<div class="ballot"><b>${esc(mem(x.id).book)}</b> · ${x.pts} ${x.pts === 1 ? 'pt' : 'pts'} (${x.p[0]}× 1º, ${x.p[1]}× 2º, ${x.p[2]}× 3º)</div>`).join('')}
      <p class="done-note">Para uma nova rodada, o organizador zera os votos em Organizar o clube</p>
    </div>
    <div>
      <h2>Cédulas</h2>
      ${Object.entries(S.ballots || {}).filter(([v]) => mem(v)).map(([v, p]) => `<div class="ballot"><b>${esc(mem(v).name)}</b> · ${p.map((id, i) => `${i + 1}º ${esc(mem(id) ? mem(id).book : 'removido')}`).join(' · ')}</div>`).join('')}
      <h2 style="margin-top:32px">Quem votou</h2><ul class="roll" id="roll"></ul>
    </div>
  </div>`;
  renderRoll();
}

function renderAdmin() {
  $('adminBand').hidden = mode === 'setup';
  if (mode === 'setup') return;
  const body = $('adminBody');
  if (!adminOk) {
    body.innerHTML = `<form class="card" id="adminLogin">
      <label for="adminCode">Código do organizador</label>
      <div class="inline"><input type="text" id="adminCode" autocomplete="off" autocapitalize="off" value="${esc(adminCode)}"><button type="submit">Entrar</button></div>
      <p class="msg" id="adminMsg" role="status"></p>
    </form>`;
    return;
  }
  body.innerHTML = `<div class="card">
    <p class="sub" style="margin-top:0">Rodada ${S.round}</p>
    <div class="row" style="margin-top:12px"><button type="button" class="ghost" id="reset">${confirmReset ? 'Confirmar: apagar todos os votos' : 'Zerar votos e começar nova rodada'}</button></div>
    <p class="sub">Liberar PIN de quem esqueceu</p>
    <div class="inline"><select id="unlockWho">${S.members.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select><button type="button" class="ghost" id="unlock">Liberar</button></div>
    <p class="hint">A pessoa cria um PIN novo no próximo voto. O voto dela continua valendo</p>
    <p class="sub">Participantes e sugestões</p>
    <div id="adminRows">${S.members.map(memRow).join('')}</div>
    <label class="check"><input type="checkbox" id="adminBlock"${S.blockOwn ? ' checked' : ''}> Não deixar ninguém votar no próprio livro</label>
    <div class="row"><button type="button" id="saveMembers">Salvar participantes</button><button type="button" class="ghost" id="addAdmin">Adicionar pessoa</button></div>
    <p class="hint">Salvar participantes apaga os votos da rodada atual</p>
    <p class="msg" id="adminMsg" role="status"></p>
  </div>`;
}

function renderAll() {
  if (mode === 'setup') renderSetup();
  else if (mode === 'vote') renderVote();
  else renderDone();
  renderStatus();
  renderShelf();
  renderAdmin();
}

function apply(next, force) {
  const prevMode = mode, prevSig = sig;
  S = next;
  mode = !S.configured ? 'setup' : S.done ? 'done' : 'vote';
  sig = S.round + '|' + S.blockOwn + '|' + S.members.map((m) => m.id + m.name + m.book).join('|');
  if (force || mode !== prevMode || sig !== prevSig) renderAll();
  else { renderStatus(); renderShelf(); renderRoll(); }
}

async function refresh(force) {
  try { apply(await api('/state'), force); }
  catch (e) { if (!S) $('status').textContent = e.message; }
}

function msg(id, text, err) {
  const el = $(id);
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('err', !!err);
}

/* ---------- eventos ---------- */

document.addEventListener('change', (e) => {
  if (e.target.id === 'voter') {
    voter = e.target.value;
    store.set('clube-voter', voter);
    renderVote();
  }
});

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'setupForm') {
    const members = readRows($('setupRows'));
    try {
      const res = await api('/setup', { members, blockOwn: $('setupBlock').checked });
      adminCode = res.adminCode; adminOk = true; store.sset('clube-admin', adminCode);
      S = res.state; renderSetup(res.adminCode);
    } catch (err) { msg('setupMsg', err.message, true); }
  }
  if (f.id === 'vote') {
    const picks = [0, 1, 2].map((i) => $('p' + i).value);
    const pin = $('pin').value.trim();
    if (picks.some((p) => !p)) return msg('voteMsg', 'Escolha os três livros', true);
    if (new Set(picks).size < 3) return msg('voteMsg', 'Cada livro só pode aparecer uma vez', true);
    if (!/^\d{4,8}$/.test(pin)) return msg('voteMsg', 'O PIN precisa ter de 4 a 8 números', true);
    $('voteBtn').disabled = true;
    try {
      const res = await api('/vote', { member: voter, pin, picks });
      store.set(`clube-voto-${res.state.round}-${voter}`, JSON.stringify(picks));
      apply(res.state);
      if (mode === 'vote') { $('pin').value = ''; msg('voteMsg', 'Voto de ' + mem(voter).name + ' registrado'); }
    } catch (err) { msg('voteMsg', err.message, true); }
    if ($('voteBtn')) $('voteBtn').disabled = false;
  }
  if (f.id === 'adminLogin') {
    const code = $('adminCode').value.trim();
    try {
      const res = await api('/admin', { code, action: 'check' });
      adminCode = code; adminOk = true; store.sset('clube-admin', code);
      apply(res.state); renderAdmin();
    } catch (err) { msg('adminMsg', err.message, true); }
  }
});

async function admin(action, extra, done) {
  try {
    const res = await api('/admin', { code: adminCode, action, ...extra });
    apply(res.state, true);
    $('admin').open = true;
    msg('adminMsg', done);
  } catch (err) { msg('adminMsg', err.message, true); }
}

document.addEventListener('click', async (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.classList.contains('x')) { t.closest('.mem').remove(); return; }
  if (t.id === 'addSetup' || t.id === 'addAdmin') {
    const box = $(t.id === 'addSetup' ? 'setupRows' : 'adminRows');
    box.insertAdjacentHTML('beforeend', memRow({ name: '', book: '' }));
    box.lastElementChild.querySelector('input').focus();
  }
  if (t.id === 'copyCode') {
    try { await navigator.clipboard.writeText($('codeTxt').textContent); t.textContent = 'Copiado'; }
    catch { t.textContent = 'Selecione e copie'; }
  }
  if (t.id === 'goVote') { mode = ''; refresh(true); }
  if (t.id === 'reset') {
    if (!confirmReset) { confirmReset = true; renderAdmin(); $('reset').focus(); return; }
    confirmReset = false;
    admin('reset', {}, 'Votos zerados, nova rodada aberta');
  }
  if (t.id === 'unlock') {
    const who = $('unlockWho').value;
    admin('unlock', { member: who }, 'PIN de ' + (mem(who)?.name || '') + ' liberado');
  }
  if (t.id === 'saveMembers') {
    admin('members', { members: readRows($('adminRows')), blockOwn: $('adminBlock').checked }, 'Participantes salvos, votos zerados');
  }
});

/* ---------- consulta periódica ---------- */

refresh(true).then(() => {
  if (adminCode && S && S.configured) {
    api('/admin', { code: adminCode, action: 'check' }).then(() => { adminOk = true; renderAdmin(); }).catch(() => {});
  }
});
const poll = setInterval(() => { if (!document.hidden && mode !== 'setup') refresh(); }, 8000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}
