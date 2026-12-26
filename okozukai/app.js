'use strict';
// おこづかい（こども用）：お手伝いをしたらタップして記録し、今月のおこづかいを見るアプリ
// ・アカウントは2つ。こどもアカウント（タブレット）：お手伝い・おみせ・分け方を記録する
//   管理アカウント（親の iPhone）：Money Scope の「おこづかい」タブから開いたときだけ。支払い・取り消し・びん・カード・設定ができ、こどもの画面にも切り替えられる
// ・Money Scope が作った「こども用の共有」で同期する。記録は端末で暗号化してから送る（サーバーには中身が見えない）
// ・家計簿の中身は受け取らない。管理アカウントで支払うと、家計簿の明細は Money Scope が作る
const VER = '2.3.3';
// 「ためる」の豚の貯金箱と「おみせ」の屋台（絵文字では意味がずれるので自作の絵）
const PIG = '<svg class="kic" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="10" r="7" fill="#ffc93c" stroke="#e0a100" stroke-width="2"/><path d="M11 37c-5-1-6 5-2 6" fill="none" stroke="#ff6f9c" stroke-width="3" stroke-linecap="round"/><rect x="19" y="46" width="8" height="12" rx="3" fill="#ff6f9c"/><rect x="38" y="46" width="8" height="12" rx="3" fill="#ff6f9c"/><ellipse cx="32" cy="38" rx="22" ry="17" fill="#ff8fb1"/><path d="M18 27 15 14l12 8z" fill="#ff6f9c"/><rect x="25" y="21" width="13" height="4" rx="2" fill="#c2456f"/><ellipse cx="54" cy="40" rx="6" ry="5.5" fill="#ff6f9c"/><circle cx="52.5" cy="40" r="1.3" fill="#c2456f"/><circle cx="56" cy="40" r="1.3" fill="#c2456f"/><circle cx="44" cy="32" r="2.6" fill="#1f2a44"/></svg>';
const STALL = '<svg class="kic" viewBox="0 0 64 64" aria-hidden="true"><rect x="11" y="22" width="5" height="36" rx="2" fill="#b07a4a"/><rect x="48" y="22" width="5" height="36" rx="2" fill="#b07a4a"/><path d="M5 12 32 3l27 9z" fill="#ff3d6e"/><rect x="5" y="12" width="13.5" height="10" fill="#ff5c8a"/><rect x="18.5" y="12" width="13.5" height="10" fill="#fff"/><rect x="32" y="12" width="13.5" height="10" fill="#ff5c8a"/><rect x="45.5" y="12" width="13.5" height="10" fill="#fff"/><circle cx="11.75" cy="22" r="6.75" fill="#ff5c8a"/><circle cx="25.25" cy="22" r="6.75" fill="#fff"/><circle cx="38.75" cy="22" r="6.75" fill="#ff5c8a"/><circle cx="52.25" cy="22" r="6.75" fill="#fff"/><circle cx="24" cy="35" r="4.5" fill="#ff3d6e"/><circle cx="33" cy="35" r="4.5" fill="#22b573"/><circle cx="42" cy="35" r="4.5" fill="#ffc93c"/><rect x="6" y="39" width="52" height="5" rx="2" fill="#e08a2a"/><rect x="9" y="44" width="46" height="14" rx="2" fill="#ffb347"/></svg>';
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
const S = { view: 'main', km: mk(today()), kid: '', kdate: '', acct: 'kid', acr: '' };
const AV = ['🐶', '🐱', '🐰', '🐻', '🐼', '🦊', '🐨', '🐯', '🦁', '🐸', '🐧', '🦄', '🐹', '🐵', '🦖', '🐬'];
const KCOL = ['#ff5c8a', '#2f9bff', '#ff9f1a', '#22b573', '#8b5cf6', '#ff6b3d'];
const EMAP = [[/皿|食器|茶碗/, '🍽️'], [/洗濯|服|たたむ|干す/, '👕'], [/風呂/, '🛁'], [/ゴミ|ごみ/, '🗑️'], [/買い物|おつかい|お使い/, '🛒'], [/掃除|そうじ|片付|片づけ|整理/, '🧹'], [/料理|ご飯|ごはん|配膳|食事/, '🍳'],
  [/犬|猫|ペット|えさ|散歩/, '🐶'], [/花|水やり|植物/, '🌻'], [/布団|ふとん|ベッド/, '🛏️'], [/靴|くつ/, '👟'], [/勉強|宿題|本|読書/, '📚'], [/車/, '🚗']];
