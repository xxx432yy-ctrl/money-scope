'use strict';
// おこづかい：お手伝いを記録して、月末におこづかいを支払うアプリ
// ・記録はこの端末の localStorage（okz:data）に保存
// ・「タブレット・iPhoneで共有」：Money Scope と同じ共有サーバーで、暗号化してから同期する（サーバーには中身が見えない）
// ・「Money Scope と連携」：Money Scope の共有に「端末」として参加し、支払いを家計簿の支出として送る
const VER = '1.1.1';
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
const digits = s => Number(String(s ?? '').normalize('NFKC').replace(/[^\d]/g, '')) || 0;
const fmtIn = t => { const v = digits(t.value); t.value = v ? v.toLocaleString('ja-JP') : ''; };
const LS = {
  get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch (_) { return false; } }
};

// ---------- データ ----------
// kids: {id, n, base, from}  chores: {id, n, amt}  done: {id, kid, cid, n, amt, date, ts}  pay: {id, kid, m, amt, date, ts, iid, ms}
// 消すときは del を付ける（共有している端末に確実に伝わるように）
// link: Money Scope の共有に参加するための鍵（共有している端末どうしで同じものを使う）
// msq: Money Scope へまだ送れていない記録（この端末だけ）
let O = null;
const S = { view: 'main', km: mk(today()), kid: '', kdate: '' };
const KCAT = 'おこづかい';
const AV = ['🐶', '🐱', '🐰', '🐻', '🐼', '🦊', '🐨', '🐯', '🦁', '🐸', '🐧', '🦄', '🐹', '🐵', '🦖', '🐬'];
const KCOL = ['#ff5c8a', '#2f9bff', '#ff9f1a', '#22b573', '#8b5cf6', '#ff6b3d'];
const EMS = ['🍽️', '👕', '🛁', '🗑️', '🛒', '🧹', '🍳', '🐶', '🌻', '🛏️', '👟', '📚', '🧺', '🪴', '🚗', '🧽', '⭐'];
const EMAP = [[/皿|食器|茶碗/, '🍽️'], [/洗濯|服|たたむ|干す/, '👕'], [/風呂/, '🛁'], [/ゴミ|ごみ/, '🗑️'], [/買い物|おつかい|お使い/, '🛒'], [/掃除|そうじ|片付|片づけ|整理/, '🧹'], [/料理|ご飯|ごはん|配膳|食事/, '🍳'],
  [/犬|猫|ペット|えさ|散歩/, '🐶'], [/花|水やり|植物/, '🌻'], [/布団|ふとん|ベッド/, '🛏️'], [/靴|くつ/, '👟'], [/勉強|宿題|本|読書/, '📚'], [/車/, '🚗']];
