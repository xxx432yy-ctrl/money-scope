'use strict';
// おこづかい（こども用）：お手伝いをしたらタップして記録し、今月のおこづかいを見るアプリ
// ・こども・お手伝い・金額の設定、支払い、記録の取り消しは、保護者の Money Scope（おこづかいタブ）だけで行う
// ・Money Scope が作った「こども用の共有」に参加して同期する。記録は端末で暗号化してから送る（サーバーには中身が見えない）
// ・この端末から送るのは「お手伝いの記録」だけ。家計簿の中身は受け取らない
const VER = '2.0.0';
const SYNC_URL = 'https://money-scope-sync.xxx-432-yy.workers.dev';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const yen = n => (n < 0 ? '−' : '') + '¥' + Math.abs(Math.round(n)).toLocaleString('ja-JP');
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const mk = d => d.slice(0, 7);
const shiftM = (m, k) => { let [y, mo] = m.split('-').map(Number); mo += k; while (mo < 1) { mo += 12; y--; } while (mo > 12) { mo -= 12; y++; } return y + '-' + pad(mo); };
const dim = m => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo, 0).getDate(); };
const dnum = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const WD = '日月火水木金土';
const dlabel = d => Number(d.slice(5, 7)) + '月' + Number(d.slice(8)) + '日(' + WD[new Date(dnum(d) * 864e5).getUTCDay()] + ')';
const mlabel = m => m.slice(0, 4) + '年' + Number(m.slice(5)) + '月';
const md = d => Number(d.slice(5, 7)) + '/' + Number(d.slice(8));
const mEnd = m => m + '-' + pad(dim(m));
const newId = () => 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const LS = {
  get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch (_) { return false; } }
};

// ---------- データ ----------
// kids: {id, n, base, from}  chores: {id, n, amt}  done: {id, kid, cid, n, amt, date, ts}  pay: {id, kid, m, amt, date, ts}
// kids・chores・pay は Money Scope から受け取るだけ。done はこの端末でも追加する。消すときは del を付ける
let O = null;
const S = { view: 'main', km: mk(today()), kid: '', kdate: '' };
const AV = ['🐶', '🐱', '🐰', '🐻', '🐼', '🦊', '🐨', '🐯', '🦁', '🐸', '🐧', '🦄', '🐹', '🐵', '🦖', '🐬'];
const KCOL = ['#ff5c8a', '#2f9bff', '#ff9f1a', '#22b573', '#8b5cf6', '#ff6b3d'];
const EMAP = [[/皿|食器|茶碗/, '🍽️'], [/洗濯|服|たたむ|干す/, '👕'], [/風呂/, '🛁'], [/ゴミ|ごみ/, '🗑️'], [/買い物|おつかい|お使い/, '🛒'], [/掃除|そうじ|片付|片づけ|整理/, '🧹'], [/料理|ご飯|ごはん|配膳|食事/, '🍳'],
  [/犬|猫|ペット|えさ|散歩/, '🐶'], [/花|水やり|植物/, '🌻'], [/布団|ふとん|ベッド/, '🛏️'], [/靴|くつ/, '👟'], [/勉強|宿題|本|読書/, '📚'], [/車/, '🚗']];