const kAv = k => k.av || AV[Math.max(0, O.kids.indexOf(k)) % AV.length];
const kCol = k => KCOL[(k.col ?? Math.max(0, O.kids.indexOf(k))) % KCOL.length];
const hEm = h => h.em || (EMAP.find(([re]) => re.test(h.n)) || [, '⭐'])[1];
const TILE = ['#ffe3ec', '#dff0ff', '#fff1d1', '#dcf7e9', '#ece4ff', '#ffe5d9'], TILE_D = ['#4a2236', '#1b3656', '#4a3a16', '#15402f', '#30275a', '#4d2b1f'];
function blank() { return { v: 2, kids: [], chores: [], done: [], pay: [], bank: [], shop: [], plan: [], card: [] }; }
function normalize(d) {
  const b = blank(); if (!d || typeof d !== 'object') return b;
  const { link, msq, lastbk, ...rest } = d, o = { ...b, ...rest, v: 2 };
  for (const k of ['kids', 'chores', 'done', 'pay', 'bank', 'shop', 'plan', 'card']) o[k] = Array.isArray(o[k]) ? o[k].filter(x => x && typeof x === 'object') : [];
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
  const txt = JSON.stringify(O);
  if (!LS.set('okz:data', txt)) toast('この端末に保存できませんでした（空き容量を確認してください）');
  idbPut('okz:data', txt); cachePut(txt);
}
// 控え（キャッシュ）：Amazon Kids のブラウザは閉じると localStorage・IndexedDB・Cookie を消すが、キャッシュは残る
// サービスワーカーが消すのは okozukai- で始まるキャッシュだけなので、名前を分ける
const BK_CACHE = 'okzdata', BK_URL = 'okz-backup.json';
function cachePut(txt) { try { if (self.caches) caches.open(BK_CACHE).then(c => c.put(BK_URL, new Response(txt, { headers: { 'content-type': 'application/json' } }))).catch(() => {}); } catch (_) {} }
async function cacheGet() { try { if (!self.caches) return null; const r = await (await caches.open(BK_CACHE)).match(BK_URL); return r ? await r.text() : null; } catch (_) { return null; } }
// 控え：ブラウザを閉じると localStorage が消える環境（Amazon Kids のブラウザなど）でも、IndexedDB に残っていれば戻す
const IDB = { p: null };
function idbOpen() { return IDB.p || (IDB.p = new Promise(res => { try { const q = indexedDB.open('okozukai', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onsuccess = () => res(q.result); q.onerror = () => res(null); } catch (_) { res(null); } })); }
async function idbPut(k, v) { const db = await idbOpen(); if (db) try { db.transaction('kv', 'readwrite').objectStore('kv').put(v, k); } catch (_) {} }
async function idbGet(k) { const db = await idbOpen(); if (!db) return null; return new Promise(res => { try { const g = db.transaction('kv').objectStore('kv').get(k); g.onsuccess = () => res(g.result ?? null); g.onerror = () => res(null); } catch (_) { res(null); } }); }

const live = a => a.filter(x => !x.del);
const kids = () => live(O.kids);
const chores = () => live(O.chores);
const kidOf = id => kids().find(k => k.id === id);
const kDone = (kid, m) => live(O.done).filter(x => x.kid === kid && mk(x.date) === m);
const kPays = (kid, m) => live(O.pay).filter(x => x.kid === kid && x.m === m);
function kCalc(k, m) {
  const done = kDone(k.id, m), base = !k.from || k.from <= m ? (k.base || 0) : 0;
  const work = done.reduce((s, x) => s + x.amt, 0), cd = cardCalc(k.id, O.card, m), due = base + work + cd.bonus, paid = kPays(k.id, m).reduce((s, x) => s + x.amt, 0);
  return { done, base, work, bonus: cd.bonus, due, paid, rest: due - paid };
}
// ---------- がんばりカード（テストに向けた取り組みを、おうちの人がカードで認める） ----------
// 点数ではなく取り組み方を認める。CARD_N 枚たまるごとに CARD_Y 円を、その枚数に届いた月のおこづかいに足す
const CARD_N = 5, CARD_Y = 500;
const CARD_R = { prep: ['📝', 'テストに向けて準備した', 'テストに むけて じゅんびした'], fix: ['🔍', '間違いを見直して直した', 'まちがいを みなおして なおした'], grow: ['🆙', '前よりできるようになった', 'まえより できるように なった'], try: ['💪', '最後まであきらめなかった', 'さいごまで あきらめなかった'], hard: ['🧗', '苦手に挑戦した', 'にがてに ちょうせんした'] };
function cardCalc(kid, cards, m) {
  const all = cards.filter(x => !x.del && x.kid === kid && /^\d{4}-\d{2}-\d{2}$/.test(x.date)).sort((a, b) => a.date.localeCompare(b.date) || (a.ts || 0) - (b.ts || 0));
  const n0 = all.filter(x => x.date < m + '-01').length, n1 = all.filter(x => x.date.slice(0, 7) <= m).length;
  return { all, n: n1, bonus: (Math.floor(n1 / CARD_N) - Math.floor(n0 / CARD_N)) * CARD_Y, inM: all.filter(x => x.date.slice(0, 7) === m) };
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
const VIEWS = ['main', 'bank', 'shop', 'badge', 'set', 'adm'];
function render() {
  if (!O) return;
  const ks = kids(); if (!kidOf(S.kid)) S.kid = ks.length ? ks[0].id : '';
  if (!O.adm) S.acct = 'kid';
  if (S.acct === 'adm' && S.view !== 'set') S.view = 'adm';
  if (S.acct !== 'adm' && S.view === 'adm') S.view = 'main';
  if (!ks.length && S.view !== 'set' && S.view !== 'adm') S.view = 'main';
  renderAcct();
  for (const v of VIEWS) $('#v-' + v).hidden = S.view !== v;
  $('#mnav').classList.toggle('off', !['main', 'shop', 'adm'].includes(S.view) || !ks.length); $('#mon').textContent = mlabel(S.km);
  $('#tabs').hidden = S.view === 'set' || S.view === 'adm' || !ks.length; document.body.classList.toggle('hastabs', !$('#tabs').hidden);
  for (const b of document.querySelectorAll('#tabs [data-v]')) b.setAttribute('aria-current', b.dataset.v === S.view ? 'page' : 'false');
  $('#kSel').hidden = S.view === 'set' || ks.length < 2;
  if (S.view === 'set') $('#due').hidden = true; else { renderKSel(); if (S.view === 'adm') $('#due').hidden = true; else renderDue(); }
  ({ main: renderMain, bank: renderBank, shop: renderShop, badge: renderBadge, set: renderSet, adm: renderAdm })[S.view]();
  if (S.view !== 'set' && S.view !== 'adm') checkBadges();
}
function renderKSel() {
  const m = S.km;
  $('#kSel').innerHTML = kids().map(k => `<button data-ks="${esc(k.id)}" aria-pressed="${k.id === S.kid}" style="--kc:${kCol(k)}"><span class="av">${kAv(k)}</span><span>${esc(k.n)}<small class="num">${S.view === 'bank' ? (j => yen(j.s + j.i))(jarOf(k)) : S.view === 'shop' ? 'もうけ ' + yen(shopCalc(k.id, O.shop, m).prof) : yen(kCalc(k, m).due)}</small></span></button>`).join('');
}
function renderDue() {
  const el = $('#due'), s = syS();
  if (kids().length && (!s || s.st === 'gone')) { el.hidden = false; el.innerHTML = '<span><b>Money Scope とつながっていません</b><br><span class="lab">記録がおうちの人に届きません。おうちの人へ：設定から、もう一度つないでください</span></span>'; return; }
  const u = unpaid();
  el.hidden = !u.length; if (!u.length) { el.innerHTML = ''; return; }
  const cm = mk(today()), past = u.some(x => x.m < cm), tot = u.reduce((s, x) => s + x.rest, 0);
  const who = [...new Set(u.map(x => x.k.n))].join('・');
  el.innerHTML = (S.view === 'bank' ? '' : `<button class="btn sm red" id="goPlan" data-k="${esc(u[0].k.id)}">わけかたを きめる</button>`) + `<span><b>${past ? '🎁 おこづかいの日！ おうちの人に見せてね' : '📅 もうすぐ おこづかいの日！'}</b><br><span class="lab">${esc(who)} · ${yen(tot)}</span></span>`;
}
function renderMain() {
  const ks = kids(), m = S.km, T = today(), cm = mk(T), s = syS();
  if (!S.kdate || mk(S.kdate) !== m) S.kdate = m === cm ? T : (m < cm ? mEnd(m) : m + '-01');
  for (const id of ['recW', 'sumW', 'logW']) $('#' + id).hidden = !ks.length;
  const hero = $('#hero');
  if (!ks.length) {
    hero.style.removeProperty('--kc');
    hero.innerHTML = !s || s.st === 'gone'
      ? `<div class="welcome">🧹👛✨</div><h2>お手伝いでおこづかい</h2><p class="p">お手伝いをしたらボタンをタップ。月末に、おうちの人がおこづかいを支払います。</p><p class="p"><b>はじめに（おうちの人へ）</b><br>Money Scope の「おこづかい → こども用タブレット」で「タブレットを招待」を押し、出てきたかんたんコード（8文字）をこの端末の設定に打ちこんでください。こども・お手伝い・金額は Money Scope で決めます。</p><div class="brow"><button class="btn red" id="goSet">設定をひらく</button></div>`
      : s.st === 'pending'
        ? `<div class="welcome">⏳</div><h2>おうちの人の「許可」を待っています</h2><p class="p">Money Scope の「おこづかい → こども用タブレット」で「許可」を押してください。</p>`
        : `<div class="welcome">🧹👛✨</div><h2>つながりました！</h2><p class="p">Money Scope の「おこづかい」で、こどもの名前とお手伝いを登録すると、ここに出てきます。</p>`;
    return;
  }
  const k = kidOf(S.kid), c = kCalc(k, m), ended = m < cm;
  const st = c.due === 0 ? '' : c.rest <= 0 ? '<span class="pill good">もらったよ</span>' : c.paid ? `<span class="pill bad">あと ${yen(c.rest)}</span>` : ended ? '<span class="pill bad">まだもらっていない</span>' : '';
  const pays = kPays(k.id, m).sort((a, b) => a.ts - b.ts).map(p => `<div class="fr"><span>🎉 ${md(p.date)} にもらった</span><span class="num">${yen(p.amt)}</span></div>`).join('');
  hero.style.setProperty('--kc', kCol(k));
  const stars = c.done.length ? '⭐'.repeat(Math.min(c.done.length, 15)) + (c.done.length > 15 ? ` <b>×${c.done.length}</b>` : '') : '';
  const msg = m > cm ? 'まだ始まっていない月です' : c.due && c.rest <= 0 ? 'おこづかい、もらったね！' : ended ? 'おうちの人から もらってね' : c.done.length ? 'その調子！ 月末にもらえるよ' : 'お手伝いしたら タップしよう';
  hero.innerHTML = `<div class="h2r"><span class="htl"><span class="av">${kAv(k)}</span><span><b>${esc(k.n)}</b><small>${Number(m.slice(5))}月のおこづかい</small></span></span>${st}</div>
    <div class="bank"><span class="pig" aria-hidden="true">👛</span><span class="big num" id="bigAmt">${yen(c.due)}</span></div>
    ${stars ? `<div class="stars" aria-label="お手伝い ${c.done.length}回">${stars}</div>` : ''}
    <div class="eq">${c.base ? `<span>基本のおこづかい</span><span class="num">${yen(c.base)}</span>` : ''}<span>おてつだい ${c.done.length}かい</span><span class="num">${yen(c.work)}</span>${c.bonus ? `<span>🃏 がんばりカード</span><span class="num">${yen(c.bonus)}</span>` : ''}${c.paid ? `<span>もらった</span><span class="num">−${yen(c.paid)}</span>` : ''}<span class="tot">${c.paid ? 'これからもらう' : '合計'}</span><span class="num tot">${yen(Math.max(0, c.paid ? c.rest : c.due))}</span></div>
    ${pays ? `<div class="pays">${pays}</div>` : ''}
    <p class="p">${msg}</p>${c.rest > 0 && m <= cm && (ended || dnum(mEnd(m)) - dnum(T) <= 2) ? '<div class="brow" style="margin-bottom:0"><button class="btn red" id="goPlan" style="flex:1">' + TRIO + ' わけかたを きめよう</button></div>' : ''}`;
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

// ---------- 3つのびん（つかう・ためる・ふやす）とおみせ：計算（Money Scope とこども用アプリで同じ） ----------
// 記録：bank {id, kid, jar:'s'(ためる)|'i'(ふやす), amt(入れたら+・出したら−), date, ts, memo, pid(支払いと一緒に入れた分)}
// ・ためる：月末にあるお金に、保護者が決めた利息（1か月あたり％、kid.rh=[{m, r}]）がつく
// ・ふやす：その月のはじめにあったお金が、株価指数（index.json。いまは日経平均）の月の変化と同じだけ増えたり減ったりする
// ・利息・増減は記録として保存せず、記録と株価データから毎回計算する（どの端末でも同じ結果になる）
const rateFor = (k, m) => { let r = 0; for (const e of [...(Array.isArray(k.rh) ? k.rh : [])].sort((a, b) => String(a.m).localeCompare(String(b.m)))) if (e.m <= m) r = Math.max(0, Number(e.r) || 0); return r; };
function jarCalc(k, bank, idx, payOk) {
  const es = bank.filter(x => !x.del && x.kid === k.id && (!x.pid || payOk(x.pid)) && /^\d{4}-\d{2}-\d{2}$/.test(x.date)).sort((a, b) => a.date.localeCompare(b.date) || (a.ts || 0) - (b.ts || 0));
  const cm = mk(today()), out = { s: 0, i: 0, put: 0, int: 0, gain: 0, hist: [], es };
  if (!es.length) return out;
  const by = {}; for (const x of es) (by[mk(x.date)] = by[mk(x.date)] || []).push(x);
  let s = 0, i = 0, put = 0;
  for (let m = mk(es[0].date); m <= cm; m = shiftM(m, 1)) {
    const a = idx && idx[m], b = idx && idx[shiftM(m, -1)], ret = a && b ? a / b - 1 : null;
    const gain = ret != null && i > 0 ? Math.round(i * ret) : 0; i += gain;
    let inS = 0, inI = 0;
    for (const x of by[m] || []) { const v = Number(x.amt) || 0; if (x.jar === 'i') { i += v; put += v; inI += v; } else { s += v; inS += v; } }
    const intr = m < cm && s > 0 ? Math.floor(s * rateFor(k, m) / 100) : 0; s += intr;
    out.hist.push({ m, s, i, int: intr, gain, ret, inS, inI });
    out.int += intr; out.gain += gain;
  }
  out.s = s; out.i = i; out.put = put; return out;
}
// おみせ：shop {id, kid, t:'sale'|'cost', n, amt, date, ts, ok(保護者が確かめた)}
function shopCalc(kid, shop, m) {
  const es = shop.filter(x => !x.del && x.kid === kid && (!m || mk(x.date) === m)), ok = es.filter(x => x.ok);
  const sale = ok.filter(x => x.t === 'sale').reduce((a, x) => a + (Number(x.amt) || 0), 0), cost = ok.filter(x => x.t === 'cost').reduce((a, x) => a + (Number(x.amt) || 0), 0);
  return { es, sale, cost, prof: sale - cost, wait: es.filter(x => !x.ok).length };
}
// 株価データ（同じサイトの okozukai/index.json。毎月 GitHub Actions で更新）
const IDX = { m: null, label: '日経平均株価', kid: 'にほんの かいしゃの かぶ（にっけいへいきん）', t: 0 };
function idxLoad(key) { try { const d = JSON.parse(localStorage.getItem(key) || 'null'); if (d && d.m) { IDX.m = d.m; IDX.label = d.label || IDX.label; IDX.kid = d.kid || IDX.kid; } } catch (_) {} }
async function idxFetch(url, key, after) {
  if (Date.now() - IDX.t < 6 * 3600e3) return; IDX.t = Date.now();
  try {
    const r = await fetch(url + '?d=' + today(), { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) return;
    const d = await r.json(); if (!d || typeof d.m !== 'object') return;
    const m = {}; for (const [k, v] of Object.entries(d.m)) if (/^\d{4}-\d{2}$/.test(k) && Number(v) > 0) m[k] = Number(v);
    const ch = JSON.stringify(m) !== JSON.stringify(IDX.m || {}); IDX.m = m; IDX.label = typeof d.label === 'string' ? d.label.slice(0, 40) : IDX.label; IDX.kid = typeof d.kid === 'string' ? d.kid.slice(0, 40) : IDX.kid;
    try { localStorage.setItem(key, JSON.stringify({ m, label: IDX.label, kid: IDX.kid })); } catch (_) {}
    if (ch && after) after();
  } catch (_) {}
}

// ---------- まなび：ちょきん（3つのびん）・おみせ・バッジ・クイズ ----------
const payOk = pid => O.pay.some(p => p.id === pid && !p.del);
const jarOf = k => jarCalc(k, O.bank, IDX.m, payOk);
const IDXN = () => /日経|にっけい/.test(IDX.label || '') ? 'にほんの かいしゃの かぶ' : /S&P/.test(IDX.label || '') ? 'アメリカの かいしゃの かぶ' : 'かぶ';
// 100えんが いくらに なったか（％は低学年にむずかしいので金額で言う）
const y100 = r => (100 * (1 + r)).toFixed(0) + 'えん';
const TRIO = '<span class="trio" aria-hidden="true">🛒' + PIG + '📈</span>';

// ちょきん
function renderBank() {
  const k = kidOf(S.kid); if (!k) return;
  const J = jarOf(k), cm = mk(today()), r = rateFor(k, cm), g = k.goal && Number(k.goal.amt) > 0 ? k.goal : null;
  for (const id of ['jSave', 'jInv', 'jPlan', 'jHist']) $('#' + id).style.setProperty('--kc', kCol(k));
  const pct = g ? Math.max(0, Math.min(100, Math.round(J.s / g.amt * 100))) : 0;
  $('#jSave').innerHTML = `<h2>${PIG} ためる びん</h2>
    <div class="bank"><span class="jem" aria-hidden="true">${PIG}</span><span class="big num">${yen(J.s)}</span></div>
    ${g ? `<div class="goal"><div class="gl"><span class="gem" aria-hidden="true">${esc(g.em || '🎁')}</span><b>${esc(g.n || 'ほしい もの')}</b><span class="num">${yen(g.amt)}</span></div>
      <div class="bar" role="progressbar" aria-label="ほしい ものまで" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
      <p class="p">${J.s >= g.amt ? '🎉 ほしい ものに とどいた！（もくひょう たっせい） おうちの人に はなしてね' : `あと <b class="num">${yen(g.amt - J.s)}</b>（${pct}%）`}</p></div>`
      : '<p class="p">🎯 ほしい もの（もくひょう）は、おうちの人と いっしょに きめてね</p>'}
    <p class="p">${r > 0 ? `🎁 100えん ためると、まいつき <b>${r}えん</b> の おまけ（りそく）が もらえるよ。こんげつの おわりに <b class="num">${yen(Math.floor(Math.max(0, J.s) * r / 100))}</b> ふえる よてい` : '🎁 ためて おくと つく おまけ（りそく）は、おうちの人が きめるよ'}</p>`;
  const st = J.i <= 0 ? '🌰' : J.i < 300 ? '🌱' : J.i < 1000 ? '🌿' : J.i < 3000 ? '🪴' : '🌳';
  const diff = J.i - J.put, last = [...J.hist].reverse().find(h => h.ret != null);
  const lm = last || (() => { const pm = shiftM(cm, -1), a = IDX.m && IDX.m[pm], b = IDX.m && IDX.m[shiftM(pm, -1)]; return a && b ? { m: pm, ret: a / b - 1, gain: 0 } : null; })();
  $('#jInv').innerHTML = `<h2>📈 ふやす びん</h2>
    <div class="bank"><span class="tree" aria-hidden="true">${st}</span><span class="big num">${yen(J.i)}</span></div>
    ${J.put > 0 || J.i > 0 ? `<div class="eq"><span>いれた おかね</span><span class="num">${yen(J.put)}</span><span class="tot">${diff >= 0 ? 'ふえた ぶん' : 'へった ぶん'}</span><span class="num tot ${diff > 0 ? 'good' : diff < 0 ? 'exp' : ''}">${diff > 0 ? '+' : ''}${yen(diff)}</span></div>` : '<p class="p">おうちの人が ふやすびんに おかねを いれると、ここで そだつよ</p>'}
    ${lm ? `<p class="p">${Number(lm.m.slice(5))}月は ${IDXN()}の ねだんが ${lm.ret >= 0 ? 'あがった 📈' : 'さがった 📉'}（100えんが <b>${y100(lm.ret)}</b>に）${lm.gain ? `。ふやすびんは <b class="num">${yen(Math.abs(lm.gain))}</b> ${lm.gain > 0 ? 'ふえたよ' : 'へったよ'}` : ''}</p>` : (IDX.m ? '' : '<p class="p">かぶの ねだんを しらべて いるよ…</p>')}
    ${invChart(J)}${retChips()}
    <p class="p">ふやすびんの おかねは、${esc(IDX.kid)}の ねだんと おなじように ふえたり へったり するよ。かぶは、かいしゃを おうえんする けん。かいしゃが げんきだと ねだんが あがるよ。へる ことも あるけど、ながく まつと ふえる ことが おおいよ。</p>`;
  renderPlan(k);
  const rows = [...J.hist].reverse().slice(0, 6).filter(h => h.inS || h.inI || h.int || h.gain);
  $('#jHist').innerHTML = '<h2>📒 びんの きろく</h2>' + (rows.map(h => `<div class="day"><span>${mlabel(h.m)}</span><span></span></div>`
    + (h.inS ? `<div class="fr"><span>${PIG} ためるびんに ${h.inS > 0 ? 'いれた' : 'だした'}</span><span></span><span class="num">${h.inS > 0 ? '+' : ''}${yen(h.inS)}</span></div>` : '')
    + (h.int ? `<div class="fr"><span>🎁 おまけ（りそく）</span><span></span><span class="num good">+${yen(h.int)}</span></div>` : '')
    + (h.inI ? `<div class="fr"><span>📈 ふやすびんに ${h.inI > 0 ? 'いれた' : 'だした'}</span><span></span><span class="num">${h.inI > 0 ? '+' : ''}${yen(h.inI)}</span></div>` : '')
    + (h.gain ? `<div class="fr"><span>${h.gain > 0 ? '📈 かぶの ねだんで ふえた' : '📉 かぶの ねだんで へった'}</span><span></span><span class="num ${h.gain > 0 ? 'good' : 'exp'}">${h.gain > 0 ? '+' : ''}${yen(h.gain)}</span></div>` : '')).join('')
    || '<p class="empty">まだ きろくが ないよ</p>');
}
function invChart(J) {
  let c = 0; const pu = J.hist.map(h => (c += h.inI)), h = J.hist.slice(-12), p = pu.slice(-12);
  if (h.length < 2) return '';
  const vs = h.map(x => x.i), W = 320, H = 120, mx = Math.max(1, ...vs, ...p), mn = Math.min(0, ...vs, ...p);
  const X = i => 10 + i * (W - 20) / (h.length - 1), Y = v => H - 18 - (v - mn) / (mx - mn || 1) * (H - 30);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="ふやすびんの うごき（さいきん ${h.length}か月）">
    <polyline class="cp" points="${p.map((v, i) => X(i) + ',' + Y(v)).join(' ')}"/><polyline class="ci" points="${vs.map((v, i) => X(i) + ',' + Y(v)).join(' ')}"/>
    <circle class="cd" cx="${X(h.length - 1)}" cy="${Y(vs[vs.length - 1])}" r="5"/>
    <text x="10" y="${H - 2}">${Number(h[0].m.slice(5))}月</text><text x="${W - 10}" y="${H - 2}" text-anchor="end">${Number(h[h.length - 1].m.slice(5))}月</text></svg>
    <div class="leg"><span class="lci">━ ふやすびん</span><span class="lcp">┅ いれた おかね</span></div>`;
}
function retChips() {
  if (!IDX.m) return '';
  const ms = Object.keys(IDX.m).sort().slice(-7), out = [];
  for (let j = 1; j < ms.length; j++) { const r = IDX.m[ms[j]] / IDX.m[ms[j - 1]] - 1; out.push(`<span class="rc ${r >= 0 ? 'up' : 'dn'}">${Number(ms[j].slice(5))}月 ${r >= 0 ? '▲' : '▼'}${Math.abs(r * 100).toFixed(1)}%</span>`); }
  return `<div class="rets" aria-label="${esc(IDX.kid)}の ねだんの うごき">${out.join('')}</div>`;
}
// おこづかいの わけかた（こどもが決めて、保護者が支払うときに使う）
const planStep = rest => rest >= 1000 ? 100 : 10;
function planTarget(k) { const u = unpaid().filter(x => x.k.id === k.id); return u.length ? u[0] : null; }
function renderPlan(k) {
  const el = $('#jPlan'), u = planTarget(k);
  if (!u) { el.innerHTML = `<h2>${TRIO} おこづかいの わけかた</h2><p class="p">おこづかいの日（つきの おわり）に、ここで「つかう・ためる・ふやす」の 3つの びんに わけるよ。</p><div class="jars3 mini"><div class="j3"><span class="jem">🛒</span><b>つかう</b><small>いま ほしい ものを かう</small></div><div class="j3"><span class="jem">${PIG}</span><b>ためる</b><small>ほしい ものの ために ためる</small></div><div class="j3"><span class="jem">📈</span><b>ふやす</b><small>かいしゃを おうえんして そだてる</small></div></div>`; return; }
  const pl = O.plan.find(x => x.id === k.id + ':' + u.m && !x.del) || { s: 0, i: 0 }, s = Math.min(pl.s || 0, u.rest), i = Math.min(pl.i || 0, u.rest - s), use = u.rest - s - i;
  const row = (j, em, n, v, ed) => `<div class="j3"><span class="jem" aria-hidden="true">${em}</span><b>${n}</b><span class="num jv">${yen(v)}</span>${ed ? `<span class="stp"><button class="sb" data-pj="${j}" data-d="-1" aria-label="${n}を へらす"${v <= 0 ? ' disabled' : ''}>−</button><button class="sb" data-pj="${j}" data-d="1" aria-label="${n}を ふやす"${use <= 0 ? ' disabled' : ''}>＋</button></span>` : '<small>のこり ぜんぶ</small>'}</div>`;
  el.innerHTML = `<h2>${TRIO} ${Number(u.m.slice(5))}月の おこづかい ${yen(u.rest)} を わけよう</h2>
    <div class="jars3">${row('u', '🛒', 'つかう', use, false)}${row('s', PIG, 'ためる', s, true)}${row('i', '📈', 'ふやす', i, true)}</div>
    <p class="p">きめたら おうちの人に みせてね。おうちの人が おこづかいを わたす ときに、この とおりに びんに いれるよ。</p>`;
}
function planBump(j, d) {
  const k = kidOf(S.kid), u = k && planTarget(k); if (!u) return;
  const id = k.id + ':' + u.m; let pl = O.plan.find(x => x.id === id);
  if (!pl) { pl = { id, kid: k.id, m: u.m, s: 0, i: 0 }; O.plan.push(pl); }
  delete pl.del; const st = planStep(u.rest), other = j === 's' ? (pl.i || 0) : (pl.s || 0);
  pl[j] = Math.max(0, Math.min(u.rest - other, (pl[j] || 0) + d * st)); pl.ts = Date.now(); reSave();
}

// おみせ
const SH_CH = { sale: ['かたたたき', 'おてがみ', 'しおり', 'え', 'おりがみ', 'マッサージ'], cost: ['かみ', 'ペン', 'シール', 'ざいりょう', 'どうぐ'] };
function renderShop() {
  const k = kidOf(S.kid); if (!k) return;
  const m = S.km, cm = mk(today()), C = shopCalc(k.id, O.shop, m), t = S.shT || 'sale';
  for (const id of ['shAdd', 'shSum', 'shLog']) $('#' + id).style.setProperty('--kc', kCol(k));
  const keep = document.activeElement && document.activeElement.id === 'shN';
  if (!keep) $('#shAdd').innerHTML = `<h2>${STALL} ${esc(k.n)}の おみせ</h2>
    <div class="seg"><button data-st="sale" aria-pressed="${t === 'sale'}">💴&nbsp;うれた！</button><button data-st="cost" aria-pressed="${t === 'cost'}">🛒&nbsp;ざいりょうを かった</button></div>
    <label class="flab" for="shN">${t === 'sale' ? 'なにが うれた？' : 'なにを かった？'}</label>
    <input class="inp" id="shN" maxlength="20" placeholder="${t === 'sale' ? 'かたたたき など' : 'かみ など'}">
    <div class="chips">${SH_CH[t].map(c => `<button data-sc="${c}">${c}</button>`).join('')}</div>
    <span class="flab">いくら？</span>
    <div class="amt num" id="shA">${yen(S.shA || 0)}</div>
    <div class="chips">${[10, 50, 100, 500].map(v => `<button class="num" data-sa="${v}">+${v}</button>`).join('')}<button data-sa="0">0に もどす</button></div>
    <div class="brow"><button class="btn red" id="shGo" style="flex:1"${m > cm ? ' disabled' : ''}>きろくする</button></div>`;
  else $('#shA').textContent = yen(S.shA || 0);
  if (!keep) $('#shN').value = S.shN || '';
  $('#shSum').innerHTML = `<h2>📊 ${Number(m.slice(5))}月の おみせ</h2>
    <div class="eq"><span>うれた おかね（うりあげ）</span><span class="num">${yen(C.sale)}</span><span>ざいりょうの おかね（ざいりょうひ）</span><span class="num">${C.cost ? '−' : ''}${yen(C.cost)}</span><span class="tot">のこった おかね（もうけ）</span><span class="num tot ${C.prof > 0 ? 'good' : C.prof < 0 ? 'exp' : ''}">${yen(C.prof)}</span></div>
    <p class="p">のこった おかね ＝ うれた おかね − ざいりょうの おかね</p>${C.wait ? `<p class="p">⏳ おうちの人の チェック まち ${C.wait}こ（チェック されると、のこった おかねに はいるよ）</p>` : ''}`;
  $('#shLog').innerHTML = '<h2>📝 おみせの きろく</h2>' + ([...C.es].sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts).map(x => `<div class="fr"><span>${x.t === 'sale' ? '💴' : '🛒'} ${esc(x.n)}<small>${md(x.date)} · ${x.ok ? '✅ チェック ずみ' : '⏳ チェック まち'}</small></span><span></span><span class="num ${x.t === 'sale' ? 'good' : ''}">${x.t === 'sale' ? '+' : '−'}${yen(x.amt)}</span></div>`).join('') || '<p class="empty">うれたら「うれた！」で きろくしよう</p>');
}
function shopAdd() {
  const k = kidOf(S.kid), t = S.shT || 'sale', amt = S.shA || 0; if (!k) return;
  if (!amt) return toast('いくらか えらんでね');
  const m = S.km, T = today(), n = (S.shN || '').trim().slice(0, 20) || (t === 'sale' ? 'うれた もの' : 'ざいりょう');
  const x = { id: newId(), kid: k.id, t, n, amt, date: mk(T) === m ? T : (m < mk(T) ? mEnd(m) : T), ts: Date.now(), ok: false };
  O.shop.push(x); S.shN = ''; S.shA = 0; const el = $('#shN'); if (el) { el.value = ''; el.blur(); } reSave();
  toast((t === 'sale' ? '💴 ' : '🛒 ') + n + ' ' + yen(amt) + ' を きろくしたよ', () => { x.del = 1; reSave(); });
}

// バッジ
const BADGES = [
  { id: 'c1', em: '🧹', n: 'はじめての おてつだい', how: 'おてつだいを 1かい', t: c => c.done >= 1 },
  { id: 'c10', em: '🌟', n: 'おてつだい 10かい', how: 'ぜんぶで 10かい', t: c => c.done >= 10 },
  { id: 'c50', em: '🏆', n: 'おてつだい 50かい', how: 'ぜんぶで 50かい', t: c => c.done >= 50 },
  { id: 'c100', em: '👑', n: 'おてつだい 100かい', how: 'ぜんぶで 100かい', t: c => c.done >= 100 },
  { id: 'p1', em: '👛', n: 'はじめての おこづかい', how: 'おこづかいを もらう', t: c => c.paid },
  { id: 's1', em: PIG, n: 'はじめての ちょきん', how: 'ためるびんに いれる', t: c => c.es.some(x => x.jar !== 'i' && x.amt > 0) },
  { id: 'in', em: '🎁', n: 'おまけを もらった', how: 'ためるびんに おまけ（りそく）が つく', t: c => c.J.int > 0 },
  { id: 'gl', em: '🎯', n: 'ほしい ものに とどいた', how: 'ためるびんが もくひょうの きんがくに なる', t: c => c.goal > 0 && c.J.s >= c.goal },
  { id: 'i1', em: '🌱', n: 'はじめての とうし', how: 'ふやすびんに いれる（とうし）', t: c => c.es.some(x => x.jar === 'i' && x.amt > 0) },
  { id: 'ig', em: '🌳', n: 'きが そだった', how: 'ふやすびんが いれた おかねより ふえる', t: c => c.J.put > 0 && c.J.i > c.J.put },
  { id: 'ih', em: '☔', n: 'へっても まった', how: 'かぶの ねだんが さがっても つづける', t: c => c.J.i > 0 && c.J.hist.some(h => h.gain < 0) },
  { id: 'sh', em: STALL, n: 'おみせ オープン', how: 'おみせで はじめて うれた', t: c => c.shop.some(x => x.ok && x.t === 'sale') },
  { id: 'pr', em: '💹', n: 'もうけが でた', how: 'うれた おかねが ざいりょうの おかねより おおい', t: c => c.prof },
  { id: 'g1', em: '🃏', n: 'がんばりカード', how: 'テストの がんばりで カードを もらう', t: c => c.cards > 0 },
  { id: 'qz', em: '🧠', n: 'クイズ まんてん', how: 'クイズで 3もん ぜんぶ せいかい', t: c => c.qz.some(q => q.best >= 3) },
  { id: 'q3', em: '📚', n: 'クイズ 3か月', how: '3つの つきで クイズに ちょうせん', t: c => c.qz.length >= 3 }
];
function badgeCtx(k) {
  const shop = live(O.shop).filter(x => x.kid === k.id), J = jarOf(k), ms = [...new Set(shop.map(x => mk(x.date)))];
  return { done: live(O.done).filter(x => x.kid === k.id).length, paid: live(O.pay).some(p => p.kid === k.id), J, es: J.es, goal: k.goal ? Number(k.goal.amt) || 0 : 0, shop, cards: cardCalc(k.id, O.card, mk(today())).n,
    prof: ms.some(m => shopCalc(k.id, O.shop, m).prof > 0), qz: Object.entries(O.qz || {}).filter(([key]) => key.startsWith(k.id + ':')).map(([, v]) => v) };
}
function earned(k) { const c = badgeCtx(k), e = new Set((O.bseen && O.bseen[k.id]) || []); for (const b of BADGES) if (b.t(c)) e.add(b.id); return e; }
function checkBadges() {
  const ks = kids(); if (!ks.length) return;
  if (!O.bseen) { O.bseen = {}; for (const k of ks) O.bseen[k.id] = [...earned(k)]; save(); return; }
  for (const k of ks) {
    const seen = O.bseen[k.id] || (O.bseen[k.id] = []), nw = [...earned(k)].filter(id => !seen.includes(id)); if (!nw.length) continue;
    seen.push(...nw); save();
    if (k.id === S.kid) { const b = BADGES.find(x => x.id === nw[nw.length - 1]); setTimeout(() => party(kAv(k) + ' ' + k.n, b.em, 'バッジ「' + b.n + '」 ゲット！'), 900); }
  }
}
// がんばりカード
function renderCard(k) {
  const el = $('#kCard'), C = cardCalc(k.id, O.card, mk(today())), have = C.n % CARD_N || (C.n ? CARD_N : 0), last = C.all[C.all.length - 1];
  el.style.setProperty('--kc', kCol(k));
  el.innerHTML = `<h2>🃏 がんばりカード <small class="num">ぜんぶで ${C.n}まい</small></h2>
    <div class="cslots">${Array.from({ length: CARD_N }, (_, i) => { const x = C.all[C.n - have + i]; return `<span class="cs${i < have ? ' on' : ''}">${i < have ? (CARD_R[x.r] || CARD_R.try)[0] : ''}</span>`; }).join('')}</div>
    <p class="p">${have && have < CARD_N ? `あと <b>${CARD_N - have}まい</b> で ${yen(CARD_Y)} もらえるよ` : C.n ? `${CARD_N}まい たまったね！ ${yen(CARD_Y)} が おこづかいに はいったよ。つぎの カードから また あつめよう` : `テストの ために がんばると、おうちの人が カードを くれるよ。${CARD_N}まい あつめると ${yen(CARD_Y)}`}</p>
    ${last ? `<div class="clast"><b>${(CARD_R[last.r] || CARD_R.try)[0]} ${(CARD_R[last.r] || CARD_R.try)[2]}</b>${last.memo ? `<span>「${esc(last.memo)}」</span>` : ''}<small>${md(last.date)} おうちの人より</small></div>` : ''}
    <p class="p">てんすうでは なくて、がんばった ことを みて くれる カードだよ。</p>`;
}
function renderBadge() {
  const k = kidOf(S.kid); if (!k) return;
  const e = earned(k);
  $('#bdg').innerHTML = `<h2>🏅 ${esc(k.n)}の バッジ <small>${[...e].filter(id => BADGES.some(b => b.id === id)).length} / ${BADGES.length}</small></h2>
    <div class="bgrid">${BADGES.map(b => `<div class="bd${e.has(b.id) ? ' on' : ''}"><span class="be" aria-hidden="true">${e.has(b.id) ? b.em : '❔'}</span><b>${b.n}</b><small>${b.how}</small></div>`).join('')}</div>`;
  renderCard(k); renderQuiz(k);
}

// クイズ（月に1回・3もん。こどもの記録から作る問題もまぜる）
const hnum = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const shuf = (a, r) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const QBANK = [
  ['おてつだいを たくさん すると、おこづかいは どうなる？', ['ふえる', 'へる', 'かわらない'], 'はたらくと、その ぶん おかねが もらえるよ。おとなも はたらいて「きゅうりょう」を もらっているよ。'],
  ['はたらいて もらう おかねを なんと いう？', ['きゅうりょう', 'おつり', 'おとしだま'], 'おとなは かいしゃや おみせで はたらいて、きゅうりょうを もらうよ。'],
  ['ぎんこうに あずけた おかねに つく「おまけ」の なまえは？', ['りそく', 'おつり', 'ぜいきん'], 'あずけて おくと、おまけ（りそく）が ついて すこし ふえるよ。'],
  ['おまけ（りそく）が つく とき、ながく あずけるほど おかねは？', ['どんどん ふえる', 'へっていく', 'かわらない'], 'おまけにも おまけが つくから、ながく まつほど ふえるよ。'],
  ['ふやすびん（かぶ）の おかねは どうなる？', ['ふえたり へったり する', 'ぜったい ふえる', 'ぜったい へらない'], 'かぶは、かいしゃを おうえんする けん。かいしゃが げんきか どうかで ねだんが かわるよ。'],
  ['かぶの ねだんが さがって おかねが へったら、どうする？', ['あわてずに ながく まつ', 'すぐに ぜんぶ だす', 'なきながら わすれる'], 'ながい めで みると、かぶは ふえて きた ことが おおいよ。'],
  ['おみせで のこった おかね（もうけ）は どう けいさんする？', ['うれた おかね − ざいりょうの おかね', 'うれた おかね ＋ ざいりょうの おかね', 'ざいりょうの おかね だけ'], 'うれた おかね（うりあげ）から ざいりょうの おかね（ざいりょうひ）を ひいた のこりが、もうけだよ。'],
  ['ざいりょうの おかねが ふえると、のこる おかね（もうけ）は？', ['へる', 'ふえる', 'かわらない'], 'つかう おかねが ふえると、のこる おかねが へるよ。'],
  ['おみせで たくさん うれる ために できる ことは？', ['かう ひとが よろこぶ ものを かんがえる', 'ねだんを すごく たかく する', 'だまって まつ'], 'あいての ほしい ものを かんがえるのが、おみせの コツだよ。'],
  ['100えんの おかしを 3こ かうと いくら？', ['300えん', '103えん', '30えん'], '100えんが 3かいで 300えんだね。'],
  ['ほしい ものが ある とき、さいしょに する ことは？', ['ほんとうに ほしいか かんがえる', 'すぐ かう', 'ともだちの まねを する'], 'ちょっと まって かんがえると、むだづかいが へるよ。'],
  ['おこづかいを 3つの びんに わける いいところは？', ['いまも さきも たのしめる', 'すぐ なくなる', 'かぞえやすい だけ'], 'つかう・ためる・ふやすで、いまの たのしみと さきの たのしみを どっちも だいじに できるよ。'],
  ['1000えん ためたい。まいつき 100えん ためると なんかげつ？', ['10かげつ', '1かげつ', '100かげつ'], '100えんが 10かいで 1000えんだね。'],
  ['おみせで なにを うるか・いくらに するかを きめる ことを なんと いう？', ['けいえい', 'ちょきん', 'おつかい'], 'おみせを じぶんで うごかす ことを「けいえい」と いうよ。']
].map(([q, a, why]) => ({ q, a, why }));
function quizFor(k, m) {
  const r = rng(hnum(k.id + m)), pm = shiftM(m, -1), J = jarOf(k), g = k.goal && Number(k.goal.amt) > 0 ? k.goal : null, mine = [];
  if (g && J.s < g.amt) { const c = g.amt - J.s; mine.push({ q: `${g.em || '🎁'}${g.n || 'ほしい もの'}（${yen(g.amt)}）まで、ためるびんは あと いくら？`, a: [yen(c), yen(g.amt), yen(c + 100)], why: `${yen(g.amt)} − いま ${yen(J.s)} ＝ ${yen(c)} だよ。` }); }
  const h = J.hist.find(x => x.m === pm);
  if (h && h.ret != null && J.i > 0) mine.push({ q: `${Number(pm.slice(5))}月、ふやすびんは どうなった？`, a: h.gain > 0 ? ['ふえた', 'へった', 'かわらない'] : h.gain < 0 ? ['へった', 'ふえた', 'かわらない'] : ['かわらない', 'ふえた', 'へった'], why: `${IDXN()}の ねだんが ${h.ret >= 0 ? 'あがった' : 'さがった'}からだよ（100えんが ${y100(h.ret)}に）。` });
  const n = live(O.done).filter(x => x.kid === k.id && mk(x.date) === pm).length;
  if (n > 0) mine.push({ q: `${Number(pm.slice(5))}月は おてつだいを なんかい した？`, a: [n + 'かい', (n + 3) + 'かい', Math.max(0, n - 2) === n ? (n + 1) + 'かい' : Math.max(0, n - 2) + 'かい'], why: `「きろく」を みると わかるよ。${n}かいも がんばったね！` });
  const sc = shopCalc(k.id, O.shop, pm);
  if (sc.sale > 0 && sc.cost > 0) mine.push({ q: `${Number(pm.slice(5))}月は、うれた おかね ${yen(sc.sale)}、ざいりょうの おかね ${yen(sc.cost)}。のこった おかね（もうけ）は？`, a: [yen(sc.prof), yen(sc.sale + sc.cost), yen(sc.sale)], why: `${yen(sc.sale)} − ${yen(sc.cost)} ＝ ${yen(sc.prof)} だよ。` });
  const qs = [...shuf(mine, r).slice(0, 2)]; for (const q of shuf(QBANK, r)) { if (qs.length >= 3) break; qs.push(q); }
  return qs.map(q => { const o = shuf(q.a.map((t, i) => ({ t, ok: i === 0 })), r); return { q: q.q, a: o.map(x => x.t), c: o.findIndex(x => x.ok), why: q.why }; });
}
function renderQuiz(k) {
  const el = $('#qz'), m = mk(today()), key = k.id + ':' + m, rec = (O.qz || {})[key], z = S.qz && S.qz.key === key ? S.qz : null;
  if (!z) {
    el.innerHTML = `<h2>🧠 ${Number(m.slice(5))}月の おかね クイズ</h2>` + (rec ? `<p class="qres">${'⭐'.repeat(rec.last)}${'☆'.repeat(3 - rec.last)}</p><p class="p" style="text-align:center">こんかいは 3もん ちゅう ${rec.last}もん せいかい${rec.best >= 3 ? '（まんてん とったよ！）' : ''}</p><div class="brow"><button class="btn" id="qzGo" style="flex:1">もういちど ちょうせん</button></div>`
      : '<p class="p">はたらく・ためる・ふやす・おみせ の クイズ。3もん あるよ。</p><div class="brow"><button class="btn red" id="qzGo" style="flex:1">はじめる</button></div>');
    return;
  }
  const q = z.qs[z.i];
  el.innerHTML = `<h2>🧠 クイズ <small>${z.i + 1} / ${z.qs.length}</small></h2><p class="qq">${esc(q.q)}</p>
    <div class="qa">${q.a.map((t, i) => `<button data-qa="${i}"${z.ans != null ? ' disabled' : ''} class="${z.ans != null ? (i === q.c ? 'ok' : i === z.ans ? 'ng' : '') : ''}">${esc(t)}</button>`).join('')}</div>
    ${z.ans != null ? `<p class="qf">${z.ans === q.c ? '⭕ せいかい！' : '❌ ざんねん…'}</p><p class="p">${esc(q.why)}</p><div class="brow"><button class="btn red" id="qzNext" style="flex:1">${z.i + 1 < z.qs.length ? 'つぎへ' : 'けっかを みる'}</button></div>` : ''}`;
}
function quizClick(b) {
  const k = kidOf(S.kid); if (!k) return; const m = mk(today()), key = k.id + ':' + m;
  if (b.id === 'qzGo') { S.qz = { key, qs: quizFor(k, m), i: 0, sc: 0, ans: null }; return renderQuiz(k); }
  const z = S.qz; if (!z || z.key !== key) return;
  if (b.dataset.qa != null && z.ans == null) { z.ans = Number(b.dataset.qa); if (z.ans === z.qs[z.i].c) z.sc++; return renderQuiz(k); }
  if (b.id === 'qzNext') {
    if (z.i + 1 < z.qs.length) { z.i++; z.ans = null; return renderQuiz(k); }
    O.qz = O.qz || {}; const old = O.qz[key]; O.qz[key] = { last: z.sc, best: Math.max(z.sc, old ? old.best : 0), at: Date.now() }; S.qz = null; save();
    if (z.sc === 3) party(kAv(k) + ' ' + k.n, '⭐⭐⭐', 'クイズ まんてん！');
    render();
  }
}

// 下のタブ・まなびの画面の操作
$('#tabs').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { S.view = b.dataset.v; S.qz = null; render(); scrollTo(0, 0); } });
$('#due').addEventListener('click', e => { const b = e.target.closest('#goPlan'); if (b) { S.kid = b.dataset.k || S.kid; S.view = 'bank'; render(); scrollTo(0, 0); } });
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.id === 'goPlan' && b.closest('#v-main')) { S.view = 'bank'; render(); scrollTo(0, 0); return; }
  if (b.closest('#v-bank') && b.dataset.pj) return planBump(b.dataset.pj, Number(b.dataset.d));
  if (b.closest('#v-shop')) {
    if (b.dataset.st) { S.shT = b.dataset.st; S.shN = ''; const el = $('#shN'); if (el) el.blur(); return renderShop(); }
    if (b.dataset.sc) { S.shN = b.dataset.sc; const el = $('#shN'); if (el) { el.value = S.shN; el.blur(); } return; }
    if (b.dataset.sa) { const v = Number(b.dataset.sa); S.shA = v ? Math.min(99999, (S.shA || 0) + v) : 0; $('#shA').textContent = yen(S.shA); return; }
    if (b.id === 'shGo') return shopAdd();
  }
  if (b.closest('#qz')) return quizClick(b);
});
document.addEventListener('input', e => { if (e.target.id === 'shN') S.shN = e.target.value; });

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
function party(who, amt, sub) {
  const el = document.createElement('div'); el.className = 'party'; el.setAttribute('role', 'status');
  el.innerHTML = `<div class="pbox"><div class="pe">🎉</div><b>${esc(who)}</b><div class="pa num">${/^<svg/.test(amt) ? amt : esc(amt)}</div><div class="pt">${esc(sub || 'おこづかい、どうぞ！')}</div></div>`;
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
const SY = { ticking: false, last: 0, err: '', timer: null, paid: [], card: [] };
const SY_ARR = { k: 'kids', c: 'chores', d: 'done', p: 'pay', b: 'bank', s: 'shop', l: 'plan', g: 'card' };
const syS = () => O && O._sync;
const syLive = () => { const s = syS(); return !!(s && s.st === 'ok' && !s.init); };
function syUnits() {
  const u = {};
  for (const [p, n] of Object.entries(SY_ARR)) for (const x of O[n]) u[p + ':' + x.id] = x;
  return u;
}
// こどもアカウントが送るのは、お手伝いの記録（d:）・おみせの記録（s:）・おこづかいの分け方（l:）だけ。管理アカウントは全部
const syMine = k => !!(O && O.adm) || /^(d|s|l):/.test(k);
function syPut(k, v) {
  const i = k.indexOf(':'), p = i < 0 ? k : k.slice(0, i), id = i < 0 ? '' : k.slice(i + 1);
  if (SY_ARR[p]) { if (!v || typeof v !== 'object') return; const a = O[SY_ARR[p]], j = a.findIndex(x => x.id === id);
    if (p === 'p' && !v.del && (j < 0 || a[j].del)) SY.paid.push(v);
    if (p === 'g' && !v.del && (j < 0 || a[j].del)) SY.card.push(v);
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
  if (n || s.init) { const keep = O._sync; O = normalize(O); O._sync = keep; }
  if (s.init) {
    // 参加した直後に受け取った支払いは、お祝いしない（整えたあとの形で覚えるので、受け取ったものを送り返さない）
    const u = syUnits();
    for (const k in u) if (!(k in s.h)) s.h[k] = fnv(JSON.stringify(u[k]));
    s.init = false; SY.paid = []; SY.card = []; n++;
  }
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
    const p = SY.paid.filter(x => kidOf(x.kid) && !isAdm()); SY.paid = [];
    if (p.length) { const x = p[p.length - 1], k = kidOf(x.kid); S.kid = k.id; S.km = x.m; render(); party(kAv(k) + ' ' + k.n, yen(p.filter(y => y.kid === k.id).reduce((a, y) => a + y.amt, 0))); }
    // がんばりカードが届いたら、カードのお祝い（支払いのお祝いと重なるときは少しあとで）
    const g = SY.card.filter(x => kidOf(x.kid) && !isAdm()); SY.card = [];
    if (g.length) { const x = g[g.length - 1], k = kidOf(x.kid), n = cardCalc(k.id, O.card, mk(today())).n, rr = CARD_R[x.r] || CARD_R.try;
      setTimeout(() => { S.kid = k.id; render(); party(kAv(k) + ' ' + k.n, rr[0] + ' がんばりカード', n % CARD_N === 0 ? `${CARD_N}まい たまった！ ${yen(CARD_Y)} プラス` : rr[2] + '！'); }, p.length ? 2800 : 0); }
  }
}
function syLater(ms) { clearTimeout(SY.timer); SY.timer = setTimeout(() => syTick(), ms); }
// かんたんコード（Money Scope の招待で出る8文字）から、長い招待コードを受け取る（Money Scope と同じ決め方）
const isPair = v => /^[A-Za-z0-9]{4}[\s-]?[A-Za-z0-9]{4}$/.test(String(v).trim());
async function pairKeys(code) {
  const n = String(code).toUpperCase().replace(/[^A-Z0-9]/g, ''), h = async l => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(l + n)));
  return { room: u64((await h('okz-pair-room:')).subarray(0, 16)), tk: u64(await h('okz-pair-tk:')), sec: u64(await h('okz-pair-key:')) };
}
async function syJoin(code, name) {
  let pk = null;
  if (isPair(code)) {
    try { pk = await pairKeys(code); const r = await api(pk, 'pull', { after: -1 }, 'GET'); if (!r.snap) throw new Error('none'); code = (await unseal(pk, INFO_OKZ, r.snap.ct)).code || ''; }
    catch (e) { toast(e.status === 401 || e.message === 'none' ? 'かんたんコードがちがうか、もう使われています。Money Scope で新しいコードを出してください' : '通信できませんでした。インターネットにつながっているか確認してください'); return false; }
  }
  if (/MS1-/.test(code)) { toast('これは家計簿の共有のコードです。Money Scope の「おこづかい → こども用タブレット」で出したコード（OK1-）を貼り付けてください'); return false; }
  const c = parseCode(code, 'OK1'); if (!c) { toast('招待コードの形が正しくありません'); return false; }
  O._sync = { room: c.room, sec: c.sec, tk: rnd(32), id: rnd(9), st: 'pending', seq: -1, h: {}, t: {}, q: [], init: false };
  const s = O._sync;
  try { await api(s, 'join', { inv: c.inv, tk: s.tk, id: s.id, nm: await seal(s, INFO_OKZ, name) }); }
  catch (e) { delete O._sync; toast(e.code === 'invite' ? 'この招待コードは使えません（期限切れか使用済み）。新しいコードを出してください' : e.code === 'full' ? 'これ以上参加できません' : '参加できませんでした（通信を確認してください）'); return false; }
  if (pk) api(pk, 'leave', {}).catch(() => {}); // かんたんコードは1回だけ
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
      <ol class="p" style="padding-left:1.2em;margin:4px 0 8px"><li>保護者の Money Scope で「おこづかい」タブを開く</li><li>「こども用タブレット」の「タブレットを招待」を押す</li><li>出てきた「かんたんコード」（8文字）を下に打ちこむか、招待コード（OK1- で始まる）を貼り付けて「つなぐ」</li><li>Money Scope に出る「許可」を押す</li></ol>
      <label class="flab" for="yName">この端末の名前</label><input class="inp" id="yName" maxlength="20" placeholder="例：リビングのタブレット">
      <label class="flab" for="yCode">招待コード</label><textarea class="inp" id="yCode" rows="3" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="かんたんコード（例：K7MP-3XQA）または OK1- で始まるコード"></textarea>
      <div class="brow"><button class="btn sm" id="yPaste">貼り付け</button><button class="btn red" id="yJoinGo">つなぐ</button></div>`;
    $('#yName').value = keepNm; $('#yCode').value = keepCode;
    return;
  }
  if (s.st === 'pending') { box.innerHTML = `<p class="p"><b>許可を待っています</b><br>Money Scope の「おこづかい → こども用タブレット」で「許可」を押してください。</p><div class="brow"><button class="btn sm" id="yCheck">確認する</button><button class="btn sm" id="yLeave">取り消す</button></div>`; return; }
  if (O.adm) {
    const st = SY.err === 'offline' ? 'オフライン（つながったら送ります）' : SY.err ? '同期できませんでした（あとでもう一度試します）' : SY.last ? '同期済み ' + new Date(SY.last).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }) : '同期中…';
    box.innerHTML = `<p class="p ${SY.err ? 'exp' : ''}"><b>👪 管理アカウント（おうちの人）</b><br>Money Scope から開いています。${st}${s.q.length ? ' · 未送信 ' + s.q.length + '件' : ''}</p>
      <p class="p">支払い・記録の取り消し・設定は、ここでも Money Scope の「おこづかい」タブでもできます。どちらで変えても同じ内容になります。タブレットはこどもアカウントのままです。</p>
      <div class="brow"><a class="btn sm" href="../">Money Scope にもどる</a></div>`;
    return;
  }
  const st = SY.err === 'offline' ? 'オフライン（つながったら送ります）' : SY.err ? '同期できませんでした（あとでもう一度試します）' : SY.last ? '同期済み ' + new Date(SY.last).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }) : '同期中…';
  box.innerHTML = `<p class="p ${SY.err ? 'exp' : ''}"><b>Money Scope とつながっています</b><br>${st}${s.q.length ? ' · 未送信 ' + s.q.length + '件' : ''}</p>
    <p class="p">こども・お手伝い・金額の変更、支払い、記録の取り消しは、保護者の Money Scope の「おこづかい」タブで行います。この端末のつながりを外すのも Money Scope からです。</p>`;
}
{ const base = renderSync; renderSync = function () { const box = $('#syncBox'), busy = box.contains(document.activeElement) && document.activeElement.matches('input,textarea'); base(); if (!busy && !box.querySelector('.probe')) box.insertAdjacentHTML('beforeend', probeHtml()); }; }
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