const kAv = k => k.av || AV[Math.max(0, O.kids.indexOf(k)) % AV.length];
const kCol = k => KCOL[(k.col ?? Math.max(0, O.kids.indexOf(k))) % KCOL.length];
const hEm = h => h.em || (EMAP.find(([re]) => re.test(h.n)) || [, '⭐'])[1];
const TILE = ['#ffe3ec', '#dff0ff', '#fff1d1', '#dcf7e9', '#ece4ff', '#ffe5d9'], TILE_D = ['#4a2236', '#1b3656', '#4a3a16', '#15402f', '#30275a', '#4d2b1f'];
const K_DEF = () => [['お皿洗い', 30], ['洗濯物をたたむ', 30], ['お風呂掃除', 50], ['ゴミ出し', 20], ['買い物の手伝い', 30], ['玄関掃除', 20]].map(([n, amt]) => ({ id: newId(), n, amt }));
function blank() { return { v: 1, kids: [], chores: [], done: [], pay: [], link: null, msq: [], lastbk: null }; }
function normalize(d) {
  const b = blank(); if (!d || typeof d !== 'object') return b;
  const o = { ...b, ...d };
  for (const k of ['kids', 'chores', 'done', 'pay', 'msq']) o[k] = Array.isArray(o[k]) ? o[k].filter(x => x && typeof x === 'object') : [];
  o.kids = o.kids.map(k => ({ ...k, id: String(k.id || newId()), n: String(k.n || '').slice(0, 10), base: Math.max(0, Number(k.base) || 0) }));
  o.chores = o.chores.map(h => ({ ...h, id: String(h.id || newId()), n: String(h.n || '').slice(0, 20), amt: Math.max(0, Number(h.amt) || 0) }));
  o.done = o.done.filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x.date)).map(x => ({ ...x, amt: Math.max(0, Number(x.amt) || 0) }));
  o.pay = o.pay.filter(x => /^\d{4}-\d{2}$/.test(x.m)).map(x => ({ ...x, amt: Math.max(0, Number(x.amt) || 0) }));
  if (o.link && (typeof o.link !== 'object' || !o.link.room || !o.link.sec || !o.link.tk)) o.link = null;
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
  const el = $('#due'), u = unpaid();
  el.hidden = !u.length; if (!u.length) { el.innerHTML = ''; return; }
  const cm = mk(today()), past = u.some(x => x.m < cm), tot = u.reduce((s, x) => s + x.rest, 0);
  const who = [...new Set(u.map(x => x.k.n))].join('・');
  const showing = u.some(x => x.m === S.km && x.k.id === S.kid);
  el.innerHTML = `<span><b>${past ? 'まだ支払っていないおこづかいがあります' : 'もうすぐ月末、おこづかいの日です'}</b><br><span class="lab">${esc(who)} · ${yen(tot)}</span></span>${showing ? '' : `<button class="btn sm red" id="goDue" data-m="${esc(u[0].m)}" data-k="${esc(u[0].k.id)}">見る</button>`}`;
}
function renderMain() {
  const ks = kids(), m = S.km, T = today(), cm = mk(T);
  if (!kidOf(S.kid)) S.kid = ks.length ? ks[0].id : '';
  if (!S.kdate || mk(S.kdate) !== m) S.kdate = m === cm ? T : (m < cm ? mEnd(m) : m + '-01');
  renderDue();
  $('#kSel').hidden = ks.length < 2;
  $('#kSel').innerHTML = ks.map(k => `<button data-ks="${esc(k.id)}" aria-pressed="${k.id === S.kid}" style="--kc:${kCol(k)}"><span class="av">${kAv(k)}</span><span>${esc(k.n)}<small class="num">${yen(kCalc(k, m).due)}</small></span></button>`).join('');
  for (const id of ['recW', 'sumW', 'logW']) $('#' + id).hidden = !ks.length;
  const hero = $('#hero');
  if (!ks.length) {
    hero.style.removeProperty('--kc');
    hero.innerHTML = `<div class="welcome">🐷💰✨</div><h2>お手伝いでおこづかい</h2><p class="p">お手伝いをしたらボタンをタップして記録。月末に合計を支払います。${O.link ? '支払うと Money Scope の家計簿にも記録されます。' : ''}</p><p class="p">まず、こどもの名前を登録してください。ほかの端末ですでに使っている場合は「設定 → タブレット・iPhoneで共有」から参加できます。</p><div class="brow"><button class="btn red" id="goSet">はじめる</button></div>`;
    return;
  }
  const k = kidOf(S.kid), c = kCalc(k, m), ended = m < cm, isLast = m === cm && dnum(mEnd(m)) - dnum(T) <= 2;
  const st = c.due === 0 ? '' : c.rest <= 0 ? '<span class="pill good">支払い済み</span>' : c.paid ? `<span class="pill bad">追加分 ${yen(c.rest)} が未払い</span>` : ended ? '<span class="pill bad">未払い</span>' : '';
  const pays = kPays(k.id, m).sort((a, b) => a.ts - b.ts).map(p => `<div class="fr"><span>${md(p.date)} に支払い<small>${p.ms ? 'Money Scope に記録' : '家計簿には未記録'}</small></span><span class="num">${yen(p.amt)}</span><button class="x" data-pu="${esc(p.id)}" aria-label="この支払いを取り消す">×</button></div>`).join('');
  hero.style.setProperty('--kc', kCol(k));
  const stars = c.done.length ? '⭐'.repeat(Math.min(c.done.length, 15)) + (c.done.length > 15 ? ` <b>×${c.done.length}</b>` : '') : '';
  hero.innerHTML = `<div class="h2r"><span class="htl"><span class="av">${kAv(k)}</span><span><b>${esc(k.n)}</b><small>${Number(m.slice(5))}月のおこづかい</small></span></span>${st}</div>
    <div class="bank"><span class="pig" aria-hidden="true">🐷</span><span class="big num" id="bigAmt">${yen(c.due)}</span></div>
    ${stars ? `<div class="stars" aria-label="お手伝い ${c.done.length}回">${stars}</div>` : ''}
    <div class="eq"><span>基本のおこづかい</span><span class="num">${yen(c.base)}</span><span>お手伝い ${c.done.length}回</span><span class="num">${yen(c.work)}</span>${c.paid ? `<span>支払い済み</span><span class="num">−${yen(c.paid)}</span>` : ''}<span class="tot">${c.paid ? 'これから支払う' : '合計'}</span><span class="num tot">${yen(Math.max(0, c.paid ? c.rest : c.due))}</span></div>
    ${pays ? `<div class="pays">${pays}</div>` : ''}
    ${c.rest > 0 && m <= cm ? `<div class="brow" style="margin-bottom:0"><button class="btn red" id="pay" style="flex:1">${yen(c.rest)} を${c.paid ? '追加で' : ''}支払う</button></div><p class="p">${O.link ? (O.link.st === 'ok' ? '📒 Money Scope にも記録されます' : 'Money Scope の許可待ち（許可後に家計簿へ記録）') : (!ended && !isLast ? '月末にまとめて支払うのがおすすめ' : '')}</p>` : ''}
    ${m > cm ? '<p class="p">まだ始まっていない月です</p>' : ''}`;
  const di = $('#kDate'); di.value = S.kdate; di.min = m + '-01'; di.max = mEnd(m) < T ? mEnd(m) : T;
  const cnt = {}; for (const x of c.done) if (x.date === S.kdate) cnt[x.cid] = (cnt[x.cid] || 0) + 1;
  $('#kChores').innerHTML = chores().map((h, i) => `<button data-kc="${esc(h.id)}"${m > cm ? ' disabled' : ''} style="--tc:${TILE[i % TILE.length]};--td:${TILE_D[i % TILE_D.length]}"><span class="em" aria-hidden="true">${hEm(h)}</span><b>${esc(h.n)}</b><small class="num">${yen(h.amt)}</small>${cnt[h.id] ? `<i class="kcnt">${cnt[h.id]}</i>` : ''}</button>`).join('')
    + '<button class="kadd" id="goSet2">＋ ふやす</button>';
  const by = {}; for (const x of c.done) { const b = by[x.n] = by[x.n] || { n: 0, amt: 0 }; b.n++; b.amt += x.amt; }
  $('#kSum').innerHTML = Object.entries(by).sort((a, b) => b[1].amt - a[1].amt).map(([n, b]) => `<div class="fr"><span>${esc(n)}</span><span class="lab">${'⭐'.repeat(Math.min(b.n, 5))}${b.n > 5 ? '…' : ''} ${b.n}回</span><span class="num">${yen(b.amt)}</span></div>`).join('') || '<p class="empty">まだ記録がありません</p>';
  const g = {}; for (const x of [...c.done].sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts)) (g[x.date] = g[x.date] || []).push(x);
  $('#kLog').innerHTML = Object.keys(g).map(d => `<div class="day"><span>${dlabel(d)}</span><span class="num">${yen(g[d].reduce((s, x) => s + x.amt, 0))}</span></div>`
    + g[d].map(x => `<div class="fr"><span>${esc(x.n)}</span><span class="num">${yen(x.amt)}</span><button class="x" data-kx="${esc(x.id)}" aria-label="${esc(x.n)}の記録を取り消す">×</button></div>`).join('')).join('') || '<p class="empty">お手伝いをしたら「お手伝いを記録」のボタンをタップ</p>';
}
function renderSet() {
  $('#kKids').innerHTML = kids().map(k => `<div class="srow s4"><button class="avb" data-ka="${esc(k.id)}" style="--kc:${kCol(k)}" aria-label="${esc(k.n)}のアイコンと色を変える">${kAv(k)}</button><input class="inp" data-kn="${esc(k.id)}" value="${esc(k.n)}" maxlength="10" aria-label="名前"><input class="inp r num" inputmode="numeric" data-kb="${esc(k.id)}" value="${k.base ? k.base.toLocaleString('ja-JP') : ''}" placeholder="0円" aria-label="${esc(k.n)}の基本のおこづかい"><button class="x" data-kd="${esc(k.id)}" aria-label="${esc(k.n)}を削除">×</button></div>`).join('');
  $('#kCh').innerHTML = chores().map(h => `<div class="srow s4"><button class="avb em" data-he="${esc(h.id)}" aria-label="${esc(h.n)}の絵を変える">${hEm(h)}</button><input class="inp" data-hn="${esc(h.id)}" value="${esc(h.n)}" maxlength="20" aria-label="お手伝いの名前"><input class="inp r num" inputmode="numeric" data-ha="${esc(h.id)}" value="${h.amt.toLocaleString('ja-JP')}" aria-label="${esc(h.n)}の金額"><button class="x" data-hd="${esc(h.id)}" aria-label="${esc(h.n)}を削除">×</button></div>`).join('') || '<p class="p">まだありません。こどもを登録すると例が入ります。</p>';
  renderSync(); renderLink();
  $('#ver').textContent = VER;
}