const kAv = k => k.av || AV[Math.max(0, O.kids.indexOf(k)) % AV.length];
const kCol = k => KCOL[(k.col ?? Math.max(0, O.kids.indexOf(k))) % KCOL.length];
const hEm = h => h.em || (EMAP.find(([re]) => re.test(h.n)) || [, '⭐'])[1];
const TILE = ['#ffe3ec', '#dff0ff', '#fff1d1', '#dcf7e9', '#ece4ff', '#ffe5d9'], TILE_D = ['#4a2236', '#1b3656', '#4a3a16', '#15402f', '#30275a', '#4d2b1f'];
function blank() { return { v: 2, kids: [], chores: [], done: [], pay: [] }; }
function normalize(d) {
  const b = blank(); if (!d || typeof d !== 'object') return b;
  const { link, msq, lastbk, ...rest } = d, o = { ...b, ...rest, v: 2 };
  for (const k of ['kids', 'chores', 'done', 'pay']) o[k] = Array.isArray(o[k]) ? o[k].filter(x => x && typeof x === 'object') : [];
  o.kids = o.kids.map(k => ({ ...k, id: String(k.id || newId()), n: String(k.n || '').slice(0, 10), base: Math.max(0, Number(k.base) || 0) }));
  o.chores = o.chores.map(h => ({ ...h, id: String(h.id || newId()), n: String(h.n || '').slice(0, 20), amt: Math.max(0, Number(h.amt) || 0) }));
  o.done = o.done.filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x.date)).map(x => ({ ...x, amt: Math.max(0, Number(x.amt) || 0) }));
  o.pay = o.pay.filter(x => /^\d{4}-\d{2}$/.test(x.m)).map(x => ({ ...x, amt: Math.max(0, Number(x.amt) || 0) }));
  if (o._sync && (typeof o._sync !== 'object' || !o._sync.room)) delete o._sync;
  if (o._sync) { const y = o._sync; for (const k of ['h', 't']) if (!y[k] || typeof y[k] !== 'object') y[k] = {}; if (!Array.isArray(y.q)) y.q = []; y.seq = Number(y.seq) || 0; }
  return o;
}
let saveT = null;
function save() { clearTimeout(saveT); saveT = setTimeout(flush, 200); }
function flush() {
  clearTimeout(saveT); if (!O) return;
  if (syCollect()) syLater(1000);
  if (!LS.set('okz:data', JSON.stringify(O))) toast('この端末に保存できませんでした（空き容量を確認してください）');
}

const live = a => a.filter(x => !x.del);
const kids = () => live(O.kids);
const chores = () => live(O.chores);
const kidOf = id => kids().find(k => k.id === id);
const kDone = (kid, m) => live(O.done).filter(x => x.kid === kid && mk(x.date) === m);
const kPays = (kid, m) => live(O.pay).filter(x => x.kid === kid && x.m === m);
function kCalc(k, m) {
  const done = kDone(k.id, m), base = !k.from || k.from <= m ? (k.base || 0) : 0;
  const work = done.reduce((s, x) => s + x.amt, 0), due = base + work, paid = kPays(k.id, m).reduce((s, x) => s + x.amt, 0);
  return { done, base, work, due, paid, rest: due - paid };
}
// 支払いを待っている月（終わった月、または月末の3日前から今月）
function unpaid() {
  const T = today(), cm = mk(T), out = [];
  for (const k of kids()) for (let i = 12; i >= 0; i--) {
    const m = shiftM(cm, -i);
    if (m === cm && dnum(mEnd(m)) - dnum(T) > 2) continue;
    const c = kCalc(k, m); if (c.rest > 0) out.push({ k, m, rest: c.rest });
  }
  return out;
}