// ---------- 管理アカウント（おうちの人）：親の iPhone で Money Scope から開いたときだけ使える ----------
// Money Scope が「こども用の共有」の鍵をこの端末の中で渡す（okz:admin）。タブレットには渡らないので、タブレットはこどもアカウントだけ
// 管理アカウントでできること（Money Scope の「おこづかい」タブと同じ）：支払い・記録の取り消し・びん・おみせの確認・がんばりカード・こどもとお手伝いの設定
// 支払いの家計簿への記録は、Money Scope が受け取ったときに自動で作る
const RATES = [0, 1, 2, 3, 5, 10];
const GOAL_EM = ['🎁', '🎮', '🧸', '📚', '⚽', '🚲', '🎨', '🎧', '👟', '🎒', '🍰', '🐶'];
const CH_EM = ['🍽️', '👕', '🛁', '🗑️', '🛒', '🧹', '🍳', '🐶', '🌻', '🛏️', '👟', '📚', '🧺', '🪴', '🚗', '🧽', '🪥', '🎒', '🧸', '⭐'];
const isAdm = () => !!(O && O.adm) && S.acct === 'adm';
const digits = v => Math.max(0, Math.round(Number(String(v ?? '').replace(/[^\d]/g, '')) || 0));
const nf = n => n ? Number(n).toLocaleString('ja-JP') : '';
const busy = id => { const el = $('#' + id), a = document.activeElement; return !!(el && a && el.contains(a) && a.matches('input,select,textarea')); };
// Money Scope から渡された鍵で、この端末を管理アカウントにする
function admTake() {
  let h = null; try { h = JSON.parse(LS.get('okz:admin') || 'null'); } catch (_) {}
  const ok = h && typeof h === 'object' && [h.room, h.sec, h.tk, h.id].every(v => typeof v === 'string' && v.length >= 8);
  if (!ok) { if (O.adm) { O.adm = false; S.acct = 'kid'; flush(); } return false; }
  const s = O._sync;
  if (!s || s.room !== h.room || s.tk !== h.tk || s.st === 'gone') {
    O = blank();
    // 送るときの端末名は Money Scope と分ける（同じ名前だと、お互いの変更を自分の変更だと思って読み飛ばすため）
    O._sync = { room: h.room, sec: h.sec, tk: h.tk, id: h.id + '-a', st: 'ok', seq: -1, h: {}, t: {}, q: [], init: true };
  }
  O.adm = true; flush(); return true;
}
function renderAcct() {
  const el = $('#acct'); el.hidden = !(O && O.adm); if (el.hidden) return;
  for (const b of el.querySelectorAll('[data-acct]')) b.setAttribute('aria-pressed', b.dataset.acct === S.acct);
}
// 入力途中の欄は、同期などで描き直しても消さない（こどもを切り替えたら、そのこどもの欄は空にする）
const A_SET = ['aKn', 'aKb', 'aHn', 'aHa'], A_KID = ['aJa', 'aJm', 'aCm'];
function renderAdm() {
  const keep = {}; for (const id of A_SET.concat(S.akid === S.kid ? A_KID : [])) { const el = $('#' + id); if (el && el.value) keep[id] = el.value; }
  S.akid = S.kid;
  renderAdm0();
  for (const id in keep) { const el = $('#' + id); if (el) el.value = keep[id]; }
}
function renderAdm0() {
  const ks = kids(), k = kidOf(S.kid), m = S.km, cm = mk(today()), s = syS();
  $('#aWait').hidden = !(s && s.init);
  for (const id of ['aPay', 'aLog', 'aJar', 'aShop', 'aCard']) { const el = $('#' + id); el.hidden = !k; if (k) el.style.setProperty('--kc', kCol(k)); }
  renderASet(ks);
  if (!k) return;
  renderAPay(k, m, cm); renderALog(k, m); renderAJar(k, cm); renderAShop(k, m); renderACard(k);
}
function renderAPay(k, m, cm) {
  if (busy('aPay')) return;
  const c = kCalc(k, m), pays = kPays(k.id, m).sort((a, b) => a.ts - b.ts), canPay = c.rest > 0 && m <= cm;
  const pl = live(O.plan).find(x => x.id === k.id + ':' + m), ps = pl ? Math.min(pl.s || 0, c.rest) : 0, pi = pl ? Math.min(pl.i || 0, c.rest - ps) : 0;
  $('#aPay').innerHTML = `<h2>👛 ${esc(k.n)}の${Number(m.slice(5))}月のおこづかい</h2>
    <div class="bank"><span class="big num">${yen(c.due)}</span></div>
    <div class="eq">${c.base ? `<span>基本のおこづかい</span><span class="num">${yen(c.base)}</span>` : ''}<span>お手伝い ${c.done.length}回</span><span class="num">${yen(c.work)}</span>${c.bonus ? `<span>🃏 がんばりカード</span><span class="num">${yen(c.bonus)}</span>` : ''}${c.paid ? `<span>支払い済み</span><span class="num">−${yen(c.paid)}</span>` : ''}<span class="tot">${c.paid ? 'これから支払う' : '合計'}</span><span class="num tot">${yen(Math.max(0, c.rest))}</span></div>
    ${pays.map(p => `<div class="fr"><span>🎉 ${md(p.date)} に支払い<small>${p.iid ? '家計簿に記録済み' : '家計簿へは Money&nbsp;Scope を開いたときに記録'}</small></span><span class="num">${yen(p.amt)}</span><button class="x" data-apx="${esc(p.id)}" aria-label="この支払いを取り消す">×</button></div>`).join('')}
    ${canPay ? `<div class="asplit"><b>${yen(c.rest)} の分け方</b><small>${pl ? 'こどもが決めた分け方です' : 'こどもと相談して決めます'}</small>
      <div class="arow2"><label><span>${PIG} ためる</span><input class="inp r num" id="aS" inputmode="numeric" value="${nf(ps)}" placeholder="0"></label><label><span>📈 ふやす</span><input class="inp r num" id="aI" inputmode="numeric" value="${nf(pi)}" placeholder="0"></label></div>
      <p class="p" id="aU" data-rest="${c.rest}">🛒 つかう（現金で渡す）：${yen(c.rest - ps - pi)}</p>
      <div class="brow" style="margin-bottom:0"><button class="btn red" id="aPayGo" style="flex:1">${yen(c.rest)} を支払う</button></div>
      <p class="p">家計簿には全額が「おこづかい」の支出として記録されます（Money&nbsp;Scope を開いたときに自動で）。</p></div>`
      : `<p class="p">${m > cm ? 'まだ始まっていない月です' : c.due ? 'この月は支払い済みです' : 'この月のおこづかいはまだありません'}</p>`}`;
}
function renderALog(k, m) {
  const c = kCalc(k, m), g = {};
  for (const x of [...c.done].sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts)) (g[x.date] = g[x.date] || []).push(x);
  $('#aLog').innerHTML = `<h2>📝 お手伝いの記録<small>${c.done.length}回</small></h2>` + (Object.keys(g).map(d => `<div class="day"><span>${dlabel(d)}</span><span class="num">${yen(g[d].reduce((s, x) => s + x.amt, 0))}</span></div>`
    + g[d].map(x => `<div class="fr"><span>${esc(x.n)}</span><span class="num">${yen(x.amt)}</span><button class="x" data-adx="${esc(x.id)}" aria-label="${esc(x.n)}の記録を取り消す">×</button></div>`).join('')).join('') || '<p class="empty">まだ記録がありません（こどもの画面でタップすると記録されます）</p>');
}
function renderAJar(k, cm) {
  if (busy('aJar')) return;
  const J = jarOf(k), r = rateFor(k, cm), g = k.goal || {}, open = $('#aJset') ? $('#aJset').open : false;
  const es = [...J.es].sort((a, b) => b.date.localeCompare(a.date) || (b.ts || 0) - (a.ts || 0)).slice(0, 8);
  $('#aJar').innerHTML = `<h2>${PIG} びん（ためる・ふやす）</h2>
    <div class="eq"><span>${PIG} ためる（利息 ${r ? '月' + r + '%' : 'なし'}）</span><span class="num">${yen(J.s)}</span><span>📈 ふやす（入れた額 ${yen(J.put)}）</span><span class="num">${yen(J.i)}</span>${g.amt ? `<span>🎯 目標：${esc(g.em || '🎁')} ${esc(g.n || '')}</span><span class="num">${yen(g.amt)}</span>` : ''}</div>
    <span class="flab">びんに入れる・出す（お年玉など）</span>
    <div class="arow3"><select class="inp" id="aJj" aria-label="びん"><option value="s">ためる</option><option value="i">ふやす</option></select><select class="inp" id="aJd" aria-label="入れる・出す"><option value="1">入れた</option><option value="-1">出した</option></select><input class="inp r num" id="aJa" inputmode="numeric" placeholder="金額" aria-label="金額"><button class="btn red sm" id="aJgo">記録</button></div>
    <input class="inp" id="aJm" maxlength="20" placeholder="メモ（例：お年玉）" aria-label="メモ" style="margin-top:8px">
    ${es.map(x => `<div class="fr"><span>${x.jar === 'i' ? '📈' : PIG} ${esc(x.memo || (x.amt > 0 ? '入れた' : '出した'))}<small>${md(x.date)}${x.pid ? ' · 支払いと一緒に記録' : ''}</small></span><span class="num">${x.amt > 0 ? '+' : ''}${yen(x.amt)}</span>${x.pid ? '<span></span>' : `<button class="x" data-ajx="${esc(x.id)}" aria-label="この記録を消す">×</button>`}</div>`).join('')}
    <details class="aset" id="aJset"${open ? ' open' : ''}><summary>目標と利息の設定</summary>
      <span class="flab">目標（ほしいもの）</span>
      <div class="arow4"><select class="inp aem" id="aGe" aria-label="目標の絵">${GOAL_EM.map(a => `<option${a === (g.em || '🎁') ? ' selected' : ''}>${a}</option>`).join('')}</select><input class="inp" id="aGn" maxlength="12" value="${esc(g.n || '')}" placeholder="例：ゲーム" aria-label="目標の名前"><input class="inp r num" id="aGa" inputmode="numeric" value="${nf(g.amt)}" placeholder="金額" aria-label="目標の金額"></div>
      <label class="flab" for="aRate">ためるびんの利息（1か月あたり）</label>
      <select class="inp" id="aRate">${RATES.map(v => `<option value="${v}"${v === r ? ' selected' : ''}>${v ? '月 ' + v + '%（100円で ' + v + '円）' : 'なし'}</option>`).join('')}</select>
    </details>`;
}
function renderAShop(k, m) {
  const C = shopCalc(k.id, O.shop, m), es = [...C.es].sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts);
  $('#aShop').innerHTML = `<h2>${STALL} おみせ（${Number(m.slice(5))}月）${C.wait ? `<small class="exp">確認待ち ${C.wait}</small>` : ''}</h2>
    ${es.length ? `<div class="eq"><span>売上</span><span class="num">${yen(C.sale)}</span><span>材料費</span><span class="num">${C.cost ? '−' : ''}${yen(C.cost)}</span><span class="tot">もうけ</span><span class="num tot">${yen(C.prof)}</span></div>`
      + es.map(x => `<div class="fr fr3"><span>${x.t === 'sale' ? '💴 売上' : '🛒 材料費'}：${esc(x.n)}<small>${md(x.date)}${x.ok ? ' · 確認済み' : ''}</small></span><span class="num">${x.t === 'sale' ? '+' : '−'}${yen(x.amt)}</span><span class="nw">${x.ok ? '' : `<button class="btn sm red" data-aqok="${esc(x.id)}">確認</button>`}<button class="x" data-aqx="${esc(x.id)}" aria-label="この記録を消す">×</button></span></div>`).join('')
      : '<p class="p">こどもが「おみせ」で記録した売上・材料費がここに出ます。「確認」すると、もうけの計算に入ります。</p>'}`;
}
function renderACard(k) {
  if (busy('aCard')) return;
  const C = cardCalc(k.id, O.card, mk(today())), have = C.n % CARD_N || (C.n ? CARD_N : 0), r = S.acr || 'prep';
  $('#aCard').innerHTML = `<h2>🃏 がんばりカード（テスト）<small class="num">${have} / ${CARD_N}</small></h2>
    <p class="p">点数ではなく、テストへの取り組み方を認めて渡します。${CARD_N}枚で ${yen(CARD_Y)} をその月に足します。</p>
    <div class="chips acrs">${Object.entries(CARD_R).map(([key, v]) => `<button data-acr="${key}" aria-pressed="${key === r}">${v[0]} ${v[1]}</button>`).join('')}</div>
    <input class="inp" id="aCm" maxlength="40" placeholder="ひとこと（ひらがなで）" aria-label="ひとこと">
    <div class="brow" style="margin-bottom:0"><button class="btn red" id="aCgo" style="flex:1">${esc(k.n)} にカードを渡す</button></div>
    ${[...C.all].reverse().slice(0, 6).map(x => `<div class="fr"><span>${(CARD_R[x.r] || CARD_R.try)[0]} ${(CARD_R[x.r] || CARD_R.try)[1]}<small>${md(x.date)}${x.memo ? ' · ' + esc(x.memo) : ''}</small></span><span></span><button class="x" data-acx="${esc(x.id)}" aria-label="このカードを消す">×</button></div>`).join('')}`;
}
function renderASet(ks) {
  if (busy('aSet')) return;
  const el = $('#aSet'), open = $('#aSetG') ? $('#aSetG').open : !ks.length;
  el.innerHTML = `<details class="aset" id="aSetG"${open ? ' open' : ''}><summary>⚙️ こども・お手伝いの設定<small>${ks.length}人・${chores().length}種類</small></summary>
    <span class="flab">こども（名前・基本のおこづかい／月）</span>
    ${ks.map(k => `<div class="arow"><select class="inp aem" data-akav="${esc(k.id)}" aria-label="${esc(k.n)}のアイコン">${AV.map(a => `<option${a === kAv(k) ? ' selected' : ''}>${a}</option>`).join('')}</select><input class="inp" data-akn="${esc(k.id)}" maxlength="10" value="${esc(k.n)}" aria-label="名前"><input class="inp r num" data-akb="${esc(k.id)}" inputmode="numeric" value="${nf(k.base)}" placeholder="0" aria-label="基本のおこづかい"><button class="x" data-akd="${esc(k.id)}" aria-label="${esc(k.n)}を削除">×</button></div>`).join('')}
    <div class="arow"><span class="aplus" aria-hidden="true">＋</span><input class="inp" id="aKn" maxlength="10" placeholder="名前" aria-label="こどもの名前"><input class="inp r num" id="aKb" inputmode="numeric" placeholder="0" aria-label="基本のおこづかい"><button class="x" id="aKadd" aria-label="こどもを追加">追加</button></div>
    <span class="flab">お手伝い（名前・1回の金額）</span>
    ${chores().map(h => `<div class="arow"><select class="inp aem" data-ahem="${esc(h.id)}" aria-label="${esc(h.n)}の絵">${CH_EM.map(a => `<option${a === hEm(h) ? ' selected' : ''}>${a}</option>`).join('')}</select><input class="inp" data-ahn="${esc(h.id)}" maxlength="20" value="${esc(h.n)}" aria-label="お手伝いの名前"><input class="inp r num" data-aha="${esc(h.id)}" inputmode="numeric" value="${nf(h.amt)}" placeholder="0" aria-label="1回の金額"><button class="x" data-ahd="${esc(h.id)}" aria-label="${esc(h.n)}を削除">×</button></div>`).join('')}
    <div class="arow"><span class="aplus" aria-hidden="true">＋</span><input class="inp" id="aHn" maxlength="20" placeholder="例：お皿洗い" aria-label="お手伝いの名前"><input class="inp r num" id="aHa" inputmode="numeric" placeholder="金額" aria-label="1回の金額"><button class="x" id="aHadd" aria-label="お手伝いを追加">追加</button></div>
    <p class="p">ここでの変更は、Money&nbsp;Scope とタブレットにも反映されます。</p></details>`;
}
// 支払い（こどもが決めた分け方で、びんにも記録）
function aPay() {
  const k = kidOf(S.kid), m = S.km, c = k && kCalc(k, m); if (!c || c.rest <= 0) return;
  const sv = digits($('#aS').value), iv = digits($('#aI').value);
  if (sv + iv > c.rest) return toast('ためる・ふやすの合計が、支払う金額より多いです');
  const T = today(), p = { id: newId(), kid: k.id, m, amt: c.rest, date: T, ts: Date.now() };
  const bk = [['s', sv], ['i', iv]].filter(([, v]) => v > 0).map(([jar, v]) => ({ id: newId(), kid: k.id, jar, amt: v, date: T, ts: Date.now(), pid: p.id, memo: Number(m.slice(5)) + '月のおこづかいから' }));
  document.activeElement && document.activeElement.blur();
  O.pay.push(p); O.bank.push(...bk); reSave(); syLater(300);
  toast(k.n + ' に ' + yen(c.rest) + ' 支払いました', () => { p.del = 1; for (const x of bk) x.del = 1; reSave(); syLater(300); });
}
const aSave = () => { reSave(); syLater(600); };
// 入力欄の変更：欄はもう新しい値を表示しているので描き直さない（描き直すと、次に入力しようとした欄が入れ替わってしまう）。上の名前・金額だけ更新
const aKeep = () => { save(); syLater(600); renderKSel(); const k = kidOf(S.kid); if (k) { renderAPay(k, S.km, mk(today())); } };
$('#acct').addEventListener('click', e => {
  const b = e.target.closest('[data-acct]'); if (!b) return;
  S.acct = b.dataset.acct; O.acct = S.acct; S.view = S.acct === 'adm' ? 'adm' : 'main'; save(); render(); scrollTo(0, 0);
});
$('#v-adm').addEventListener('input', e => {
  const t = e.target;
  if (t.matches('.num') && t.tagName === 'INPUT') { const v = digits(t.value); t.value = v ? v.toLocaleString('ja-JP') : ''; }
  if (t.id === 'aS' || t.id === 'aI') { const u = $('#aU'), left = Number(u.dataset.rest) - digits($('#aS').value) - digits($('#aI').value); u.textContent = '🛒 つかう（現金で渡す）：' + yen(left); u.classList.toggle('exp', left < 0); }
});
$('#v-adm').addEventListener('change', e => {
  const t = e.target, k = kidOf(S.kid), d = t.dataset;
  if (d.akav || d.akn || d.akb) { const x = O.kids.find(y => y.id === (d.akav || d.akn || d.akb)); if (!x) return;
    if (d.akav) x.av = t.value; if (d.akn) { const n = t.value.trim().slice(0, 10); if (n) x.n = n; else t.value = x.n; } if (d.akb) x.base = digits(t.value); return aKeep(); }
  if (d.ahem || d.ahn || d.aha) { const x = O.chores.find(y => y.id === (d.ahem || d.ahn || d.aha)); if (!x) return;
    if (d.ahem) x.em = t.value; if (d.ahn) { const n = t.value.trim().slice(0, 20); if (n) x.n = n; else t.value = x.n; } if (d.aha) x.amt = digits(t.value); return aKeep(); }
  if (!k) return;
  if (t.id === 'aGe' || t.id === 'aGn' || t.id === 'aGa') { const n = $('#aGn').value.trim().slice(0, 12), amt = digits($('#aGa').value); k.goal = amt || n ? { n, amt, em: $('#aGe').value } : null; return aKeep(); }
  if (t.id === 'aRate') { const cm = mk(today()), r = Number(t.value) || 0; k.rh = (Array.isArray(k.rh) ? k.rh : []).filter(x => x.m !== cm).concat({ m: cm, r }); aSave(); toast(r ? '利息を月 ' + r + '% にしました' : '利息をなしにしました'); }
});
$('#v-adm').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const k = kidOf(S.kid), d = b.dataset;
  const undoDel = (x, msg) => { x.del = 1; aSave(); toast(msg, () => { delete x.del; aSave(); }); };
  if (b.id === 'aKadd') { const n = $('#aKn').value.trim().slice(0, 10); if (!n) { $('#aKn').focus(); return toast('名前を入れてください'); }
    const i = O.kids.length, x = { id: newId(), n, base: digits($('#aKb').value), from: mk(today()), av: AV[i % AV.length], col: i % KCOL.length }; O.kids.push(x); S.kid = x.id; $('#aKn').value = $('#aKb').value = ''; document.activeElement.blur(); aSave(); return toast(n + ' を追加しました'); }
  if (b.id === 'aHadd') { const n = $('#aHn').value.trim().slice(0, 20); if (!n) { $('#aHn').focus(); return toast('お手伝いの名前を入れてください'); }
    O.chores.push({ id: newId(), n, amt: digits($('#aHa').value), em: (EMAP.find(([re]) => re.test(n)) || [, '⭐'])[1] }); $('#aHn').value = $('#aHa').value = ''; document.activeElement.blur(); aSave(); return toast('「' + n + '」を追加しました'); }
  if (d.akd) { const x = kidOf(d.akd); if (!x || !confirm(x.n + ' を削除しますか？\nお手伝いの記録も表示されなくなります（家計簿の明細は残ります）')) return; return undoDel(x, x.n + ' を削除しました'); }
  if (d.ahd) { const x = O.chores.find(y => y.id === d.ahd); if (x) undoDel(x, '「' + x.n + '」を削除しました'); return; }
  if (!k) return;
  if (b.id === 'aPayGo') return aPay();
  if (d.apx) { const p = O.pay.find(x => x.id === d.apx); if (!p || !confirm('この支払いを取り消しますか？\n家計簿の明細も Money Scope で消えます')) return;
    const bk = O.bank.filter(x => x.pid === p.id && !x.del); p.del = 1; for (const x of bk) x.del = 1; aSave(); return toast('支払いを取り消しました', () => { delete p.del; for (const x of bk) delete x.del; aSave(); }); }
  if (d.adx) { const x = O.done.find(y => y.id === d.adx); if (x) undoDel(x, '取り消しました'); return; }
  if (b.id === 'aJgo') {
    const amt = digits($('#aJa').value), jar = $('#aJj').value === 'i' ? 'i' : 's', dir = $('#aJd').value === '-1' ? -1 : 1; if (!amt) { $('#aJa').focus(); return toast('金額を入れてください'); }
    const J = jarOf(k), bal = jar === 'i' ? J.i : J.s; if (dir < 0 && amt > bal) return toast('びんにあるお金（' + yen(bal) + '）より多くは出せません');
    const x = { id: newId(), kid: k.id, jar, amt: dir * amt, date: today(), ts: Date.now(), memo: $('#aJm').value.trim().slice(0, 20) };
    $('#aJa').value = $('#aJm').value = ''; document.activeElement.blur(); O.bank.push(x); aSave();
    return toast((jar === 'i' ? 'ふやす' : 'ためる') + 'びんに ' + yen(amt) + (dir > 0 ? ' 入れました' : ' 出しました'), () => { x.del = 1; aSave(); });
  }
  if (d.ajx) { const x = O.bank.find(y => y.id === d.ajx); if (x && confirm('この記録を消しますか？')) undoDel(x, '消しました'); return; }
  if (d.aqok) { const x = O.shop.find(y => y.id === d.aqok); if (x) { x.ok = true; aSave(); } return; }
  if (d.aqx) { const x = O.shop.find(y => y.id === d.aqx); if (x && confirm('このおみせの記録を消しますか？')) undoDel(x, '消しました'); return; }
  if (d.acr) { S.acr = d.acr; for (const y of $('#aCard').querySelectorAll('[data-acr]')) y.setAttribute('aria-pressed', y === b); return; }
  if (b.id === 'aCgo') {
    const x = { id: newId(), kid: k.id, r: S.acr || 'prep', memo: $('#aCm').value.trim().slice(0, 40), date: today(), ts: Date.now() };
    $('#aCm').value = ''; document.activeElement.blur(); O.card.push(x); aSave();
    const n = cardCalc(k.id, O.card, mk(today())).n;
    return toast(k.n + ' にがんばりカードを渡しました' + (n % CARD_N === 0 ? `（${CARD_N}枚たまったので ${yen(CARD_Y)} を足しました）` : `（あと ${CARD_N - n % CARD_N} 枚で ${yen(CARD_Y)}）`), () => { x.del = 1; aSave(); });
  }
  if (d.acx) { const x = O.card.find(y => y.id === d.acx); if (x && confirm('このカードを消しますか？（ボーナスの計算も変わります）')) undoDel(x, '消しました'); }
});