// ---------- 操作 ----------
const reSave = () => { save(); render(); };
$('#gear').addEventListener('click', () => { S.view = S.view === 'set' ? 'main' : 'set'; render(); scrollTo(0, 0); });
$('#back').addEventListener('click', () => { S.view = 'main'; render(); scrollTo(0, 0); });
$('#prev').addEventListener('click', () => { S.km = shiftM(S.km, -1); render(); });
$('#next').addEventListener('click', () => { S.km = shiftM(S.km, 1); render(); });
$('#kSel').addEventListener('click', e => { const b = e.target.closest('[data-ks]'); if (b) { S.kid = b.dataset.ks; render(); } });
$('#due').addEventListener('click', e => { const b = e.target.closest('#goDue'); if (b) { S.km = b.dataset.m; S.kid = b.dataset.k; render(); scrollTo(0, 0); } });
$('#kDate').addEventListener('change', e => { const v = e.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v <= today()) { S.kdate = v; S.km = mk(v); render(); } });
$('#v-main').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'goSet' || b.id === 'goSet2') { S.view = 'set'; render(); scrollTo(0, 0); setTimeout(() => $(b.id === 'goSet' ? '#kN' : '#cN').focus(), 200); return; }
  if (b.dataset.kc) {
    const h = chores().find(x => x.id === b.dataset.kc), k = kidOf(S.kid); if (!h || !k) return;
    const x = { id: newId(), kid: k.id, cid: h.id, n: h.n, amt: h.amt, date: S.kdate, ts: Date.now() };
    O.done.push(x); reSave(); burst(b.dataset.kc, '+' + yen(h.amt), hEm(h));
    toast(k.n + '：' + h.n + ' ' + yen(h.amt) + (S.kdate === today() ? '' : '（' + md(S.kdate) + '）'), () => { x.del = 1; reSave(); });
    return;
  }
  if (b.dataset.kx) { const x = O.done.find(y => y.id === b.dataset.kx); if (!x) return; x.del = 1; reSave(); toast('取り消しました', () => { delete x.del; reSave(); }); return; }
  if (b.id === 'pay') return payNow();
  if (b.dataset.pu) {
    const p = O.pay.find(y => y.id === b.dataset.pu); if (!p) return;
    if (!confirm(yen(p.amt) + ' の支払いを取り消しますか？' + (p.ms ? '\nMoney Scope の家計簿からも消えます。' : ''))) return;
    unpay(p); toast('支払いを取り消しました', () => { repay(p); });
  }
});
function payNow() {
  const k = kidOf(S.kid), m = S.km, c = k && kCalc(k, m); if (!c || c.rest <= 0) return;
  const T = today(), id = newId(), ms = !!O.link;
  const p = { id, kid: k.id, m, amt: c.rest, date: T, ts: Date.now(), iid: 'okz' + id, ms };
  O.pay.push(p);
  if (ms) msSend(p, true);
  reSave(); party(kAv(k) + ' ' + k.n, yen(c.rest));
  toast(k.n + ' に ' + yen(c.rest) + ' 支払いました' + (ms ? '（家計簿にも記録）' : ''), () => unpay(p));
}
// Money Scope の明細の形
const msItem = p => { const k = O.kids.find(x => x.id === p.kid); return { id: p.iid, t: 'e', amt: p.amt, cat: KCAT, date: p.date, pay: '現金', memo: KCAT + ' ' + (k ? k.n : '') + '（' + Number(p.m.slice(5)) + '月分）', ts: p.ts, src: 'kid' }; };
function msSend(p, on) { O.msq = O.msq.filter(o => o.k !== 'i:' + p.iid); O.msq.push({ k: 'i:' + p.iid, v: on ? msItem(p) : null, t: Date.now() }); setTimeout(msTick, 300); }
function unpay(p) { p.del = 1; if (p.ms) msSend(p, false); reSave(); }
function repay(p) { delete p.del; if (p.ms) msSend(p, true); reSave(); }