// ---------- 画面 ----------
function render() {
  if (!O) return;
  $('#v-main').hidden = S.view !== 'main'; $('#v-set').hidden = S.view !== 'set';
  $('#mnav').classList.toggle('off', S.view !== 'main'); $('#mon').textContent = mlabel(S.km);
  if (S.view === 'main') renderMain(); else renderSet();
}
function renderDue() {
  const el = $('#due'), s = syS();
  if (kids().length && (!s || s.st === 'gone')) { el.hidden = false; el.innerHTML = '<span><b>Money Scope とつながっていません</b><br><span class="lab">記録がおうちの人に届きません。おうちの人へ：設定から、もう一度つないでください</span></span>'; return; }
  const u = unpaid();
  el.hidden = !u.length; if (!u.length) { el.innerHTML = ''; return; }
  const cm = mk(today()), past = u.some(x => x.m < cm), tot = u.reduce((s, x) => s + x.rest, 0);
  const who = [...new Set(u.map(x => x.k.n))].join('・');
  el.innerHTML = `<span><b>${past ? '🎁 おこづかいの日！ おうちの人に見せてね' : '📅 もうすぐ おこづかいの日！'}</b><br><span class="lab">${esc(who)} · ${yen(tot)}</span></span>`;
}
function renderMain() {
  const ks = kids(), m = S.km, T = today(), cm = mk(T), s = syS();
  if (!kidOf(S.kid)) S.kid = ks.length ? ks[0].id : '';
  if (!S.kdate || mk(S.kdate) !== m) S.kdate = m === cm ? T : (m < cm ? mEnd(m) : m + '-01');
  renderDue();
  $('#kSel').hidden = ks.length < 2;
  $('#kSel').innerHTML = ks.map(k => `<button data-ks="${esc(k.id)}" aria-pressed="${k.id === S.kid}" style="--kc:${kCol(k)}"><span class="av">${kAv(k)}</span><span>${esc(k.n)}<small class="num">${yen(kCalc(k, m).due)}</small></span></button>`).join('');
  for (const id of ['recW', 'sumW', 'logW']) $('#' + id).hidden = !ks.length;
  const hero = $('#hero');
  if (!ks.length) {
    hero.style.removeProperty('--kc');
    hero.innerHTML = !s || s.st === 'gone'
      ? `<div class="welcome">🐷💰✨</div><h2>お手伝いでおこづかい</h2><p class="p">お手伝いをしたらボタンをタップ。月末に、おうちの人がおこづかいを支払います。</p><p class="p"><b>はじめに（おうちの人へ）</b><br>Money Scope の「おこづかい → こども用タブレット」で招待コードを出し、この端末の設定に貼り付けてください。こども・お手伝い・金額は Money Scope で決めます。</p><div class="brow"><button class="btn red" id="goSet">設定をひらく</button></div>`
      : s.st === 'pending'
        ? `<div class="welcome">⏳</div><h2>おうちの人の「許可」を待っています</h2><p class="p">Money Scope の「おこづかい → こども用タブレット」で「許可」を押してください。</p>`
        : `<div class="welcome">🐷💰✨</div><h2>つながりました！</h2><p class="p">Money Scope の「おこづかい」で、こどもの名前とお手伝いを登録すると、ここに出てきます。</p>`;
    return;
  }
  const k = kidOf(S.kid), c = kCalc(k, m), ended = m < cm;
  const st = c.due === 0 ? '' : c.rest <= 0 ? '<span class="pill good">もらったよ</span>' : c.paid ? `<span class="pill bad">あと ${yen(c.rest)}</span>` : ended ? '<span class="pill bad">まだもらっていない</span>' : '';
  const pays = kPays(k.id, m).sort((a, b) => a.ts - b.ts).map(p => `<div class="fr"><span>🎉 ${md(p.date)} にもらった</span><span class="num">${yen(p.amt)}</span></div>`).join('');
  hero.style.setProperty('--kc', kCol(k));
  const stars = c.done.length ? '⭐'.repeat(Math.min(c.done.length, 15)) + (c.done.length > 15 ? ` <b>×${c.done.length}</b>` : '') : '';
  const msg = m > cm ? 'まだ始まっていない月です' : c.due && c.rest <= 0 ? 'おこづかい、もらったね！' : ended ? 'おうちの人から もらってね' : c.done.length ? 'その調子！ 月末にもらえるよ' : 'お手伝いしたら タップしよう';
  hero.innerHTML = `<div class="h2r"><span class="htl"><span class="av">${kAv(k)}</span><span><b>${esc(k.n)}</b><small>${Number(m.slice(5))}月のおこづかい</small></span></span>${st}</div>
    <div class="bank"><span class="pig" aria-hidden="true">🐷</span><span class="big num" id="bigAmt">${yen(c.due)}</span></div>
    ${stars ? `<div class="stars" aria-label="お手伝い ${c.done.length}回">${stars}</div>` : ''}
    <div class="eq"><span>基本のおこづかい</span><span class="num">${yen(c.base)}</span><span>お手伝い ${c.done.length}回</span><span class="num">${yen(c.work)}</span>${c.paid ? `<span>もらった</span><span class="num">−${yen(c.paid)}</span>` : ''}<span class="tot">${c.paid ? 'これからもらう' : '合計'}</span><span class="num tot">${yen(Math.max(0, c.paid ? c.rest : c.due))}</span></div>
    ${pays ? `<div class="pays">${pays}</div>` : ''}
    <p class="p">${msg}</p>`;
  const di = $('#kDate'); di.value = S.kdate; di.min = m + '-01'; di.max = mEnd(m) < T ? mEnd(m) : T;
  const cnt = {}; for (const x of c.done) if (x.date === S.kdate) cnt[x.cid] = (cnt[x.cid] || 0) + 1;
  $('#kChores').innerHTML = chores().map((h, i) => `<button data-kc="${esc(h.id)}"${m > cm ? ' disabled' : ''} style="--tc:${TILE[i % TILE.length]};--td:${TILE_D[i % TILE_D.length]}"><span class="em" aria-hidden="true">${hEm(h)}</span><b>${esc(h.n)}</b><small class="num">${yen(h.amt)}</small>${cnt[h.id] ? `<i class="kcnt">${cnt[h.id]}</i>` : ''}</button>`).join('')
    || '<p class="empty kempty">お手伝いは、おうちの人が Money Scope で登録します</p>';
  const by = {}; for (const x of c.done) { const b = by[x.n] = by[x.n] || { n: 0, amt: 0 }; b.n++; b.amt += x.amt; }
  $('#kSum').innerHTML = Object.entries(by).sort((a, b) => b[1].amt - a[1].amt).map(([n, b]) => `<div class="fr"><span>${esc(n)}</span><span class="lab">${'⭐'.repeat(Math.min(b.n, 5))}${b.n > 5 ? '…' : ''} ${b.n}回</span><span class="num">${yen(b.amt)}</span></div>`).join('') || '<p class="empty">まだ記録がありません</p>';
  const g = {}; for (const x of [...c.done].sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts)) (g[x.date] = g[x.date] || []).push(x);
  $('#kLog').innerHTML = Object.keys(g).map(d => `<div class="day"><span>${dlabel(d)}</span><span class="num">${yen(g[d].reduce((s, x) => s + x.amt, 0))}</span></div>`
    + g[d].map(x => `<div class="fr fr2"><span>${esc(x.n)}</span><span class="num">${yen(x.amt)}</span></div>`).join('')).join('') || '<p class="empty">お手伝いをしたら、ボタンをタップしよう</p>';
}
function renderSet() { renderSync(); $('#ver').textContent = VER; }