// ---------- 保存のチェック：ブラウザを閉じても記録が残るか（Amazon Kids のブラウザなどで確かめる） ----------
// 開くたびに4つの保存場所へ時刻を書き、次に開いたとき前回の時刻が読めるかを設定画面に出す（中身は時刻だけ）
const PROBE = { r: null };
async function probe() {
  const now = String(Date.now()), r = {};
  try { r.ls = localStorage.getItem('okz:probe'); localStorage.setItem('okz:probe', now); } catch (_) { r.ls = 'err'; }
  try { const m = document.cookie.match(/(?:^|; )okzp=(\d+)/); r.ck = m ? m[1] : null; document.cookie = 'okzp=' + now + '; max-age=31536000; path=' + location.pathname.replace(/[^/]*$/, '') + '; SameSite=Strict; Secure'; } catch (_) { r.ck = 'err'; }
  r.idb = await new Promise(res => {
    try {
      const q = indexedDB.open('okz-probe', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('k');
      q.onsuccess = () => { try { const st = q.result.transaction('k', 'readwrite').objectStore('k'), g = st.get('t'); g.onsuccess = () => { st.put(now, 't'); res(g.result || null); }; g.onerror = () => res('err'); } catch (_) { res('err'); } };
      q.onerror = () => res('err');
    } catch (_) { res('err'); }
  });
  try { const c = await caches.open('okzprobe'), x = await c.match('probe'); r.cs = x ? await x.text() : null; await c.put('probe', new Response(now)); } catch (_) { r.cs = 'err'; }
  try { r.per = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : null; } catch (_) { r.per = null; }
  r.data = !!LS.get('okz:data');
  PROBE.r = r; if (S.view === 'set') renderSync();
}
function probeHtml() {
  const r = PROBE.r; if (!r) return '';
  const f = v => v === 'err' ? '× 使えない' : v ? '○ 残っていた（' + new Date(Number(v)).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) + '）' : '− 前回の記録なし';
  return `<div class="probe"><b>保存のチェック（おうちの人へ）</b><p class="p">いったん閉じてから開き直したときに「○ 残っていた」なら、その場所は記録が消えません。</p>
    <div class="eq"><span>ブラウザの保存（localStorage）</span><span>${f(r.ls)}</span><span>データベース（IndexedDB）</span><span>${f(r.idb)}</span><span>Cookie</span><span>${f(r.ck)}</span><span>キャッシュ</span><span>${f(r.cs)}</span><span>このアプリの記録</span><span>${r.data ? 'あり' : 'なし'}</span></div></div>`;
}