$('#v-set').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'kAdd') {
    const n = $('#kN').value.trim().slice(0, 10); if (!n) { $('#kN').focus(); return toast('名前を入れてください'); }
    const k = { id: newId(), n, base: digits($('#kB').value), from: mk(today()), av: AV[O.kids.length % AV.length], col: O.kids.length % KCOL.length };
    O.kids.push(k); if (!O.chores.length) O.chores = K_DEF();
    S.kid = k.id; $('#kN').value = $('#kB').value = ''; reSave(); toast(n + ' を登録しました。お手伝いの金額も確認してください');
  }
  if (b.id === 'cAdd') {
    const n = $('#cN').value.trim().slice(0, 20), amt = digits($('#cA').value); if (!n || !amt) return toast('お手伝いと金額を入れてください');
    O.chores.push({ id: newId(), n, amt }); $('#cN').value = $('#cA').value = ''; reSave();
  }
  if (b.dataset.kd) { const k = kidOf(b.dataset.kd); if (!k || !confirm(k.n + ' を削除しますか？')) return; k.del = 1; reSave(); toast('削除しました', () => { delete k.del; reSave(); }); }
  if (b.dataset.ka) { const k = kidOf(b.dataset.ka); if (!k) return; const i = AV.indexOf(kAv(k)); k.av = AV[(i + 1) % AV.length]; k.col = (KCOL.indexOf(kCol(k)) + 1) % KCOL.length; reSave(); return; }
  if (b.dataset.he) { const h = chores().find(x => x.id === b.dataset.he); if (!h) return; h.em = EMS[(EMS.indexOf(hEm(h)) + 1) % EMS.length]; reSave(); return; }
  if (b.dataset.hd) { const h = O.chores.find(x => x.id === b.dataset.hd); if (!h) return; h.del = 1; reSave(); toast('「' + h.n + '」を削除しました', () => { delete h.del; reSave(); }); }
});
$('#v-set').addEventListener('input', e => { const t = e.target; if (t.dataset.kb != null || t.dataset.ha != null || t.id === 'kB' || t.id === 'cA') fmtIn(t); });
$('#v-set').addEventListener('change', e => {
  const t = e.target, d = t.dataset;
  if (d.kn) { const k = kidOf(d.kn), v = t.value.trim().slice(0, 10); if (k && v) k.n = v; }
  else if (d.kb) { const k = kidOf(d.kb); if (k) k.base = digits(t.value); }
  else if (d.hn) { const h = chores().find(x => x.id === d.hn), v = t.value.trim().slice(0, 20); if (h && v) h.n = v; }
  else if (d.ha) { const h = chores().find(x => x.id === d.ha), v = digits(t.value); if (h && v) h.amt = v; }
  else return;
  save();
});