// ---------- 操作（この端末でできるのは記録の追加だけ。まちがえたときは5秒以内なら「元に戻す」） ----------
const reSave = () => { save(); render(); };
$('#gear').addEventListener('click', () => { S.view = S.view === 'set' ? 'main' : 'set'; render(); scrollTo(0, 0); });
$('#back').addEventListener('click', () => { S.view = 'main'; render(); scrollTo(0, 0); });
$('#prev').addEventListener('click', () => { S.km = shiftM(S.km, -1); render(); });
$('#next').addEventListener('click', () => { S.km = shiftM(S.km, 1); render(); });
$('#kSel').addEventListener('click', e => { const b = e.target.closest('[data-ks]'); if (b) { S.kid = b.dataset.ks; render(); } });
$('#kDate').addEventListener('change', e => { const v = e.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v <= today()) { S.kdate = v; S.km = mk(v); render(); } });
$('#v-main').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'goSet') { S.view = 'set'; render(); scrollTo(0, 0); return; }
  if (b.dataset.kc) {
    const h = chores().find(x => x.id === b.dataset.kc), k = kidOf(S.kid); if (!h || !k) return;
    const x = { id: newId(), kid: k.id, cid: h.id, n: h.n, amt: h.amt, date: S.kdate, ts: Date.now() };
    O.done.push(x); reSave(); burst(b.dataset.kc, '+' + yen(h.amt), hEm(h));
    toast(k.n + '：' + h.n + ' ' + yen(h.amt) + (S.kdate === today() ? '' : '（' + md(S.kdate) + '）'), () => { x.del = 1; reSave(); });
  }
});