// ---------- 起動 ----------
let lastDay = today();
function tick() { syTick(); idxFetch('index.json', 'okz:idx', render); }
setInterval(tick, 10e3);
setInterval(() => { if (O && today() !== lastDay) { lastDay = today(); S.km = mk(lastDay); S.kdate = ''; render(); } }, 60e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden && O) { render(); syTick(true); } });
window.addEventListener('online', tick);
(async () => { try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (_) {} })();
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  // 新しいバージョンに入れかわったら読みこみ直す（入力中ならお知らせだけ）。開きっぱなしでも1時間ごとに確かめる
  const hadSW = !!navigator.serviceWorker.controller; let swDone = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadSW || swDone) return; swDone = true; flush();
    const a = document.activeElement;
    if ((a && a.matches && a.matches('input,textarea,select')) || $('.party')) toast('新しいバージョンになりました', () => location.reload(), '読みこむ');
    else location.reload();
  });
  navigator.serviceWorker.register('sw.js').then(r => { setInterval(() => r.update().catch(() => {}), 3600e3); }).catch(() => {});
}
{
  let d = null; try { d = JSON.parse(LS.get('okz:data') || 'null'); } catch (_) {}
  O = normalize(d);
  // Money Scope から開かれたら管理アカウント（鍵はこの端末の中で Money Scope から受け取る）
  const fromMS = /[?&]adm=1/.test(location.search);
  if (admTake()) S.acct = fromMS ? 'adm' : (O.acct === 'kid' ? 'kid' : 'adm');
  if (fromMS) history.replaceState(null, '', location.pathname);
  idxLoad('okz:idx'); render(); tick(); probe();
  if (!d) Promise.all([idbGet('okz:data'), cacheGet()]).then(([a, b]) => a || b).then(t => {
    let x = null; try { x = JSON.parse(t || 'null'); } catch (_) {}
    if (!x || !x._sync || LS.get('okz:data')) return;
    O = normalize(x); if (admTake()) S.acct = O.acct === 'kid' ? 'kid' : 'adm';
    LS.set('okz:data', t); render(); syTick(true);
  });
  idxFetch('index.json', 'okz:idx', render);
}