// ---------- バックアップ（共有・連携の鍵は含めない） ----------
$('#bkSave').addEventListener('click', async () => {
  const { _sync, link, msq, ...rest } = O, txt = JSON.stringify({ app: 'okozukai', ...rest }, null, 1), name = 'okozukai-' + today() + '.json';
  const file = new File([txt], name, { type: 'application/json' });
  try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); O.lastbk = today(); save(); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  O.lastbk = today(); save();
});
$('#bkFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  let d; try { d = JSON.parse(await f.text()); } catch (_) { return toast('ファイルを読み取れませんでした'); }
  if (!d || d.app !== 'okozukai') return toast('おこづかいアプリのバックアップではありません');
  if (!confirm('いまの記録をバックアップの内容で置き換えますか？')) return;
  const keep = { _sync: O._sync, link: O.link, msq: O.msq }; O = normalize({ ...d, ...keep }); if (!keep._sync) delete O._sync; reSave(); toast('復元しました');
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
const INFO_OKZ = 'okozukai-sync-v1', INFO_MS = 'moneyscope-sync-v1';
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
const ago = t => { const m = Math.round((Date.now() - t) / 60e3); return m < 2 ? '今' : m < 60 ? m + '分前' : m < 1440 ? Math.round(m / 60) + '時間前' : Math.round(m / 1440) + '日前'; };

// ---------- タブレット・iPhoneで共有（このアプリの端末どうし） ----------
const SY = { ticking: false, last: 0, err: '', members: [], invite: null, joinOpen: false, timer: null };
const SY_ARR = { k: 'kids', c: 'chores', d: 'done', p: 'pay' };
const syS = () => O && O._sync;
const syLive = () => { const s = syS(); return !!(s && s.st === 'ok' && !s.init); };
function syUnits() {
  const u = {};
  for (const [p, n] of Object.entries(SY_ARR)) for (const x of O[n]) u[p + ':' + x.id] = x;
  if (O.link) u.link = O.link;
  return u;
}
function syPut(k, v) {
  const i = k.indexOf(':'), p = i < 0 ? k : k.slice(0, i), id = i < 0 ? '' : k.slice(i + 1);
  if (SY_ARR[p]) { if (!v || typeof v !== 'object') return; const a = O[SY_ARR[p]], j = a.findIndex(x => x.id === id); if (j >= 0) a[j] = v; else a.push(v); }
  else if (k === 'link') O.link = v && typeof v === 'object' ? v : null;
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
  for (const k in u) { const h = fnv(JSON.stringify(u[k])); if (s.h[k] !== h) { s.h[k] = h; add(k, u[k]); } }
  for (const k in s.h) if (!(k in u)) { delete s.h[k]; add(k, null); }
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
  SY.members = await Promise.all(r.members.map(async m => ({ ...m, name: await unseal(s, INFO_OKZ, m.nm).catch(() => '（名前を読めません）') })));
  if (s.init) {
    // 参加した直後：相手の記録を受け取ったうえで、この端末にしかない記録だけを共有に加える（加えない場合は送らない）
    const u = syUnits();
    for (const k in u) if (!(k in s.h) && !(s.merge && !(k in s.t))) s.h[k] = fnv(JSON.stringify(u[k]));
    s.init = false; n++;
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
  }
}
function syLater(ms) { clearTimeout(SY.timer); SY.timer = setTimeout(() => syTick(), ms); }
async function syCreate(name) {
  O._sync = { room: rnd(16), sec: rnd(32), tk: rnd(32), id: rnd(9), st: 'ok', seq: 0, h: {}, t: {}, q: [], init: false };
  const s = O._sync;
  try {
    await api(s, 'create', { tk: s.tk, id: s.id, nm: await seal(s, INFO_OKZ, name) });
    const u = syUnits(), now = Date.now();
    for (const k in u) { s.h[k] = fnv(JSON.stringify(u[k])); s.t[k] = now; }
    await api(s, 'snap', { seq: 0, ct: await seal(s, INFO_OKZ, { u, t: s.t }) }, 'PUT');
    flush(); syTick(true); return true;
  } catch (e) { delete O._sync; toast('共有を始められませんでした（通信を確認してください）'); return false; }
}
async function syInvite() {
  const s = syS(), inv = rnd(32);
  await api(s, 'invite', { inv });
  SY.invite = { code: 'OK1-' + s.room + s.sec + inv, exp: Date.now() + 24 * 3600e3 };
}
async function syJoin(code, name, merge) {
  if (/MS1-/.test(code)) { toast('これは Money Scope の招待コードです。「Money Scope と連携」に貼り付けてください'); return false; }
  const c = parseCode(code, 'OK1'); if (!c) { toast('招待コードの形が正しくありません'); return false; }
  O._sync = { room: c.room, sec: c.sec, tk: rnd(32), id: rnd(9), st: 'pending', seq: -1, h: {}, t: {}, q: [], init: false, merge };
  const s = O._sync;
  try { await api(s, 'join', { inv: c.inv, tk: s.tk, id: s.id, nm: await seal(s, INFO_OKZ, name) }); }
  catch (e) { delete O._sync; toast(e.code === 'invite' ? 'この招待コードは使えません（期限切れか使用済み）。新しいコードを出してください' : e.code === 'full' ? 'これ以上参加できません' : '参加できませんでした（通信を確認してください）'); return false; }
  if (!merge) { const keep = O._sync, lb = O.lastbk; O = blank(); O.lastbk = lb; O._sync = keep; }
  flush(); return true;
}
async function syLeave() {
  const s = syS(); if (!s) return;
  if (s.st !== 'gone') await api(s, 'leave', {}).catch(() => {});
  delete O._sync; SY.members = []; SY.invite = null; flush(); render();
}
function renderSync() {
  const s = syS(), box = $('#syncBox');
  const pend = s && s.st === 'ok' ? SY.members.filter(m => m.st === 'pending') : [];
  $('#ysum').textContent = !s ? '' : s.st === 'pending' ? '許可待ち' : s.st === 'gone' ? '終了' : pend.length ? '許可待ち ' + pend.length : SY.members.filter(m => m.st === 'ok').length + '台で共有中';
  if (box.contains(document.activeElement) && document.activeElement.matches('input,textarea')) return;
  if (!s) {
    const has = live(O.kids).length + live(O.done).length, keepNm = $('#yName') ? $('#yName').value : '', keepCode = $('#yCode') ? $('#yCode').value : '';
    box.innerHTML = `<p class="p">タブレットとiPhoneなど、複数の端末で同じ記録を見て、どちらからでも記録できます（10秒ほどで反映）。記録はこの端末で暗号化してから送るため、共有サーバーにも中身は見えません。</p>
      <p class="p">はじめに1台で「共有を始める」→「ほかの端末を招待」でコードを出し、もう1台で「招待コードで参加」に貼り付けます。</p>
      <label class="flab" for="yName">この端末の名前</label><input class="inp" id="yName" maxlength="20" placeholder="例：リビングのタブレット">
      <div class="brow">${SY.joinOpen ? '' : '<button class="btn red" id="yCreate">共有を始める</button>'}<button class="btn" id="yJoinOpen">${SY.joinOpen ? '閉じる' : '招待コードで参加'}</button></div>
      <div id="yJoin" ${SY.joinOpen ? '' : 'hidden'}><label class="flab" for="yCode">招待コード</label><textarea class="inp" id="yCode" rows="3" placeholder="OK1- で始まるコード"></textarea>
      <div class="brow"><button class="btn sm" id="yPaste">貼り付け</button></div>
      ${has ? `<label class="chk"><input type="checkbox" id="yMerge">この端末の記録も共有に加える</label><p class="p">チェックしないと、この端末の記録は共有中の記録に置き換わります。</p>` : ''}
      <button class="btn red" id="yJoinGo">参加をリクエスト</button><p class="p">共有を始めた端末で「許可」すると始まります。</p></div>`;
    $('#yName').value = keepNm; $('#yCode').value = keepCode;
    return;
  }
  if (s.st === 'pending') { box.innerHTML = `<p class="p"><b>許可を待っています</b><br>共有を始めた端末で「設定 → タブレット・iPhoneで共有」を開き、「許可」を押してください。</p><div class="brow"><button class="btn sm" id="yCheck">確認する</button><button class="btn sm" id="yLeave">取り消す</button></div>`; return; }
  if (s.st === 'gone') { box.innerHTML = `<p class="p">共有は終了しました。これまでの記録はこの端末に残っています。</p><button class="btn sm" id="yForget">閉じる</button>`; return; }
  const st = SY.err === 'offline' ? 'オフライン（つながったら送ります）' : SY.err ? '同期できませんでした（あとでもう一度試します）' : SY.last ? '同期済み ' + new Date(SY.last).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }) : '同期中…';
  box.innerHTML = `<p class="p ${SY.err ? 'exp' : ''}">${st}${s.q.length ? ' · 未送信 ' + s.q.length + '件' : ''}</p>
    <div>${SY.members.map(m => `<div class="fr"><span>${esc(m.name)}${m.id === s.id ? '<small>この端末</small>' : m.st === 'pending' ? '<small class="exp">参加を希望しています</small>' : `<small>最終 ${ago(m.seen)}</small>`}</span><span></span><span>${m.id === s.id ? '' : m.st === 'pending' ? `<button class="btn sm red" data-yok="${esc(m.id)}">許可</button> <button class="btn sm" data-yrm="${esc(m.id)}">断る</button>` : `<button class="btn sm" data-yrm="${esc(m.id)}">外す</button>`}</span></div>`).join('')}</div>
    ${SY.invite && SY.invite.exp > Date.now() ? `<label class="flab" for="yInv">招待コード（24時間有効・1回だけ使えます）</label><textarea class="inp" id="yInv" rows="3" readonly>${SY.invite.code}</textarea>
      <div class="brow"><button class="btn sm" id="yCopy">コピー</button>${navigator.share ? '<button class="btn sm" id="yShare">送る</button>' : ''}</div><p class="p">LINEやメールで、参加させる端末だけに送ってください。参加のリクエストが来ると、ここに「許可」ボタンが出ます。</p>`
      : `<div class="brow"><button class="btn" id="yInvite">ほかの端末を招待</button></div>`}
    <div class="brow"><button class="btn sm dan" id="yLeave">この端末の共有をやめる</button></div>`;
}
$('#syncBox').addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t || t.disabled) return;
  const done = () => { t.disabled = false; renderSync(); };
  t.disabled = true;
  try {
    const nm = () => { const v = $('#yName').value.trim(); if (!v) { $('#yName').focus(); toast('この端末の名前を入れてください'); } return v; };
    if (t.id === 'yJoinOpen') { SY.joinOpen = !SY.joinOpen; return done(); }
    if (t.id === 'yCreate') { const n = nm(); if (n && await syCreate(n)) toast('共有を始めました。「ほかの端末を招待」でコードを出してください'); return done(); }
    if (t.id === 'yPaste') { try { $('#yCode').value = await navigator.clipboard.readText(); } catch (_) { toast('長押しして貼り付けてください'); } return done(); }
    if (t.id === 'yJoinGo') { const n = nm(); if (n && await syJoin($('#yCode').value, n, !!($('#yMerge') && $('#yMerge').checked))) { SY.joinOpen = false; toast('参加をリクエストしました。許可を待っています'); render(); } return done(); }
    if (t.id === 'yCheck') { await syTick(true); return done(); }
    if (t.id === 'yInvite') { await syInvite(); return done(); }
    if (t.id === 'yCopy') { try { await navigator.clipboard.writeText(SY.invite.code); toast('コピーしました'); } catch (_) { $('#yInv').select(); toast('長押ししてコピーしてください'); } return done(); }
    if (t.id === 'yShare') { await navigator.share({ text: 'おこづかいアプリの招待コード（アプリの「設定 → タブレット・iPhoneで共有 → 招待コードで参加」に貼り付けてください）\n' + SY.invite.code }).catch(() => {}); return done(); }
    if (t.id === 'yLeave') { if (!confirm(syS().st === 'pending' ? '参加のリクエストを取り消しますか？' : 'この端末の共有をやめますか？\nこれまでの記録はこの端末に残ります。')) return done(); await syLeave(); toast('共有をやめました'); return done(); }
    if (t.id === 'yForget') { delete O._sync; SY.members = []; flush(); return done(); }
    if (t.dataset.yok) { await api(syS(), 'approve', { id: t.dataset.yok }); toast('許可しました'); await syTick(true); return done(); }
    if (t.dataset.yrm) { const m = SY.members.find(x => x.id === t.dataset.yrm); if (!confirm((m ? m.name : 'この端末') + (m && m.st === 'pending' ? ' の参加を断りますか？' : ' を共有から外しますか？'))) return done(); await api(syS(), 'remove', { id: t.dataset.yrm }); await syTick(true); return done(); }
  } catch (_) { toast('通信できませんでした。あとでもう一度お試しください'); }
  done();
});