// ---------- うれしい演出（動きを減らす設定のときは控えめ） ----------
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function burst(cid, label, em) {
  const btn = document.querySelector(`[data-kc="${CSS.escape(cid)}"]`); if (!btn) return;
  const r = btn.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  const add = (html, cls, dx, dy, delay) => { const el = document.createElement('div'); el.className = 'fx ' + cls; el.innerHTML = html; el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.setProperty('--dx', dx + 'px'); el.style.setProperty('--dy', dy + 'px'); el.style.animationDelay = delay + 'ms'; document.body.appendChild(el); setTimeout(() => el.remove(), 1400 + delay); };
  add(label, 'plus', 0, -90, 0);
  if (!calm()) for (let i = 0; i < 8; i++) { const a = Math.PI * 2 * i / 8 + Math.random() * .4, d = 60 + Math.random() * 50; add(['⭐', '✨', '💖', em, '🪙'][i % 5], 'spark', Math.cos(a) * d, Math.sin(a) * d, i * 15); }
  const big = $('#bigAmt'); if (big) { big.classList.remove('bump'); void big.offsetWidth; big.classList.add('bump'); }
  const nb = document.querySelector(`[data-kc="${CSS.escape(cid)}"]`); if (nb) { nb.classList.add('pop'); }
}
function party(who, amt) {
  const el = document.createElement('div'); el.className = 'party'; el.setAttribute('role', 'status');
  el.innerHTML = `<div class="pbox"><div class="pe">🎉</div><b>${esc(who)}</b><div class="pa num">${esc(amt)}</div><div class="pt">おこづかい、どうぞ！</div></div>`;
  if (!calm()) for (let i = 0; i < 24; i++) { const c = document.createElement('i'); c.className = 'cf'; c.textContent = ['🎊', '⭐', '🪙', '💖', '✨', '🎈'][i % 6]; c.style.left = Math.random() * 100 + '%'; c.style.animationDelay = Math.random() * 400 + 'ms'; c.style.animationDuration = 1400 + Math.random() * 900 + 'ms'; el.appendChild(c); }
  el.addEventListener('click', () => el.remove()); document.body.appendChild(el); setTimeout(() => el.remove(), 2600);
}

// ---------- トースト ----------
let tt, undoFn = null;
function toast(msg, undo, label) {
  $('#tmsg').textContent = msg; undoFn = undo || null; $('#tact').hidden = !undo; $('#tact').textContent = label || '元に戻す';
  $('#toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => { $('#toast').hidden = true; undoFn = null; }, 5000);
}
$('#tact').addEventListener('click', () => { const f = undoFn; $('#toast').hidden = true; undoFn = null; if (f) f(); });

// ---------- 暗号化して共有サーバーとやりとり（共通） ----------
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const u64 = u => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const d64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const rnd = n => u64(crypto.getRandomValues(new Uint8Array(n)));
const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36) + s.length.toString(36); };
const INFO_OKZ = 'okozukai-sync-v1';
const KEYS = {};
async function rkey(c, info) {
  const id = info + c.sec; if (KEYS[id]) return KEYS[id];
  const base = await crypto.subtle.importKey('raw', d64(c.sec), 'HKDF', false, ['deriveKey']);
  return (KEYS[id] = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode(info) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']));
}
const zip = async (b, f) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(f)).arrayBuffer());
async function seal(c, info, obj) {
  let b = new TextEncoder().encode(JSON.stringify(obj)), z = 'p';
  if (self.CompressionStream) { b = await zip(b, new CompressionStream('gzip')); z = 'z'; }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(c.room) }, await rkey(c, info), b);
  return z + '.' + u64(iv) + '.' + u64(new Uint8Array(ct));
}
async function unseal(c, info, s) {
  const [z, iv, ct] = String(s).split('.');
  let b = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: d64(iv), additionalData: new TextEncoder().encode(c.room) }, await rkey(c, info), d64(ct)));
  if (z === 'z') b = await zip(b, new DecompressionStream('gzip'));
  return JSON.parse(new TextDecoder().decode(b));
}
async function api(c, act, body, method) {
  const m = method || (body ? 'POST' : 'GET');
  const r = await fetch(SYNC_URL + '/v1/r/' + c.room + '/' + act + (m === 'GET' && body ? '?' + new URLSearchParams(body) : ''), {
    method: m, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
    headers: { ...(c.tk ? { authorization: 'Bearer ' + c.tk } : {}), ...(m !== 'GET' ? { 'content-type': 'application/json' } : {}) },
    body: m !== 'GET' ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.e || 'http'); e.code = j.e; e.status = r.status; throw e; }
  return j;
}
const parseCode = (code, pre) => { const m = String(code).replace(/\s/g, '').match(new RegExp(pre + '-([A-Za-z0-9_-]{22})([A-Za-z0-9_-]{43})([A-Za-z0-9_-]{43})')); return m && { room: m[1], sec: m[2], inv: m[3] }; };

// ---------- タブレット・iPhoneで共有（このアプリの端末どうし） ----------
const SY = { ticking: false, last: 0, err: '', timer: null, paid: [] };
const SY_ARR = { k: 'kids', c: 'chores', d: 'done', p: 'pay' };
const syS = () => O && O._sync;
const syLive = () => { const s = syS(); return !!(s && s.st === 'ok' && !s.init); };
function syUnits() {
  const u = {};
  for (const [p, n] of Object.entries(SY_ARR)) for (const x of O[n]) u[p + ':' + x.id] = x;
  return u;
}
// この端末から送るのは、お手伝いの記録（d:）だけ
const syMine = k => k.startsWith('d:');
function syPut(k, v) {
  const i = k.indexOf(':'), p = i < 0 ? k : k.slice(0, i), id = i < 0 ? '' : k.slice(i + 1);
  if (SY_ARR[p]) { if (!v || typeof v !== 'object') return; const a = O[SY_ARR[p]], j = a.findIndex(x => x.id === id);
    if (p === 'p' && !v.del && (j < 0 || a[j].del)) SY.paid.push(v);
    if (j >= 0) a[j] = v; else a.push(v); }
}
// 新しいほうを採用（同時刻なら内容で決める＝どの端末でも同じ結果）
function syApply(k, v, t, gone) {
  const s = syS(), lt = s.t[k] || 0, h = v == null ? '' : fnv(JSON.stringify(v));
  if (lt > t || (lt === t && (s.h[k] || '') >= h)) return false;
  syPut(k, v); s.t[k] = t; if (v == null) delete s.h[k]; else s.h[k] = h; gone.add(k);
  return true;
}
function syCollect() {
  if (!syLive()) return 0;
  const s = syS(), u = syUnits(), now = Date.now(); let n = 0;
  const add = (k, v) => { s.q = s.q.filter(o => o.k !== k); s.q.push({ k, v, t: now }); s.t[k] = now; n++; };
  for (const k in u) { if (!syMine(k)) continue; const h = fnv(JSON.stringify(u[k])); if (s.h[k] !== h) { s.h[k] = h; add(k, u[k]); } }
  return n;
}
async function syPush() {
  const s = syS();
  while (syLive() && s.q.length) {
    const batch = s.q.slice(0, 300);
    await api(s, 'push', { ct: await seal(s, INFO_OKZ, { d: s.id, ops: batch }) });
    const sent = new Set(batch); s.q = s.q.filter(o => !sent.has(o));
  }
}
async function syPull() {
  const s = syS(), gone = new Set(); let more = true, n = 0, r;
  while (more) {
    r = await api(s, 'pull', { after: s.seq }, 'GET');
    if (r.snap) { const o = await unseal(s, INFO_OKZ, r.snap.ct); for (const k in o.t) n += syApply(k, k in o.u ? o.u[k] : null, o.t[k], gone); s.seq = r.snap.seq; }
    for (const op of r.ops) { const o = await unseal(s, INFO_OKZ, op.ct); if (o.d !== s.id) for (const x of o.ops) n += syApply(x.k, x.v, x.t, gone); s.seq = op.seq; }
    more = r.ops.length >= 200;
  }
  if (gone.size) s.q = s.q.filter(o => !gone.has(o.k));
  if (s.init) {
    // 参加した直後に受け取った支払いは、お祝いしない
    const u = syUnits();
    for (const k in u) if (!(k in s.h)) s.h[k] = fnv(JSON.stringify(u[k]));
    s.init = false; SY.paid = []; n++;
  }
  if (n) { const keep = O._sync; O = normalize(O); O._sync = keep; }
  if (r.head - r.since > 300 && !s.q.length && s.seq === r.head) {
    const ct = await seal(s, INFO_OKZ, { u: syUnits(), t: s.t });
    if (ct.length < 1.9e6) await api(s, 'snap', { seq: s.seq, ct }, 'PUT').catch(() => {});
  }
  return n;
}
async function syTick(force) {
  const s = syS();
  if (!s || SY.ticking || s.st === 'gone' || (document.hidden && !force)) return;
  SY.ticking = true; let changed = 0;
  try {
    if (s.st === 'pending') { const r = await api(s, 'me'); if (r.st === 'ok') { s.st = 'ok'; s.init = true; changed++; toast('共有に参加しました'); } }
    if (s.st === 'ok') { if (!s.init) { syCollect(); await syPush(); } changed += await syPull(); syCollect(); await syPush(); }
    SY.err = ''; SY.last = Date.now();
  } catch (e) {
    if (e.status === 401) { s.st = 'gone'; changed++; toast('共有から外れました。記録はこの端末に残っています'); }
    else SY.err = navigator.onLine === false ? 'offline' : 'error';
  } finally {
    SY.ticking = false;
    flush();
    if (changed) render(); else if (S.view === 'set') renderSync();
    if (S.view === 'main') renderDue();
    // おうちの人が Money Scope で支払ったら、お祝い
    const p = SY.paid.filter(x => kidOf(x.kid)); SY.paid = [];
    if (p.length) { const x = p[p.length - 1], k = kidOf(x.kid); S.kid = k.id; S.km = x.m; render(); party(kAv(k) + ' ' + k.n, yen(p.filter(y => y.kid === k.id).reduce((a, y) => a + y.amt, 0))); }
  }
}
function syLater(ms) { clearTimeout(SY.timer); SY.timer = setTimeout(() => syTick(), ms); }
async function syJoin(code, name) {
  if (/MS1-/.test(code)) { toast('これは家計簿の共有のコードです。Money Scope の「おこづかい → こども用タブレット」で出したコード（OK1-）を貼り付けてください'); return false; }
  const c = parseCode(code, 'OK1'); if (!c) { toast('招待コードの形が正しくありません'); return false; }
  O._sync = { room: c.room, sec: c.sec, tk: rnd(32), id: rnd(9), st: 'pending', seq: -1, h: {}, t: {}, q: [], init: false };
  const s = O._sync;
  try { await api(s, 'join', { inv: c.inv, tk: s.tk, id: s.id, nm: await seal(s, INFO_OKZ, name) }); }
  catch (e) { delete O._sync; toast(e.code === 'invite' ? 'この招待コードは使えません（期限切れか使用済み）。新しいコードを出してください' : e.code === 'full' ? 'これ以上参加できません' : '参加できませんでした（通信を確認してください）'); return false; }
  const keep = O._sync; O = blank(); O._sync = keep;
  flush(); return true;
}
async function syLeave() {
  const s = syS(); if (!s) return;
  if (s.st !== 'gone') await api(s, 'leave', {}).catch(() => {});
  delete O._sync; flush(); render();
}
function renderSync() {
  const s = syS(), box = $('#syncBox');
  $('#ysum').textContent = !s ? '' : s.st === 'pending' ? '許可待ち' : s.st === 'gone' ? '外されました' : 'つながっています';
  if (box.contains(document.activeElement) && document.activeElement.matches('input,textarea')) return;
  if (!s || s.st === 'gone') {
    const keepNm = $('#yName') ? $('#yName').value : '', keepCode = $('#yCode') ? $('#yCode').value : '';
    box.innerHTML = `${s ? '<p class="p exp">Money Scope でこの端末のつながりが外されました。もう一度つなぐには、新しい招待コードが必要です。</p>' : ''}
      <ol class="p" style="padding-left:1.2em;margin:4px 0 8px"><li>保護者の Money Scope で「おこづかい」タブを開く</li><li>「こども用タブレット」の「タブレットを招待」で出たコード（OK1- で始まる）を、この端末に送る</li><li>下に貼り付けて「つなぐ」</li><li>Money Scope に出る「許可」を押す</li></ol>
      <label class="flab" for="yName">この端末の名前</label><input class="inp" id="yName" maxlength="20" placeholder="例：リビングのタブレット">
      <label class="flab" for="yCode">招待コード</label><textarea class="inp" id="yCode" rows="3" placeholder="OK1- で始まるコード"></textarea>
      <div class="brow"><button class="btn sm" id="yPaste">貼り付け</button><button class="btn red" id="yJoinGo">つなぐ</button></div>`;
    $('#yName').value = keepNm; $('#yCode').value = keepCode;
    return;
  }
  if (s.st === 'pending') { box.innerHTML = `<p class="p"><b>許可を待っています</b><br>Money Scope の「おこづかい → こども用タブレット」で「許可」を押してください。</p><div class="brow"><button class="btn sm" id="yCheck">確認する</button><button class="btn sm" id="yLeave">取り消す</button></div>`; return; }
  const st = SY.err === 'offline' ? 'オフライン（つながったら送ります）' : SY.err ? '同期できませんでした（あとでもう一度試します）' : SY.last ? '同期済み ' + new Date(SY.last).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }) : '同期中…';
  box.innerHTML = `<p class="p ${SY.err ? 'exp' : ''}"><b>Money Scope とつながっています</b><br>${st}${s.q.length ? ' · 未送信 ' + s.q.length + '件' : ''}</p>
    <p class="p">こども・お手伝い・金額の変更、支払い、記録の取り消しは、保護者の Money Scope の「おこづかい」タブで行います。この端末のつながりを外すのも Money Scope からです。</p>`;
}
$('#syncBox').addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t || t.disabled) return;
  const done = () => { t.disabled = false; renderSync(); };
  t.disabled = true;
  try {
    if (t.id === 'yPaste') { try { $('#yCode').value = await navigator.clipboard.readText(); } catch (_) { toast('長押しして貼り付けてください'); } return done(); }
    if (t.id === 'yJoinGo') {
      const n = $('#yName').value.trim(); if (!n) { $('#yName').focus(); toast('この端末の名前を入れてください'); return done(); }
      if (await syJoin($('#yCode').value, n)) { toast('リクエストしました。Money Scope で「許可」を押してください'); render(); }
      return done();
    }
    if (t.id === 'yCheck') { await syTick(true); return done(); }
    if (t.id === 'yLeave') { if (!confirm('つなぐリクエストを取り消しますか？')) return done(); await syLeave(); return done(); }
  } catch (_) { toast('通信できませんでした。あとでもう一度お試しください'); }
  done();
});

// ---------- 起動 ----------
let lastDay = today();
function tick() { syTick(); }
setInterval(tick, 10e3);
setInterval(() => { if (O && today() !== lastDay) { lastDay = today(); S.km = mk(lastDay); S.kdate = ''; render(); } }, 60e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden && O) { render(); syTick(true); } });
window.addEventListener('online', tick);
(async () => { try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (_) {} })();
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').then(r => {
    r.addEventListener('updatefound', () => { const w = r.installing; w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) toast('新しいバージョンがあります', () => location.reload(), '更新する'); }); });
  }).catch(() => {});
}
{
  let d = null; try { d = JSON.parse(LS.get('okz:data') || 'null'); } catch (_) {}
  O = normalize(d); render(); tick();
}