// ---------- Money Scope（家計簿）と連携 ----------
// Money Scope の共有に「端末」として参加し、支払いを明細（i:ID）として送るだけ。家計簿の中身は受け取らない。
const MS = { ticking: false, err: '' };
async function msTick() {
  const L = O && O.link; if (!L || MS.ticking || L.st === 'gone') return;
  MS.ticking = true; let changed = false;
  try {
    if (L.st === 'pending') { const r = await api(L, 'me'); if (r.st === 'ok') { L.st = 'ok'; changed = true; toast('Money Scope と連携しました'); } }
    if (L.st === 'ok') while (O.msq.length) {
      const batch = O.msq.slice(0, 100);
      await api(L, 'push', { ct: await seal(L, INFO_MS, { d: L.id, ops: batch }) });
      const sent = new Set(batch); O.msq = O.msq.filter(o => !sent.has(o)); changed = true;
    }
    MS.err = '';
  } catch (e) {
    if (e.status === 401) { L.st = 'gone'; changed = true; toast('Money Scope との連携が解除されました'); }
    else if (e.code !== 'pending') MS.err = navigator.onLine === false ? 'offline' : 'error';
  } finally {
    MS.ticking = false;
    if (changed) save();
    if (S.view === 'set') renderLink();
  }
}
async function msJoin(code, name) {
  if (/OK1-/.test(code)) { toast('これはおこづかいアプリの招待コードです。「タブレット・iPhoneで共有」に貼り付けてください'); return false; }
  const c = parseCode(code, 'MS1'); if (!c) { toast('Money Scope の招待コード（MS1- で始まる）を貼り付けてください'); return false; }
  const L = { room: c.room, sec: c.sec, tk: rnd(32), id: rnd(9), st: 'pending' };
  try { await api(L, 'join', { inv: c.inv, tk: L.tk, id: L.id, nm: await seal(L, INFO_MS, name) }); }
  catch (e) { toast(e.code === 'invite' ? 'この招待コードは使えません（期限切れか使用済み）。Money Scope で新しいコードを出してください' : e.code === 'full' ? 'Money Scope の共有にこれ以上参加できません' : '連携できませんでした（通信を確認してください）'); return false; }
  O.link = L; save(); return true;
}
function renderLink() {
  const L = O.link, box = $('#linkBox');
  $('#lsum').textContent = !L ? '' : L.st === 'ok' ? '連携中' : L.st === 'pending' ? '許可待ち' : '解除';
  if (box.contains(document.activeElement) && document.activeElement.matches('input,textarea')) return;
  if (!L) {
    box.innerHTML = `<p class="p">月末に「支払う」を押したとき、Money Scope の家計簿にも「おこづかい」の支出（現金）として記録します。共有している端末のどれで支払っても記録されます。</p>
      <ol class="p" style="padding-left:1.2em;margin:4px 0 8px"><li>iPhoneの Money Scope で「設定 → 家族・端末で共有」を開く（まだなら「共有を始める」）</li><li>「相手を招待」で出た招待コード（MS1- で始まる）を、この端末に送る</li><li>下に貼り付けて「連携をリクエスト」</li><li>Money Scope に「参加を希望しています」と出たら「許可」</li></ol>
      <label class="flab" for="lName">Money Scope に表示する名前</label><input class="inp" id="lName" maxlength="20" value="おこづかいアプリ">
      <label class="flab" for="lCode">Money Scope の招待コード</label><textarea class="inp" id="lCode" rows="3" placeholder="MS1- で始まるコード"></textarea>
      <div class="brow"><button class="btn sm" id="lPaste">貼り付け</button><button class="btn red" id="lGo">連携をリクエスト</button></div>`;
    return;
  }
  const q = O.msq.length;
  if (L.st === 'pending') { box.innerHTML = `<p class="p"><b>Money Scope の許可を待っています</b><br>Money Scope の「設定 → 家族・端末で共有」で「許可」を押してください。許可されるまでの支払いも、許可後に家計簿へ送ります。${q ? '（送信待ち ' + q + '件）' : ''}</p><div class="brow"><button class="btn sm" id="lCheck">確認する</button><button class="btn sm" id="lStop">取り消す</button></div>`; return; }
  if (L.st === 'gone') { box.innerHTML = `<p class="p">Money Scope 側で連携が外されました。もう一度連携するには、新しい招待コードが必要です。</p><button class="btn sm" id="lForget">閉じる</button>`; return; }
  box.innerHTML = `<p class="p ${MS.err ? 'exp' : ''}"><b>連携中</b>：支払うと Money Scope の家計簿に記録されます。${MS.err ? (MS.err === 'offline' ? '（オフライン：つながったら送ります）' : '（送信できませんでした。あとでもう一度試します）') : ''}${q ? ' · 送信待ち ' + q + '件' : ''}</p>
    <div class="brow"><button class="btn sm dan" id="lStop">連携をやめる</button></div>`;
}
$('#linkBox').addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t || t.disabled) return;
  t.disabled = true;
  try {
    if (t.id === 'lPaste') { try { $('#lCode').value = await navigator.clipboard.readText(); } catch (_) { toast('長押しして貼り付けてください'); } }
    if (t.id === 'lGo') { const n = $('#lName').value.trim() || 'おこづかいアプリ'; if (await msJoin($('#lCode').value, n)) toast('リクエストしました。Money Scope で「許可」を押してください'); }
    if (t.id === 'lCheck') await msTick();
    if (t.id === 'lStop') {
      if (!confirm('Money Scope との連携をやめますか？\nこれまでに家計簿へ記録した分はそのまま残ります。')) { t.disabled = false; return; }
      const L = O.link; O.link = null; O.msq = []; save(); if (L.st !== 'gone') api(L, 'leave', {}).catch(() => {}); toast('連携をやめました');
    }
    if (t.id === 'lForget') { O.link = null; O.msq = []; save(); }
  } catch (_) { toast('通信できませんでした。あとでもう一度お試しください'); }
  t.disabled = false; renderLink();
});

// ---------- 起動 ----------
let lastDay = today();
function tick() { syTick(); msTick(); }
setInterval(tick, 10e3);
setInterval(() => { if (O && today() !== lastDay) { lastDay = today(); S.km = mk(lastDay); S.kdate = ''; render(); } }, 60e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden && O) { render(); syTick(true); msTick(); } });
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
