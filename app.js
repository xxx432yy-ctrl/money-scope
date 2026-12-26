/* Money Scope — 端末内だけで動く家計簿。記録は localStorage（任意で AES-GCM 暗号化）にのみ保存し、外部へは送信しない。 */
'use strict';
{
const VER = '1.19.1';

// ---------- 小さな道具 ----------
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const yen = n => (n < 0 ? '−' : '') + '¥' + Math.abs(Math.round(n)).toLocaleString('ja-JP');
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const mk = d => d.slice(0, 7);
const shiftM = (m, k) => { let [y, mo] = m.split('-').map(Number); mo += k; while (mo < 1) { mo += 12; y--; } while (mo > 12) { mo -= 12; y++; } return y + '-' + pad(mo); };
const dim = m => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo, 0).getDate(); };
const dnum = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const dstr = n => { const d = new Date(n * 864e5); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); };
const WD = '日月火水木金土';
const wday = s => new Date(dnum(s) * 864e5).getUTCDay();
const dlabel = d => Number(d.slice(5, 7)) + '月' + Number(d.slice(8)) + '日(' + WD[wday(d)] + ')';
const mlabel = m => m.slice(0, 4) + '年' + Number(m.slice(5)) + '月';
const md = d => Number(d.slice(5, 7)) + '/' + Number(d.slice(8));
const newId = () => 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const toHalf = s => String(s ?? '').normalize('NFKC').replace(/[，]/g, ',').replace(/[－−ー]/g, m => m === 'ー' ? m : '-');
const digits = s => Number(toHalf(s).replace(/[^\d]/g, '')) || 0;
const norm = s => toHalf(s).toLowerCase().replace(/\s+/g, '').replace(/[0-9]+/g, '');
const median = a => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : 0; };
const LS = {
  get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch (_) { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch (_) {} }
};
const PAY = ['現金', 'カード', '電子マネー', '口座引落'];
const SRC = { fixed: '固定費', csv: 'CSV', paste: '通知', pay: '受信箱', mail: 'メール', rcpt: 'レシート', kid: 'お手伝い' };
const DEFEXP = () => [['食費',50000],['日用品',10000],['住居',90000],['水道光熱',15000],['通信',8000],['交通',8000],['医療',5000],['教育',10000],['娯楽',15000],['衣服',8000],['交際',10000],['保険',10000],['その他',10000]].map(([n, b]) => ({ n, b }));
const BUILTIN = [
  [/セブン|ローソン|ファミリーマート|ファミマ|ミニストップ|デイリーヤマザキ|コンビニ|イオン|西友|ライフ|イトーヨーカドー|まいばすけっと|業務スーパー|スーパー|マルエツ|サミット|オーケー|成城石井|コープ|生協|ランチ|マクドナルド|スターバックス|スタバ|ドトール|吉野家|すき家|松屋|ガスト|サイゼリヤ|ベーカリー|パン/i, '食費'],
  [/マツモトキヨシ|マツキヨ|ウエルシア|スギ薬局|ツルハ|サンドラッグ|ドラッグ|ダイソー|セリア|無印|ニトリ|カインズ|ホームセンター|100円/i, '日用品'],
  [/JR|東日本旅客|メトロ|地下鉄|鉄道|バス|タクシー|GO|Suica|PASMO|ICOCA|ETC|駐車|ガソリン|ENEOS|出光|コスモ/i, '交通'],
  [/電力|でんき|電気|ガス|水道/i, '水道光熱'],
  [/docomo|ドコモ|au|KDDI|ソフトバンク|softbank|楽天モバイル|ahamo|povo|LINEMO|UQ|ワイモバイル|NURO|光回線|プロバイダ/i, '通信'],
  [/病院|クリニック|医院|歯科|薬局|調剤/i, '医療'],
  [/Netflix|Spotify|Apple\.com|iTunes|Amazon\s*Prime|プライム|Disney|U-NEXT|Hulu|YouTube|映画|シネマ|TOHO|カラオケ|書店|ブックオフ|Kindle|Nintendo|PlayStation|Steam/i, '娯楽'],
  [/ユニクロ|UNIQLO|GU|ZARA|H&M|しまむら|ABC-MART/i, '衣服'],
  [/保険|生命|損保/i, '保険'],
  [/家賃|管理費|住宅/i, '住居']
];

// ---------- 状態 ----------
let D = null;          // 保存されるデータ（ロック中は null）
let KEY = null, SALT = null; // パスコードから作った暗号鍵
const S = { cur: null, view: 'home', q: '', sample: false, rmode: '6m', calSel: null, km: mk(today()), kid: '', kdate: '' };

// おこづかい：こどもの動物アイコン・色と、お手伝いの絵（こども用タブレットのアプリと同じ並び）
const K_AV = ['🐶', '🐱', '🐰', '🐻', '🐼', '🦊', '🐨', '🐯', '🦁', '🐸', '🐧', '🦄', '🐹', '🐵', '🦖', '🐬'];
const K_COL = ['#ff5c8a', '#2f9bff', '#ff9f1a', '#22b573', '#8b5cf6', '#ff6b3d'];
// おこづかいの「ためる」（豚の貯金箱）の絵。タブレットと同じ
const K_PIG = '<svg class="kic" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="10" r="7" fill="#ffc93c" stroke="#e0a100" stroke-width="2"/><path d="M11 37c-5-1-6 5-2 6" fill="none" stroke="#ff6f9c" stroke-width="3" stroke-linecap="round"/><rect x="19" y="46" width="8" height="12" rx="3" fill="#ff6f9c"/><rect x="38" y="46" width="8" height="12" rx="3" fill="#ff6f9c"/><ellipse cx="32" cy="38" rx="22" ry="17" fill="#ff8fb1"/><path d="M18 27 15 14l12 8z" fill="#ff6f9c"/><rect x="25" y="21" width="13" height="4" rx="2" fill="#c2456f"/><ellipse cx="54" cy="40" rx="6" ry="5.5" fill="#ff6f9c"/><circle cx="52.5" cy="40" r="1.3" fill="#c2456f"/><circle cx="56" cy="40" r="1.3" fill="#c2456f"/><circle cx="44" cy="32" r="2.6" fill="#1f2a44"/></svg>';
const K_EM = ['🍽️', '👕', '🛁', '🗑️', '🛒', '🧹', '🍳', '🐶', '🌻', '🛏️', '👟', '📚', '🧺', '🪴', '🚗', '🧽', '🪥', '🎒', '🧸', '⭐'];
const K_EMAP = [[/皿|食器|茶碗/, '🍽️'], [/洗濯|服|たたむ|干す/, '👕'], [/風呂/, '🛁'], [/ゴミ|ごみ/, '🗑️'], [/買い物|おつかい|お使い/, '🛒'], [/掃除|そうじ|片付|片づけ|整理/, '🧹'], [/料理|ご飯|ごはん|配膳|食事/, '🍳'],
  [/犬|猫|ペット|えさ|散歩/, '🐶'], [/花|水やり|植物/, '🌻'], [/布団|ふとん|ベッド/, '🛏️'], [/靴|くつ/, '👟'], [/勉強|宿題|本|読書/, '📚'], [/車/, '🚗']];
const hEm = h => h.em || (K_EMAP.find(([re]) => re.test(h.n)) || [, '⭐'])[1];
function blank() {
  return { v: 2, set: { exp: DEFEXP(), inc: ['給与', '賞与', '副収入', 'その他'], sd: 1, carry: true, lockMin: 1, income: 0, save: 0, hh: 0, lines: 1 },
    items: [], fixed: [], fixedDone: {}, presets: [], rules: [], memo: {}, wish: [], seen: [], csvMaps: {}, tips: {}, pcat: {}, cards: [], lastbk: null, kids: [], chores: [], kdone: [], kpay: [], kbank: [], kshop: [], kplan: [], kcard: [] };
}
function normalize(d) {
  const b = blank();
  if (!d || typeof d !== 'object') return b;
  const o = { ...b, ...d, set: { ...b.set, ...(d.set || {}) } };
  o.set.exp = Array.isArray(o.set.exp) ? o.set.exp.map(c => ({ n: String(c.n), b: Number(c.b) || 0 })) : DEFEXP();
  o.set.inc = Array.isArray(o.set.inc) && o.set.inc.length ? o.set.inc.map(String) : b.set.inc;
  o.set.sd = Math.min(28, Math.max(1, Number(o.set.sd) || 1));
  o.set.hh = Math.min(4, Math.max(0, Number(o.set.hh) || 0)); o.set.lines = Math.min(9, Math.max(1, Number(o.set.lines) || 1));
  o.set.income = Math.max(0, Number(o.set.income) || 0); o.set.save = Math.max(0, Number(o.set.save) || 0);
  if (!Array.isArray(o.set.incomes)) o.set.incomes = o.set.income > 0 ? [{ id: 'inc1', n: '', amt: o.set.income, day: o.set.sd }] : [];
  o.set.incomes = o.set.incomes.filter(x => x && typeof x === 'object').slice(0, 4).map((x, i) => ({ id: String(x.id || 'inc' + (i + 1)), n: String(x.n || '').slice(0, 10), amt: Math.max(0, Number(x.amt) || 0), day: Math.min(31, Math.max(1, Number(x.day) || 1)) }));
  if (o.set.incomes.length) o.set.income = o.set.incomes.reduce((t, x) => t + x.amt, 0);
  for (const k of ['items', 'fixed', 'presets', 'rules', 'wish', 'seen', 'cards', 'kids', 'chores', 'kdone', 'kpay', 'kbank', 'kshop', 'kplan', 'kcard']) if (!Array.isArray(o[k])) o[k] = [];
  o.cards = o.cards.filter(c => c && typeof c === 'object').slice(0, 12).map(c => ({ id: String(c.id || newId()), name: String(c.name || '').slice(0, 20), brand: BRANDS.includes(c.brand) ? c.brand : 'その他', close: Math.min(31, Math.max(1, Number(c.close) || 31)), pay: Math.min(31, Math.max(1, Number(c.pay) || 27)), pm: [0, 1, 2].includes(Number(c.pm)) && c.pm !== '' && c.pm != null ? Number(c.pm) : 1 }));
  for (const k of ['fixedDone', 'memo', 'csvMaps', 'tips', 'pcat']) if (!o[k] || typeof o[k] !== 'object' || Array.isArray(o[k])) o[k] = {};
  o.kids = o.kids.filter(k => k && typeof k === 'object').map((k, i) => K_AV.includes(k.av) && Number.isInteger(k.col) ? k : { ...k, av: K_AV.includes(k.av) ? k.av : K_AV[i % K_AV.length], col: Number.isInteger(k.col) ? k.col % K_COL.length : i % K_COL.length });
  if (o._sync && (typeof o._sync !== 'object' || !o._sync.room)) delete o._sync;
  if (o.kroom && (typeof o.kroom !== 'object' || !o.kroom.room || !o.kroom.sec || !o.kroom.tk || !o.kroom.id)) o.kroom = null;
  if (o._sync) { const y = o._sync; for (const k of ['h', 't']) if (!y[k] || typeof y[k] !== 'object') y[k] = {}; if (!Array.isArray(y.q)) y.q = []; y.seq = Number(y.seq) || 0; }
  if (!o.started && o.items.length) o.started = o.items.reduce((m, x) => x.date < m ? x.date : m, o.items[0].date);
  o.items = o.items.filter(x => x && /^\d{4}-\d{2}-\d{2}$/.test(x.date)).map(x => ({ ...x, id: String(x.id || newId()), t: x.t === 'i' ? 'i' : 'e', amt: Math.abs(Number(x.amt)) || 0, cat: String(x.cat || 'その他') }));
  return o;
}
// v1（kkb:*）からの引き継ぎ
function fromV1(get) {
  const o = blank(); let found = false;
  const st = get('settings');
  if (st && Array.isArray(st.exp)) { o.set.exp = st.exp; o.set.inc = st.inc || o.set.inc; found = true; }
  for (const m of Object.keys(get.months || {})) { for (const x of get.months[m] || []) o.items.push(x); found = true; }
  return found ? o : null;
}
function loadV1() {
  const months = {}; let st = null;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k === 'kkb:settings') st = JSON.parse(localStorage.getItem(k));
      else if (k && /^kkb:m\d{4}-\d{2}$/.test(k)) months[k.slice(5)] = (JSON.parse(localStorage.getItem(k)) || {}).items || [];
    }
  } catch (_) {}
  const g = n => n === 'settings' ? st : null; g.months = months;
  return fromV1(g);
}

// ---------- 暗号化 ----------
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const ub64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function derive(pin, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function encrypt(key, salt, txt) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(txt));
  return { salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct)) };
}
async function decrypt(key, o) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64(o.iv) }, key, ub64(o.ct));
  return new TextDecoder().decode(pt);
}

// ---------- 保存 ----------
let saveT = null, flushing = Promise.resolve();
function save() { clearTimeout(saveT); saveT = setTimeout(flush, 250); }
function flush() {
  clearTimeout(saveT);
  if (!D) return flushing;
  if (typeof syCollect === 'function' && syCollect()) syLater(1200);
  const txt = JSON.stringify(D), key = KEY, salt = SALT;
  flushing = flushing.then(async () => {
    let ok;
    if (key) { ok = LS.set('ms:enc', JSON.stringify(await encrypt(key, salt, txt))); if (ok) LS.del('ms:data'); }
    else { ok = LS.set('ms:data', txt); if (ok) LS.del('ms:enc'); }
    if (!ok) toast('この端末に保存できませんでした（空き容量を確認してください）');
  }).catch(() => toast('保存に失敗しました'));
  return flushing;
}

// ---------- 期間（月の開始日対応） ----------
const sd = () => (D && D.set.sd) || 1;
function per(m) {
  const s = sd();
  if (s === 1) return { from: m + '-01', to: m + '-' + pad(dim(m)) };
  return { from: m + '-' + pad(s), to: shiftM(m, 1) + '-' + pad(s - 1) };
}
const periodOf = date => Number(date.slice(8)) >= sd() ? mk(date) : shiftM(mk(date), -1);
const pDays = p => dnum(p.to) - dnum(p.from) + 1;
const inP = (x, p) => x.date >= p.from && x.date <= p.to;

// ---------- サンプル（記録が1件もない間だけ表示。保存しない） ----------
const SAMPLE = (() => {
  const out = []; let s = 11; const r = () => (s = s * 16807 % 2147483647) / 2147483647; const pick = a => a[Math.floor(r() * a.length)];
  const T = today(), cm = mk(T);
  for (let k = 0; k < 14; k++) {
    const m = shiftM(cm, -k), last = k ? dim(m) : Number(T.slice(8));
    const add = (d, t, cat, amt, pay, memo, src) => { if (d <= last) out.push({ id: 's' + m + out.length, t, cat, amt: Math.round(amt), date: m + '-' + pad(d), pay, memo, src }); };
    add(25, 'i', '給与', 286000, '口座引落', '給与', 'fixed'); add(27, 'e', '住居', 88000, '口座引落', '家賃', 'fixed'); add(5, 'e', '保険', 9600, '口座引落', '医療保険', 'fixed');
    add(12, 'e', '水道光熱', 11000 + r() * 5000, 'カード', '電気・ガス'); add(15, 'e', '通信', 8800, 'カード', 'スマホ（大手キャリア）', 'fixed'); add(20, 'e', '教育', 8000, '口座引落', '英会話');
    add(3, 'e', '娯楽', 1490, 'カード', 'Netflix'); add(8, 'e', '娯楽', 980, 'カード', 'Spotify'); add(10, 'e', '娯楽', 1026, 'カード', 'Hulu');
    for (let d = 1; d <= last; d++) {
      if (r() < .78) add(d, 'e', '食費', 600 + r() * 3800, pick(['電子マネー', 'カード', '現金']), pick(['スーパー', 'コンビニ', 'パン屋', '八百屋', 'ランチ']));
      if (r() < .15) add(d, 'e', '日用品', 400 + r() * 2600, '電子マネー', pick(['洗剤', 'ティッシュ', '100円ショップ']));
      if (r() < .12) add(d, 'e', '交通', 300 + r() * 1800, '電子マネー', pick(['電車', 'バス', '駐車場']));
      if (r() < .08) add(d, 'e', '娯楽', 1200 + r() * 4800, 'カード', pick(['映画', '本', 'カフェ']));
      if (r() < .05) add(d, 'e', '交際', 3000 + r() * 5000, '現金', pick(['飲み会', 'お祝い']));
      if (r() < .04) add(d, 'e', '衣服', 2000 + r() * 7000, 'カード', '服');
    }
  }
  return out;
})();
const allItems = () => S.sample ? SAMPLE : D.items;
const itemsIn = p => allItems().filter(x => inP(x, p));
const sum = (a, t) => a.reduce((s, x) => s + (x.t === t ? x.amt : 0), 0);
const budget = () => D.set.exp.reduce((s, c) => s + (c.b || 0), 0);

// ---------- 自動分類 ----------
function catOf(memo, t) {
  const list = t === 'i' ? D.set.inc : D.set.exp.map(c => c.n);
  const ok = c => c && list.includes(c) ? c : null;
  const fb = t === 'i' ? (list.includes('その他') ? 'その他' : list[0]) : (list.includes('その他') ? 'その他' : list[0]);
  if (!memo) return fb;
  const n = norm(memo);
  if (ok(D.memo[n])) return D.memo[n];
  if (t === 'i') return fb;
  const lower = toHalf(memo).toLowerCase();
  for (const r of D.rules) if (r.k && lower.includes(toHalf(r.k).toLowerCase()) && ok(r.cat)) return r.cat;
  for (const [re, c] of BUILTIN) if (re.test(toHalf(memo)) && ok(c)) return c;
  return fb;
}
function learn(memo, cat) {
  const n = norm(memo); if (!n) return;
  D.memo[n] = cat;
  const keys = Object.keys(D.memo); if (keys.length > 3000) delete D.memo[keys[0]];
}

// ---------- 固定費の自動入力 ----------
function applyFixed() {
  if (!D) return 0;
  const T = today(), cm = mk(T); let n = 0;
  for (const f of D.fixed) {
    if (f.off) continue;
    let m = f.from, g = 0;
    while (m <= cm && g++ < 240) {
      const date = m + '-' + pad(Math.min(f.day, dim(m))), key = f.id + '|' + m;
      if (date <= T && !D.fixedDone[key]) {
        D.fixedDone[key] = 1;
        D.items.push({ id: 'fx' + f.id + '_' + m, t: f.t, amt: f.amt, cat: f.cat, date, pay: f.t === 'e' ? f.pay : '', memo: f.memo, ts: Date.now(), src: 'fixed', fid: f.id, ...(f.card && f.pay === 'カード' ? { card: f.card } : {}) });
        n++;
      }
      m = shiftM(m, 1);
    }
  }
  if (n) { S.sample = false; save(); }
  return n;
}
const planned = (f, p) => !f.off && (f.from <= mk(p.to) || p.to >= today());
const fixedPlan = p => D.fixed.filter(f => f.t === 'e' && planned(f, p)).reduce((s, f) => s + f.amt, 0);

// ---------- クレジットカード（締め日・支払日・引き落とし予定） ----------
const BRANDS = ['VISA', 'Mastercard', 'JCB', 'American Express', 'Diners Club', 'その他'];
const BRAND_S = { VISA: 'VISA', Mastercard: 'MC', JCB: 'JCB', 'American Express': 'AMEX', 'Diners Club': 'DC', その他: 'CARD' };
const mdw = d => md(d) + '(' + WD[wday(d)] + ')';
const cardName = c => c.name || c.brand;
const PMN = ['当月', '翌月', '翌々月'];
const dayLab = (d, suf) => d >= 31 ? '末日' + suf : d + '日' + suf;
// カード払いの記録がどのカードか（未指定ならメインのカード）
function cardOf(x) {
  if (!x || x.pay !== 'カード' || !D.cards.length) return null;
  return D.cards.find(c => c.id === x.card) || D.cards.find(c => c.id === D.set.mainCard) || D.cards[0];
}
const dOf = (m, day) => m + '-' + pad(Math.min(day, dim(m)));
// 日本の祝日（祝日法の現行ルールで計算。通信せずにiPhoneの中だけで求める）
const HOL = {};
function holidays(y) {
  if (HOL[y]) return HOL[y];
  const h = {}, d = (m, dd) => y + '-' + pad(m) + '-' + pad(dd), add = (k, n) => { h[k] = n; };
  const nthMon = (m, n) => { const w1 = wday(d(m, 1)); return d(m, 1 + ((8 - w1) % 7) + (n - 1) * 7); };
  const q = Math.floor((y - 1980) / 4), spring = Math.floor(20.8431 + 0.242194 * (y - 1980) - q), autumn = Math.floor(23.2488 + 0.242194 * (y - 1980) - q);
  add(d(1, 1), '元日'); add(nthMon(1, 2), '成人の日'); add(d(2, 11), '建国記念の日'); add(d(2, 23), '天皇誕生日'); add(d(3, spring), '春分の日');
  add(d(4, 29), '昭和の日'); add(d(5, 3), '憲法記念日'); add(d(5, 4), 'みどりの日'); add(d(5, 5), 'こどもの日');
  add(nthMon(7, 3), '海の日'); add(d(8, 11), '山の日'); add(nthMon(9, 3), '敬老の日'); add(d(9, autumn), '秋分の日');
  add(nthMon(10, 2), 'スポーツの日'); add(d(11, 3), '文化の日'); add(d(11, 23), '勤労感謝の日');
  // 国民の休日（祝日に挟まれた平日）
  for (const k of Object.keys(h)) { const n2 = dstr(dnum(k) + 2), mid = dstr(dnum(k) + 1); if (h[n2] && !h[mid] && wday(mid) !== 0) add(mid, '国民の休日'); }
  // 振替休日（日曜の祝日 → 次の祝日でない日）
  for (const k of Object.keys(h).sort()) if (wday(k) === 0) { let n = dnum(k) + 1; while (h[dstr(n)]) n++; add(dstr(n), '振替休日'); }
  return HOL[y] = h;
}
// 銀行が休みの日（土日・祝日・年末年始 12/31〜1/3）なら、その名前
function bankOff(s) {
  const w = wday(s), md2 = s.slice(5);
  if (md2 === '12-31' || md2 === '01-02' || md2 === '01-03') return '年末年始';
  return holidays(Number(s.slice(0, 4)))[s] || (w === 0 || w === 6 ? WD[w] + '曜' : '');
}
// 利用日 date の分は、いつ締めて、いつ引き落とされるか（銀行が休みの日は翌営業日）
function cycleOf(c, date) {
  const m = mk(date), cm = date <= dOf(m, c.close) ? m : shiftM(m, 1), close = dOf(cm, c.close);
  const from = dstr(dnum(dOf(shiftM(cm, -1), c.close)) + 1), base = dOf(shiftM(cm, c.pm), c.pay), off = bankOff(base);
  let n = dnum(base); while (bankOff(dstr(n))) n++;
  return { close, from, pay: dstr(n), base, off };
}
// これからの引き落とし（カードごと・締め単位）
function cardBills() {
  const T = today(), g = {};
  const get = (c, cy) => { const k = c.id + '|' + cy.close; return g[k] || (g[k] = { card: c, ...cy, amt: 0, plan: 0, items: [] }); };
  for (const x of D.items) { if (x.t !== 'e') continue; const c = cardOf(x); if (!c) continue; const cy = cycleOf(c, x.date); if (cy.pay < T) continue; const b = get(c, cy); b.amt += x.amt; b.items.push(x); }
  for (const c of D.cards) get(c, cycleOf(c, T));
  // まだ記録されていない固定費（カード払い）の予定も足す
  for (const f of D.fixed) {
    if (f.off || f.t !== 'e' || f.pay !== 'カード') continue; const c = cardOf({ pay: 'カード', card: f.card }); if (!c) continue;
    for (let i = 0; i < 2; i++) { const m = shiftM(mk(T), i), d = dOf(m, f.day); if (d <= T || m < f.from || D.fixedDone[f.id + '|' + m]) continue; const cy = cycleOf(c, d), b = g[c.id + '|' + cy.close]; if (b) b.plan += f.amt; }
  }
  return Object.values(g).sort((a, b) => a.pay.localeCompare(b.pay) || cardName(a.card).localeCompare(cardName(b.card)));
}
const brandTag = c => `<span class="brand" data-b="${esc(BRAND_S[c.brand])}">${esc(BRAND_S[c.brand])}</span>`;

// ---------- 給料が複数ある世帯（夫婦の給料日が別など） ----------
const incs = () => (D.set.incomes || []);
const incOn = () => incs().filter(x => x.amt > 0);
const incName = x => x.n || ('給料' + (incs().indexOf(x) + 1));
const multi = () => incOn().length >= 2;
const whoName = id => { const x = id && incs().find(y => y.id === id); return x ? incName(x) : ''; };
function syncInc() { if (incs().length) D.set.income = incs().reduce((t, x) => t + x.amt, 0); }
// 期間 p の中で「毎月 day 日」にあたる日付
function dayIn(day, p) {
  for (const m of [mk(p.from), mk(p.to)]) { const d = m + '-' + pad(Math.min(day, dim(m))); if (d >= p.from && d <= p.to) return d; }
  return null;
}
// 次の給料日までに使えるお金
function payInfo(c) {
  if (!multi() || !c.isCur || S.sample) return null;
  const T = today(), p = c.p;
  const pays = incOn().map(x => ({ ...x, name: incName(x), date: dayIn(x.day, p) })).filter(x => x.date).sort((a, b) => a.date.localeCompare(b.date));
  const got = pays.filter(x => x.date <= T), next = pays.find(x => x.date > T);
  if (!next) return null;
  const days = dnum(next.date) - dnum(T), recv = got.reduce((t, x) => t + x.amt, 0);
  if (!got.length) return { next, days, recv, pays, avail: null };
  const fixDue = D.fixed.filter(f => f.t === 'e' && planned(f, p)).reduce((t, f) => { const d = dayIn(f.day, p); return t + (d && d < next.date ? f.amt : 0); }, 0);
  const saveShare = c.income ? Math.round(c.saving * recv / c.income) : 0;
  const spent = c.a.filter(x => x.t === 'e' && x.src !== 'fixed' && x.date <= T).reduce((t, x) => t + x.amt, 0);
  const cash = recv - fixDue - saveShare - spent, freeLeft = c.free - spent;
  const avail = Math.min(cash, freeLeft);
  return { next, days, recv, pays, avail, perDay: avail / days, fixDue, saveShare, byCash: cash < freeLeft };
}

// ---------- 期間の計算（予算・日割り・予測） ----------
function calc(m) {
  const p = per(m), a = itemsIn(p), T = today(), days = pDays(p);
  const e = sum(a, 'e'), inc = sum(a, 'i'), B = budget();
  const fixRec = a.filter(x => x.t === 'e' && x.src === 'fixed').reduce((s, x) => s + x.amt, 0);
  const fixPart = Math.max(fixedPlan(p), fixRec);
  const fixIncPlan = D.fixed.filter(f => f.t === 'i' && planned(f, p)).reduce((s, f) => s + f.amt, 0);
  const demo = S.sample && !D.set.income && !fixIncPlan;
  const income = D.set.income || fixIncPlan || (demo ? 286000 : 0);
  const saving = demo ? 30000 : D.set.save;
  const freeOn = income > 0, free = income - fixPart - saving;
  const flexB = freeOn ? Math.max(0, free) : Math.max(0, B - fixPart), daily = flexB / days;
  const varA = a.filter(x => x.t === 'e' && x.src !== 'fixed');
  const isCur = T >= p.from && T <= p.to;
  const elapsed = isCur ? dnum(T) - dnum(p.from) + 1 : (T > p.to ? days : 0);
  const varSpent = varA.reduce((s, x) => s + x.amt, 0);
  const spentToday = varA.filter(x => x.date === T).reduce((s, x) => s + x.amt, 0);
  const before = varSpent - spentToday - varA.filter(x => x.date > T).reduce((s, x) => s + x.amt, 0);
  let todayAvail = 0, carry = 0;
  if (isCur) {
    if (D.set.carry) { const first = a.length ? a.reduce((m, x) => x.date < m ? x.date : m, a[0].date) : T, st = !S.sample && first > p.from ? first : p.from, ed = Math.max(0, dnum(T) - dnum(st)); carry = daily * ed - before; todayAvail = daily + carry - spentToday; }
    else { todayAvail = (flexB - before) / (days - elapsed + 1) - spentToday; }
  }
  const proj = elapsed >= 3 ? fixPart + varSpent / elapsed * days : null;
  const byPay = {}; for (const x of varA) byPay[x.pay || '現金'] = (byPay[x.pay || '現金'] || 0) + x.amt;
  return { p, a, e, inc, B, days, daily, flexB, fixPart, fixRec, isCur, elapsed, varSpent, todayAvail, carry, proj, income, saving, freeOn, free, byPay };
}

// ---------- 表示 ----------
// ---------- カテゴリのアイコン ----------
const IC = {
  food: '<path d="M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21V3c-2.2 1.6-3.5 4.4-3.5 8h3.5"/>',
  coffee: '<path d="M4 8h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8zM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3v2M12 3v2M5 21h10"/>',
  bag: '<path d="M5 8h14l-1.2 12.1a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9L5 8zM9 8V6.5a3 3 0 0 1 6 0V8"/>',
  house: '<path d="M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-5.5h4V20"/>',
  bolt: '<path d="M13 2.5 4.5 13.5H11l-1 8 8.5-11H12l1-8z"/>',
  phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 18h3"/>',
  train: '<rect x="5" y="3" width="14" height="13" rx="3"/><path d="M5 10h14M8.5 13h.01M15.5 13h.01M8.5 16 6.5 20.5M15.5 16l2 4.5"/>',
  car: '<path d="M5 16v-4l1.8-4.6A1 1 0 0 1 7.7 7h8.6a1 1 0 0 1 .9.6L19 12v4zM3.5 12h17M7 16v2.5M17 16v2.5M8 13.8h.01M16 13.8h.01"/>',
  med: '<rect x="3.5" y="3.5" width="17" height="17" rx="4.5"/><path d="M12 8v8M8 12h8"/>',
  book: '<path d="M4.5 5.5a2 2 0 0 1 2-2h13v14h-13a2 2 0 0 0-2 2v-14zM4.5 19.5a2 2 0 0 0 2 2h13v-4M8.5 7.5h7"/>',
  game: '<path d="M7 7h10a5 5 0 0 1 0 10c-1.6 0-2.4-1.5-3.5-1.5h-3C9.4 15.5 8.6 17 7 17A5 5 0 0 1 7 7zM7.5 10.5v3M6 12h3M15.5 11h.01M17.5 13h.01"/>',
  shirt: '<path d="M8.5 3.5 3 6.5l2 4 2.5-1v11h9v-11l2.5 1 2-4-5.5-3c-.6 1.4-1.9 2.2-3.5 2.2S9.1 4.9 8.5 3.5z"/>',
  gift: '<rect x="3.5" y="8" width="17" height="4" rx="1"/><path d="M5.5 12v8.5h13V12M12 8v12.5M12 8C10.5 4.5 7 4.3 7 6.3 7 7.6 9 8 12 8zM12 8c1.5-3.5 5-3.7 5-1.7C17 7.6 15 8 12 8z"/>',
  shield: '<path d="M12 3 19.5 6v6c0 4.6-3.2 7.8-7.5 9-4.3-1.2-7.5-4.4-7.5-9V6L12 3z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/>',
  yen: '<circle cx="12" cy="12" r="9"/><path d="m8.5 7 3.5 4.5L15.5 7M12 11.5V18M9 12.5h6M9 15.2h6"/>',
  star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5z"/>',
  up: '<path d="m3.5 16.5 6-6 4 4 7-7M15 7.5h5.5V13"/>',
  plane: '<path d="M10.5 13.5 3 11l1.5-1.5 8 .5 4-4.5c1-1 2.8-1.3 3.3-.8s.2 2.3-.8 3.3l-4.5 4 .5 8-1.5 1.5-2.5-7.5-3 3V20l-1.5 1L5.5 18.5 3 16.5l1-1.5h3z"/>',
  dots: '<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="3.2"/>',
  tag: '<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l9 9-8.7 8.7-9-9zM8 8h.01" />'
};
const ICMAP = [[/こづかい|小遣/, 'star'], [/外食|飲み|酒|カフェ|コーヒー/, 'coffee'], [/食|飯|グルメ/, 'food'], [/日用|雑貨|生活/, 'bag'], [/住|家賃|ローン/, 'house'], [/光熱|電気|ガス|水道/, 'bolt'], [/通信|スマホ|携帯|ネット/, 'phone'],
  [/車|ガソリン|駐車/, 'car'], [/交通|電車|移動/, 'train'], [/旅/, 'plane'], [/医|病院|薬|健康/, 'med'], [/教育|学|書籍|本|習い/, 'book'], [/娯楽|趣味|遊|レジャー|ゲーム/, 'game'],
  [/衣|服|ファッション/, 'shirt'], [/交際|贈|プレゼント|冠婚|祝/, 'gift'], [/保険/, 'shield'], [/美容|コスメ|ヘア|ペット/, 'heart'], [/賞与|ボーナス/, 'star'], [/副|投資|配当|利息/, 'up'], [/給|給料|収入/, 'yen'], [/その他/, 'dots']];
const icKey = (cat, t) => { const s = String(cat || ''); const m = ICMAP.find(([re]) => re.test(s)); return m ? m[1] : t === 'i' ? 'yen' : 'tag'; };
const icon = (cat, t, size = 20) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[icKey(cat, t)]}</svg>`;
const itemRow = x => `<button class="it" data-id="${esc(x.id)}"><span class="ic" style="--c:${catColor(x)}" title="${esc(x.cat)}">${icon(x.cat, x.t)}</span><span class="m"><b>${esc(x.memo || x.cat)}</b><small>${esc([x.cat, (cardOf(x) ? cardName(cardOf(x)) : x.pay), multi() ? whoName(x.who) : '', SRC[x.src]].filter(Boolean).join(' · '))}</small></span><span class="num ${x.t === 'e' ? '' : 'inc'}">${x.t === 'e' ? '' : '+'}${yen(x.amt)}</span></button>`;
const short = v => v >= 10000 ? (Math.round(v / 1000) / 10) + '万' : Math.round(v).toLocaleString('ja-JP');

function renderHeader() {
  const off = S.view === 'wish' || S.view === 'set';
  $('#mnav').classList.toggle('off', off);
  if (S.view === 'kid') { $('#mon').textContent = mlabel(S.km); $('#range').textContent = 'おこづかい'; return; }
  if (S.view === 'rep' && S.rmode === 'year') { $('#mon').textContent = S.cur.slice(0, 4) + '年'; $('#range').textContent = sd() === 1 ? '' : '月の開始日 ' + sd() + '日'; return; }
  $('#mon').textContent = mlabel(S.cur);
  const p = per(S.cur); $('#range').textContent = sd() === 1 ? '' : md(p.from) + '〜' + md(p.to);
}

const CC = ['#e8833a', '#3d8fd1', '#8a63d2', '#d65286', '#2a9d8f', '#c9a227', '#6c7a89', '#a0694b', '#55a630', '#c0392b', '#1f7a8c', '#9b59b6', '#7f8c8d'];
function catColor(x) { if (x.t === 'i') return 'var(--sl)'; const i = D.set.exp.findIndex(c => c.n === x.cat); return CC[(i < 0 ? 12 : i) % CC.length]; }
function renderHome() {
  const c = calc(S.cur), T = today(); renderSyncNote(); renderKidNote();
  const lb = D.lastbk, old = !S.sample && D.items.length > 0 && (!lb || dnum(T) - dnum(lb) > 30);
  const note = $('#homeNote');
  note.hidden = !(S.sample || old);
  note.className = 'note';
  note.innerHTML = S.sample ? '<span class="pill">サンプル表示中</span><span class="lab">最初の記録で消えます</span>' : old ? '<span class="lab">' + (lb ? '30日以上バックアップしていません' : 'バックアップがまだありません') + '</span><button class="btn sm" id="gobk">保存する</button>' : '';
  const total = c.freeOn ? c.free : c.B, used = c.freeOn ? c.varSpent : c.e, left = total - used;
  const mark = c.freeOn ? c.daily * c.elapsed : c.fixRec + c.daily * c.elapsed;
  $('#bigLab').textContent = c.freeOn ? (c.isCur ? '自由に使えるお金 残り' : '自由に使えるお金の残り') : '予算の残り';
  $('#big').textContent = yen(left); $('#big').classList.toggle('neg', left < 0);
  $('#fill').style.width = (total > 0 ? Math.min(100, used / total * 100) : (used ? 100 : 0)) + '%'; $('#fill').classList.toggle('over', used > total);
  const pace = $('#pace'); pace.hidden = !c.isCur || total <= 0; pace.style.left = (total > 0 ? Math.min(100, mark / total * 100) : 0) + '%';
  $('#hUse').innerHTML = `<b>${yen(used)}</b> / ${yen(total)}`;
  const ahead = mark - used;
  $('#hPace').innerHTML = !c.isCur ? '' : ahead >= 0 ? '<span class="pill good">ペース良好</span>' : `<span class="pill bad">目安を ${yen(-ahead)} 超過</span>`;
  $('#eqWrap').innerHTML = c.freeOn
    ? `<details class="eqd"><summary>内訳</summary><div class="eq"><span>手取り</span><span class="num">${yen(c.income)}</span><span>固定費</span><span class="num">−${yen(c.fixPart)}</span><span>先取り貯金</span><span class="num">−${yen(c.saving)}</span><span class="tot">自由に使えるお金</span><span class="num tot">${yen(c.free)}</span></div></details>`
    : '<button class="setup" id="goFree">手取りを入れると「自由に使えるお金」を表示します<b>設定 ›</b></button>';
  if (c.isCur) {
    $('#t1L').textContent = '今日あと'; $('#t1V').textContent = yen(c.todayAvail); $('#t1V').className = 'v' + (c.todayAvail < 0 ? ' exp' : '');
    $('#t1S').textContent = '1日 ' + yen(c.daily);
    $('#t2L').textContent = '月末の見込み';
    if (c.proj != null) { const rest = c.freeOn ? c.free - (c.proj - c.fixPart) : c.B - c.proj;
      $('#t2V').textContent = (rest >= 0 ? '+' : '') + yen(rest); $('#t2V').className = 'v ' + (rest >= 0 ? 'good' : 'exp'); $('#t2S').textContent = rest >= 0 ? '残りそう' : '足りなくなりそう'; }
    else { $('#t2V').textContent = '—'; $('#t2V').className = 'v'; $('#t2S').textContent = '3日目から表示'; }
  } else {
    $('#t1L').textContent = '収入'; $('#t1V').textContent = yen(c.inc); $('#t1V').className = 'v inc'; $('#t1S').textContent = '';
    $('#t2L').textContent = '支出'; $('#t2V').textContent = yen(c.e); $('#t2V').className = 'v exp'; $('#t2S').textContent = '収支 ' + yen(c.inc - c.e);
  }
  const tl = renderTips(), ts = tl.reduce((t, x) => t + x.save, 0);
  $('#homeTip').hidden = !tl.length;
  $('#homeTip').innerHTML = tl.length ? `<span><b>見直し提案 ${tl.length}件</b><small><span class="good">年 最大${yen(Math.round(ts * 12 / 100) * 100)}</span> · ${esc(tl[0].title)}${tl.length > 1 ? ' ほか' : ''}</small></span><span class="r">›</span>` : '';
  renderPayCard(c);
  renderPayMethods(c); renderBills();
  const wb = {}; if (multi()) for (const x of c.a) if (x.t === 'e' && x.src !== 'fixed') { const k = whoName(x.who) || '共通'; wb[k] = (wb[k] || 0) + x.amt; }
  const wk = ['共通', ...incOn().map(incName)].filter(k => wb[k]);
  $('#whoBk').hidden = wk.length < 2 && !(wk.length === 1 && wk[0] !== '共通');
  $('#whoBk').innerHTML = wk.length ? '<span class="lab">使った人</span>' + wk.map(k => `<span class="pill">${esc(k)} <b class="num" style="color:var(--ink)">${yen(wb[k])}</b></span>`).join('') : '';
  $('#preW').hidden = !D.presets.length;
  $('#presets').innerHTML = D.presets.map(p => `<button data-pre="${esc(p.id)}">${esc(p.memo || p.cat)}<small>${p.amt ? yen(p.amt) : '金額を入力'}</small></button>`).join('');
  const by = {}; for (const x of c.a) if (x.t === 'e') by[x.cat] = (by[x.cat] || 0) + x.amt;
  const cats = [...D.set.exp.map(k => ({ n: k.n, b: k.b, v: by[k.n] || 0 })), ...Object.keys(by).filter(n => !D.set.exp.some(k => k.n === n)).map(n => ({ n, b: 0, v: by[n] }))].filter(k => k.v).sort((x, y) => y.v - x.v);
  $('#catMore').hidden = cats.length <= 5; $('#catMore').textContent = S.catAll ? '閉じる' : 'すべて';
  $('#cats').innerHTML = (S.catAll ? cats : cats.slice(0, 5)).map(k => { const w = k.b ? Math.min(100, k.v / k.b * 100) : 100, o = k.b && k.v > k.b;
    return `<div class="crow"><span class="cn"><i class="ci" style="--c:${catColor({ t: 'e', cat: k.n })}">${icon(k.n, 'e', 15)}</i>${esc(k.n)}</span><div class="bar"><i class="${o ? 'over' : ''}" style="width:${w}%"></i></div><span class="v ${o ? 'exp' : ''}">${yen(k.v)}${k.b ? ` <small>/ ${yen(k.b)}</small>` : ''}</span></div>`; }).join('') || '<p class="empty">まだ支出がありません</p>';
  const q = S.q.trim().toLowerCase();
  const f = c.a.filter(x => !q || (x.memo || '').toLowerCase().includes(q) || x.cat.toLowerCase().includes(q)).sort((x, y) => y.date.localeCompare(x.date) || (y.ts || 0) - (x.ts || 0));
  const g = {}; for (const x of f) (g[x.date] = g[x.date] || []).push(x);
  $('#list').innerHTML = Object.keys(g).map(d => { const de = sum(g[d], 'e');
    return `<div class="day"><span>${dlabel(d)}</span><span class="num">${de ? yen(de) : ''}</span></div>` + g[d].map(itemRow).join(''); }).join('')
    || `<p class="empty">${q ? '見つかりません' : '右下の ＋ から記録しましょう'}</p>`;
}

// 支払い方法ごとの合計（固定費も含む、この期間の支出すべて）
const PAYC = { 現金: 'var(--gold,#c8a24a)', カード: 'var(--sl)', 電子マネー: 'var(--teal,#2a9d8f)', 口座引落: 'var(--mute)' };
function renderPayMethods(c) {
  const el = $('#payCard2'), by = {}, byCard = {};
  if (S.sample) { el.hidden = true; return; }
  for (const x of c.a) { if (x.t !== 'e') continue; const k = PAY.includes(x.pay) ? x.pay : '現金'; by[k] = (by[k] || 0) + x.amt; const cd = cardOf(x); if (cd) byCard[cd.id] = (byCard[cd.id] || 0) + x.amt; }
  const tot = Object.values(by).reduce((t, v) => t + v, 0);
  el.hidden = !tot; if (!tot) return;
  const keys = PAY.filter(k => by[k]);
  el.innerHTML = `<div class="h2r"><h2>支払い方法</h2><span class="lab">合計 ${yen(tot)}</span></div>
    <div class="pmbar">${keys.map(k => `<i style="width:${by[k] / tot * 100}%;background:${PAYC[k]}"></i>`).join('')}</div>
    ${keys.map(k => `<div class="pmr"><span><i class="pmd" style="background:${PAYC[k]}"></i>${esc(k)}</span><span class="num">${yen(by[k])}</span><span class="pmp">${Math.round(by[k] / tot * 100)}%</span></div>`
      + (k === 'カード' && D.cards.length ? D.cards.filter(cd => byCard[cd.id]).map(cd => `<div class="pmr sub"><span>${brandTag(cd)}${esc(cardName(cd))}</span><span class="num">${yen(byCard[cd.id])}</span><span class="pmp"></span></div>`).join('') : '')).join('')}`;
}
// カードの引き落とし予定（いつ・いくら）
function renderBills() {
  const el = $('#billCard'), T = today();
  if (S.sample) { el.hidden = true; return; }
  if (!D.cards.length) {
    const used = D.items.some(x => x.t === 'e' && x.pay === 'カード');
    el.hidden = !used;
    el.innerHTML = used ? '<button class="setup" id="goCard">カードを登録すると、引き落とし日と金額がわかります<b>設定 ›</b></button>' : '';
    return;
  }
  const bills = cardBills().filter(b => b.amt + b.plan > 0 || b.close >= T), near = bills.filter(b => b.amt + b.plan > 0);
  const next = near[0];
  el.hidden = false;
  el.innerHTML = `<div class="h2r"><h2>カードの引き落とし</h2>${next ? `<span class="lab">次回 ${mdw(next.pay)}</span>` : ''}</div>`
    + (bills.length ? bills.map(b => { const fixed = b.close < T, sum = b.amt + b.plan, days = dnum(b.pay) - dnum(T);
      return `<details class="bill"><summary><span class="bd"><b>${md(b.pay)}</b><small>${WD[wday(b.pay)]}曜</small>${days === 0 ? '<em>今日</em>' : days <= 7 ? '<em>あと' + days + '日</em>' : ''}</span>
        <span class="bn">${brandTag(b.card)}<span><b>${esc(cardName(b.card))}</b><small>${fixed ? '確定' : '締め前（' + md(b.close) + '締め）'} · ${md(b.from)}〜${md(b.close)}利用分${b.off ? ` · ${md(b.base)}が${esc(b.off)}のため翌営業日` : ''}</small></span></span>
        <span class="num ba ${fixed ? '' : 'tent'}">${yen(sum)}</span></summary>
        <div class="bil">${b.items.sort((x, y) => y.date.localeCompare(x.date)).map(x => `<div class="bir"><span>${md(x.date)}</span><span>${esc(x.memo || x.cat)}</span><span class="num">${yen(x.amt)}</span></div>`).join('') || '<p class="p">まだ利用がありません</p>'}
        ${b.plan ? `<div class="bir plan"><span></span><span>固定費の予定</span><span class="num">${yen(b.plan)}</span></div>` : ''}</div></details>`; }).join('')
      : '<p class="empty">予定はありません</p>')
    + (near.length > 1 ? `<p class="bsum">これからの引き落とし合計 <b class="num">${yen(near.reduce((t, b) => t + b.amt + b.plan, 0))}</b></p>` : '');
}

function renderPayCard(c) {
  const el = $('#payCard'), q = payInfo(c);
  el.hidden = !q; if (!q) return;
  const dd = md(q.next.date) + '（' + ['日', '月', '火', '水', '木', '金', '土'][wday(q.next.date)] + '）';
  const tl = q.pays.map(x => `<span class="pst ${x.date <= today() ? 'on' : ''}"><i></i>${Number(x.date.slice(8))}日 ${esc(x.name)}<b class="num">${yen(x.amt)}</b></span>`).join('');
  el.innerHTML = `<div class="h2r"><span class="lab">次の給料日</span><span class="pnx"><b>${dd} ${esc(q.next.name)}</b> · あと${q.days}日</span></div>`
    + (q.avail == null
      ? `<p class="p" style="margin:6px 0 0">月の開始日を給料日にそろえると、次の給料日まで使えるお金を表示します。</p><button class="lnk" id="goSd">設定する ›</button>`
      : `<div class="pv"><span class="lab">それまでに使えるお金</span><span class="v num ${q.avail < 0 ? 'exp' : ''}">${yen(q.avail)}</span><span class="s">1日 ${yen(Math.max(0, q.perDay))}</span></div>`
        + (q.byCash ? `<p class="pnote">入金済み${yen(q.recv)}から${q.fixDue ? '固定費' + yen(q.fixDue) + '・' : ''}貯金分を引いた額</p>` : ''))
    + `<div class="pstl">${tl}</div>`;
}

function renderCal() {
  const c = calc(S.cur), p = c.p, T = today(), start = dnum(p.from), end = dnum(p.to);
  const by = {}; for (const x of c.a) if (x.t === 'e' && x.src !== 'fixed') by[x.date] = (by[x.date] || 0) + x.amt;
  const fixBy = {}; for (const x of c.a) if (x.t === 'e' && x.src === 'fixed') fixBy[x.date] = (fixBy[x.date] || 0) + x.amt;
  let h = ['日', '月', '火', '水', '木', '金', '土'].map((w, i) => `<div class="wd ${i === 0 ? 'su' : i === 6 ? 'sa' : ''}">${w}</div>`).join('');
  for (let i = 0; i < wday(p.from); i++) h += '<div class="cd pad0"></div>';
  let zero = 0, past = 0;
  const payD = {}; if (!S.sample) for (const x of incOn()) { const d = dayIn(x.day, p); if (d) (payD[d] = payD[d] || []).push(incName(x)); }
  for (let n = start; n <= end; n++) {
    const d = dstr(n), v = by[d] || 0, fu = d > T, r = c.daily ? v / c.daily : (v ? 1 : 0);
    const lv = !v ? '' : r < .5 ? 'l1' : r <= 1 ? 'l2' : r < 2 ? 'l3' : 'l4';
    if (!fu) { past++; if (!v) zero++; }
    h += `<button class="cd ${lv} ${!v && !fu ? 'z' : ''} ${fu ? 'fu' : ''} ${d === T ? 'td' : ''} ${d === S.calSel ? 'sel' : ''}" data-d="${d}" aria-label="${dlabel(d)} 支出${yen(v + (fixBy[d] || 0))}${payD[d] ? ' 給料日 ' + payD[d].join('・') : ''}"><span class="dn">${Number(d.slice(8))}${payD[d] ? '<i class="pdot"></i>' : ''}</span><span class="dv">${fu ? '' : v ? short(v) : '0'}</span></button>`;
  }
  $('#cal').innerHTML = h;
  $('#calKpi').innerHTML = `<div><span class="lab">支出ゼロの日</span><span class="num good">${zero}日</span></div><div><span class="lab">1日平均</span><span class="num">${yen(past ? c.varSpent / past : 0)}</span></div>`;
  const sel = S.calSel && inP({ date: S.calSel }, p) ? S.calSel : null;
  $('#calDayH').textContent = sel ? dlabel(sel) : '日付をタップ';
  $('#calAdd').hidden = !sel;
  $('#calList').innerHTML = sel ? (c.a.filter(x => x.date === sel).map(itemRow).join('') || '<p class="empty">この日の記録はありません</p>') : '';
}

function bars(rows) {
  const mx = Math.max(1, ...rows.map(r => Math.max(r.i, r.e)));
  return rows.map(r => `<div class="trow"><span>${esc(r.l)}</span><div class="bars"><i style="width:${r.i / mx * 100}%;background:var(--sl)"></i><i style="width:${r.e / mx * 100}%;background:var(--red)"></i></div><span class="v num"><span class="inc">${yen(r.i)}</span><br><span class="exp">${yen(r.e)}</span></span></div>`).join('');
}
const kpis = (ai, ae, li, le) => `<div><span class="lab">${li}</span><span class="num inc">${yen(ai)}</span></div><div><span class="lab">${le}</span><span class="num exp">${yen(ae)}</span></div><div><span class="lab">収支</span><span class="num ${ai - ae < 0 ? 'exp' : ''}">${yen(ai - ae)}</span></div><div><span class="lab">貯蓄率</span><span class="num">${ai ? Math.round((ai - ae) / ai * 100) + '%' : '—'}</span></div>`;

function renderRep() {
  $('#rm6').setAttribute('aria-pressed', S.rmode === '6m'); $('#rmY').setAttribute('aria-pressed', S.rmode === 'year');
  $('#rep6').hidden = S.rmode !== '6m'; $('#repY').hidden = S.rmode !== 'year';
  if (S.rmode === '6m') {
    const ms = [...Array(6)].map((_, i) => shiftM(S.cur, i - 5));
    const rows = ms.map(m => { const a = itemsIn(per(m)); return { l: Number(m.slice(5)) + '月', i: sum(a, 'i'), e: sum(a, 'e') }; });
    $('#trendH').textContent = mlabel(ms[0]) + '〜' + mlabel(ms[5]);
    $('#trend').innerHTML = bars(rows);
    const used = rows.filter(r => r.i || r.e), n = used.length || 1;
    $('#kpi').innerHTML = kpis(used.reduce((s, r) => s + r.i, 0) / n, used.reduce((s, r) => s + r.e, 0) / n, '平均収入', '平均支出');
    const by = {}; for (const m of ms) for (const x of itemsIn(per(m))) if (x.t === 'e') by[x.cat] = (by[x.cat] || 0) + x.amt;
    const list = Object.entries(by).map(([k, v]) => [k, v / n]).sort((a, b) => b[1] - a[1]), am = Math.max(1, ...list.map(x => x[1]));
    $('#avg').innerHTML = list.map(([k, v]) => { const b = (D.set.exp.find(c => c.n === k) || {}).b || 0;
      return `<div class="crow"><span class="cn"><i class="ci" style="--c:${catColor({ t: 'e', cat: k })}">${icon(k, 'e', 15)}</i>${esc(k)}</span><div class="bar"><i class="${b && v > b ? 'over' : ''}" style="width:${v / am * 100}%"></i></div><span class="v num">${yen(v)} <small>/ ${b ? yen(b) : '—'}</small></span></div>`; }).join('') || '<p class="empty">記録がありません</p>';
  } else {
    const Y = S.cur.slice(0, 4), PY = String(Y - 1);
    const yr = y => { const from = per(y + '-01').from, to = per(y + '-12').to; return allItems().filter(x => x.date >= from && x.date <= to); };
    const a = yr(Y), pa = yr(PY);
    $('#ykpi').innerHTML = kpis(sum(a, 'i'), sum(a, 'e'), Y + '年の収入', Y + '年の支出');
    $('#ytrend').innerHTML = bars([...Array(12)].map((_, i) => { const m = Y + '-' + pad(i + 1), b = itemsIn(per(m)); return { l: (i + 1) + '月', i: sum(b, 'i'), e: sum(b, 'e') }; }));
    const cy = {}, cp = {}; for (const x of a) if (x.t === 'e') cy[x.cat] = (cy[x.cat] || 0) + x.amt; for (const x of pa) if (x.t === 'e') cp[x.cat] = (cp[x.cat] || 0) + x.amt;
    const keys = [...new Set([...Object.keys(cy), ...Object.keys(cp)])].sort((x, y) => (cy[y] || 0) - (cy[x] || 0));
    $('#ycat').innerHTML = `<thead><tr><th>カテゴリ</th><th>${Y}年</th><th>${PY}年</th><th>増減</th></tr></thead><tbody>` + keys.map(k => { const d = (cy[k] || 0) - (cp[k] || 0);
      return `<tr><td>${esc(k)}</td><td class="num">${yen(cy[k] || 0)}</td><td class="num">${cp[k] ? yen(cp[k]) : '—'}</td><td class="num ${d > 0 ? 'exp' : 'inc'}">${cp[k] ? (d > 0 ? '+' : '') + yen(d) : '—'}</td></tr>`; }).join('') + '</tbody>';
    if (!keys.length) $('#ycat').innerHTML = '<tbody><tr><td>記録がありません</td></tr></tbody>';
  }
  renderSubs();
  renderTips();
}

function detectSubs() {
  const from = shiftM(mk(today()), -11) + '-01', g = {};
  for (const x of allItems()) {
    if (x.t !== 'e' || x.date < from || !x.memo) continue;
    const k = norm(x.memo); if (!k) continue;
    (g[k] = g[k] || []).push(x);
  }
  const out = [];
  for (const k in g) {
    const a = g[k], months = new Set(a.map(x => mk(x.date))), med = median(a.map(x => x.amt));
    const steady = a.filter(x => Math.abs(x.amt - med) <= med * .15);
    const fixed = a.some(x => x.src === 'fixed');
    if (fixed || new Set(steady.map(x => mk(x.date))).size >= 3) {
      const last = a.reduce((m, x) => x.date > m.date ? x : m, a[0]);
      out.push({ name: last.memo, cat: last.cat, amt: med, yearly: med * 12, n: months.size, last: last.date, pay: last.pay, fixed: fixed || (!S.sample && D.fixed.some(f => norm(f.memo) === k)) });
    }
  }
  for (const f of S.sample ? [] : D.fixed) if (!f.off && f.t === 'e' && !out.some(o => norm(o.name) === norm(f.memo))) out.push({ name: f.memo, cat: f.cat, amt: f.amt, yearly: f.amt * 12, n: 0, last: null, fixed: true });
  return out.sort((a, b) => b.yearly - a.yearly);
}
function renderSubs() {
  const s = detectSubs(), tot = s.reduce((t, x) => t + x.yearly, 0);
  $('#subs').innerHTML = s.length ? `<p class="p">年間 <b class="num exp" style="font-size:17px">${yen(tot)}</b></p>` + s.map((x, i) => `<div class="eqs"><span><b>${esc(x.name)}</b><small>月 ${yen(x.amt)} · ${esc(x.cat)}</small></span><span class="r"><span class="num">年 ${yen(x.yearly)}</span>${x.fixed ? '<br><small>固定費</small>' : `<br><button class="btn sm" data-sub="${i}">固定費に登録</button>`}</span></div>`).join('')
    : '<p class="empty">見つかっていません</p>';
  $('#subs').dataset.json = JSON.stringify(s);
}

// ---------- 見直し提案（相場はアプリ内蔵の目安。ネットには接続しない） ----------
// 内蔵の相場（月1回 market.json で上書きされる。改修時は MKT_BUILT と一緒に更新する）
let MKT_ASOF = '2026年12月';
const MOBILE = /docomo|ドコモ|(^|[^a-z])au([^a-z]|$)|kddi|ソフトバンク|softbank|楽天モバイル|ahamo|povo|linemo|uq|ワイモバイル|y!mobile|mineo|iij|スマホ|携帯/i;
const NET = /光回線|ひかり|フレッツ|nuro|プロバイダ|インターネット|ネット回線|wi-?fi|ホームルーター|[ァ-ヶa-z]光/i;
const ELEC = /電気|電力|でんき/i, GAS = /ガス/i, WATER = /水道/i;
const MKT = [
  { id: 'mobile', name: 'スマホ代', test: m => MOBILE.test(m) && !NET.test(m) && !/光熱|電気|でんき|ガス/.test(m), line: true, good: 3000, over: 5000,
    ref: '大手キャリアの通信・通話料は平均 約¥4,400、サブブランド・格安SIMなら¥1,000〜3,000台（1回線あたり）',
    tip: '使っているデータ量に合ったプランか確認し、サブブランドや格安SIMへの乗り換えも比べてみましょう。端末代の分割が含まれる場合は、その分を除いて考えてください。' },
  { id: 'net', name: 'ネット回線', test: m => NET.test(m) && !/光熱/.test(m), good: 5000, over: 6500,
    ref: '光回線の相場はマンション 約¥4,400、戸建て 約¥5,500',
    tip: 'スマホとのセット割、契約期間が終わった後の乗り換え、使っていないオプションの解約を確認しましょう。' },
  { id: 'eg', name: '電気・ガス代', test: m => ELEC.test(m) && GAS.test(m) && !/ガソリン/.test(m), hh: [9800, 15100, 17000, 18600], rate: 1.25,
    ref: '家計調査をもとにした月平均の目安', tip: '電気とガスのセット割や会社の切り替え、契約アンペアの見直しで下がることがあります。' },
  { id: 'elec', name: '電気代', test: m => ELEC.test(m) && !GAS.test(m), hh: [6500, 10500, 12000, 13500], rate: 1.25,
    ref: '家計調査をもとにした月平均の目安', tip: '電力会社・料金プランの比較、契約アンペアの見直し、古いエアコンや冷蔵庫の買い替えで下がることがあります。' },
  { id: 'gas', name: 'ガス代', test: m => GAS.test(m) && !ELEC.test(m) && !/ガソリン|ガススタ/.test(m), hh: [3300, 4600, 5000, 5100], rate: 1.3,
    ref: '家計調査をもとにした月平均の目安', tip: 'ガス会社の切り替えや電気とのセット割、給湯温度を下げる、シャワーの時間を短くするなどが効果的です。' },
  { id: 'water', name: '水道代', test: m => WATER.test(m), hh: [2300, 4300, 5400, 6100], rate: 1.3,
    ref: '家計調査をもとにした月平均の目安（2か月ごとの請求は月額に換算）', tip: '節水シャワーヘッドや食洗機の利用、水漏れがないかの確認で下がることがあります。' },
  { id: 'ins', name: '保険料', test: (m, c) => c === '保険' || /保険|生命|損保|共済/.test(m), hh: [15000, 31000, 31000, 31000], rate: 1.2,
    ref: '生命保険の払込額は世帯平均 年約37万円（月約3.1万円）',
    tip: '保障の重なり、子どもの独立など状況の変化、公的保障（高額療養費制度など）でまかなえる分がないか確認しましょう。' }
];
const VIDEO = /netflix|hulu|u-next|disney|dazn|abema|lemino|fod|prime\s*video|dアニメ|wowow|telasa/i;
const MUSIC = /spotify|apple\s*music|youtube\s*music|line\s*music|amazon\s*music|awa([^a-z]|$)/i;
const CONV = /セブン|ローソン|ファミリーマート|ファミマ|ミニストップ|デイリーヤマザキ|newdays|ニューデイズ|コンビニ/i;
const FEE = /手数料|atm|振込料|払込料|延滞|リボ/i;
// ---------- 相場データの月1回更新 ----------
// アプリの置き場所（同じサイト）にある公開ファイル market.json を受け取るだけ。家計の記録は一切送らない。
// 受け取った値は形と範囲を確かめてから使い、だめなら内蔵の値のまま。
const MKT_BUILT = '2026-12-07';
const MKT_NUM = { good: [0, 100000], over: [0, 100000], rate: [1, 3] };
function applyMarket(o) {
  if (!o || o.v !== 1 || typeof o.asOf !== 'string' || typeof o.updated !== 'string' || o.updated < MKT_BUILT || !o.items || typeof o.items !== 'object') return false;
  let n = 0;
  for (const k of MKT) {
    const x = o.items[k.id]; if (!x || typeof x !== 'object') continue;
    for (const [f, [lo, hi]] of Object.entries(MKT_NUM)) if (f in k && typeof x[f] === 'number' && x[f] >= lo && x[f] <= hi) k[f] = x[f];
    if (k.hh && Array.isArray(x.hh) && x.hh.length === 4 && x.hh.every(v => typeof v === 'number' && v > 0 && v < 200000)) k.hh = x.hh.slice();
    for (const f of ['ref', 'tip']) if (typeof x[f] === 'string' && x[f].length <= 300) k[f] = x[f];
    n++;
  }
  if (n) MKT_ASOF = o.asOf.slice(0, 20);
  return n > 0;
}
try { applyMarket(JSON.parse(LS.get('ms:mkt') || 'null')); } catch (_) {}
const mktOn = () => LS.get('ms:mktOff') !== '1';
async function updateMarket(force) {
  const T = today(), ym = T.slice(0, 7);
  if (!force && (!mktOn() || LS.get('ms:mktOk') === ym || LS.get('ms:mktTry') === T)) return null;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost') return 'local';
  if (!navigator.onLine) return 'offline';
  LS.set('ms:mktTry', T);
  try {
    const r = await fetch('market.json?m=' + ym, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!r.ok) return 'error';
    const txt = await r.text(); if (txt.length > 50000) return 'error';
    const o = JSON.parse(txt);
    LS.set('ms:mktOk', ym); LS.set('ms:mktAt', T);
    if (!applyMarket(o)) return 'same';
    LS.set('ms:mkt', txt);
    if (D) render();
    return 'ok';
  } catch (_) { return 'error'; }
}
const midx = m => { const [y, mo] = m.split('-').map(Number); return y * 12 + mo; };

// 固定費の登録があればその金額、なければ過去12か月の実績から月平均
function monthlyOf(test) {
  const fx = S.sample ? [] : D.fixed.filter(f => !f.off && f.t === 'e' && test(toHalf(f.memo || ''), f.cat));
  if (fx.length) return { amt: fx.reduce((s, f) => s + f.amt, 0), fids: fx.map(f => f.id) };
  const cm = periodOf(today()), from = per(shiftM(cm, -12)).from, to = per(cm).to;
  const a = allItems().filter(x => x.t === 'e' && x.date >= from && x.date <= to && test(toHalf(x.memo || ''), x.cat));
  if (!a.length) return null;
  const ms = [...new Set(a.map(x => periodOf(x.date)))].sort();
  const gaps = ms.slice(1).map((m, i) => midx(m) - midx(ms[i])), g = gaps.length ? Math.max(1, median(gaps)) : 1;
  return { amt: a.reduce((s, x) => s + x.amt, 0) / (midx(ms[ms.length - 1]) - midx(ms[0]) + g), fids: [] };
}
const tipState = () => S.sample ? (S.tipsS = S.tipsS || {}) : D.tips;
const tipShown = id => { const s = tipState()[id]; return !s || (s.st !== 'yes' && dnum(today()) - dnum(s.at) >= 365); };

function buildTips() {
  const out = [], hh = D.set.hh, lines = D.set.lines || 1, used = new Set();
  for (const k of MKT) {
    if (k.hh && !hh) continue;
    const r = monthlyOf(k.test); if (!r) continue;
    const per1 = k.line ? r.amt / lines : r.amt, good = k.hh ? k.hh[Math.min(4, hh) - 1] : k.good;
    const over = k.hh ? good * k.rate : k.over;
    if (per1 <= over) continue;
    const saveM = (per1 - good) * (k.line ? lines : 1);
    out.push({ id: 'mkt:' + k.id, kind: 'mkt', title: k.name, now: r.amt, nowL: k.line && lines > 1 ? `（${lines}回線・1回線 ${yen(per1)}）` : '',
      ref: k.ref + (k.hh ? `（${hh >= 4 ? '4人以上' : hh + '人'}世帯 約${yen(good)}）` : ''), good: good * (k.line ? lines : 1), save: saveM, tip: k.tip, fids: r.fids });
  }
  // 同じジャンルのサブスクの重なり
  const subs = detectSubs();
  for (const [id, re, name] of [['dup:video', VIDEO, '動画配信'], ['dup:music', MUSIC, '音楽配信']]) {
    const a = subs.filter(s => re.test(toHalf(s.name))); if (a.length < 2) continue;
    const keep = Math.max(...a.map(s => s.amt)), tot = a.reduce((s, x) => s + x.amt, 0);
    out.push({ id, kind: 'own', title: name + 'サブスクが' + a.length + '件', now: tot, ref: a.map(s => s.name + ' ' + yen(s.amt)).join('・'), good: keep, save: tot - keep,
      tip: '見ていない・聴いていないサービスは解約し、見たい作品があるときだけ1か月契約する方法もあります。', fids: [] });
  }
  // 自分の支出の傾向（締まった月だけで判定）
  const cm = periodOf(today()), past = [1, 2, 3, 4, 5].map(k => shiftM(cm, -k)), pa = past.map(m => itemsIn(per(m)).filter(x => x.t === 'e'));
  const started = S.sample ? '' : (D.started || '');
  const full = pa.map((a, i) => !started || per(past[i]).from >= started);
  if (full[0] && full[1]) {
    for (const c of D.set.exp) {
      if (!c.b || ['住居', '保険'].includes(c.n)) continue;
      const v = [0, 1].map(i => pa[i].filter(x => x.cat === c.n).reduce((s, x) => s + x.amt, 0));
      if (v.every(x => x > c.b * 1.1)) {
        const avg = (v[0] + v[1]) / 2;
        out.push({ id: 'over:' + c.n, kind: 'own', title: c.n + 'が2か月続けて予算オーバー', now: avg, ref: '予算 ' + yen(c.b) + '／月', good: c.b, save: avg - c.b,
          tip: '明細で多かったお店や日を確認しましょう。ワンタップ記録や保留リストで「その場の判断」を減らすのも効果的です。予算が実態に合っていない場合は予算の見直しも。', fids: [] });
        used.add(c.n);
      }
    }
    const cv = [0, 1].map(i => pa[i].filter(x => CONV.test(toHalf(x.memo || ''))));
    const cn = (cv[0].length + cv[1].length) / 2, ct = (cv[0].concat(cv[1])).reduce((s, x) => s + x.amt, 0) / 2;
    if (cn >= 12 && ct >= 5000)
      out.push({ id: 'conv', kind: 'own', title: 'コンビニが月' + Math.round(cn) + '回', now: ct, ref: '直近2か月の平均', good: ct / 2, save: ct / 2,
        tip: '回数を半分にするだけで、この金額が浮きます。飲み物やおやつはスーパーでまとめ買いするのがおすすめです。', fids: [] });
  }
  if (full[0] && full[1] && full[2]) {
    const fe = [0, 1, 2].flatMap(i => pa[i].filter(x => FEE.test(toHalf(x.memo || '')))), ft = fe.reduce((s, x) => s + x.amt, 0) / 3;
    if (ft >= 300)
      out.push({ id: 'fee', kind: 'own', title: '手数料・リボの支払い', now: ft, ref: '直近3か月の平均（' + fe.length + '件）', good: 0, save: ft,
        tip: 'ATMは手数料無料の時間帯・銀行を使い、振込は無料回数のあるネット銀行へ。リボ払い・分割払いは金利が高いので、一括払いへの変更や繰り上げ返済を検討しましょう。', fids: [] });
  }
  if (full.every(Boolean)) {
    for (const c of D.set.exp) {
      if (used.has(c.n) || ['住居', '保険', '医療', '教育'].includes(c.n)) continue;
      const v = pa.slice(0, 4).map(a => a.filter(x => x.cat === c.n && x.src !== 'fixed').reduce((s, x) => s + x.amt, 0));
      const base = (v[1] + v[2] + v[3]) / 3, diff = v[0] - base;
      if (base > 0 && diff >= 5000 && v[0] >= base * 1.3)
        out.push({ id: 'up:' + c.n, kind: 'own', title: c.n + 'が増えています', now: v[0], ref: 'その前3か月の平均 ' + yen(base), good: base, save: diff,
          tip: '先月だけの特別な出費なら問題ありません。続くようなら、何が増えたかを明細で確認しましょう。', fids: [] });
    }
  }
  return out.filter(t => t.save >= 300).sort((a, b) => b.save - a.save);
}

function renderTips() {
  const all = buildTips(), st = tipState(), list = all.filter(t => tipShown(t.id));
  const act = Object.entries(st).filter(([, s]) => s.st === 'yes');
  const got = Object.values(st).filter(s => s.st === 'done' && s.got > 0).reduce((t, s) => t + s.got, 0);
  $('#tipsCard').hidden = !list.length && !act.length && !got && !!D.set.hh;
  let h = got ? `<p class="p">見直しの効果 <b class="num good" style="font-size:17px">年 ${yen(got * 12)}</b></p>` : '';
  h += list.map(t => `<div class="tip"><div class="th"><b>${esc(t.title)}</b><span class="pill good">年 約${yen(Math.round(t.save * 12 / 100) * 100)}</span></div>
    <div class="tn"><span>今 <b class="num">${yen(t.now)}</b>/月${esc(t.nowL || '')}</span><span>目安 <b class="num">${yen(t.good)}</b>/月</span></div>
    <p class="ts">${esc(t.ref)}</p><details class="tipd"><summary>見直しのポイント</summary><p>${esc(t.tip)}</p></details>
    <div class="acts"><button class="btn sm pri" data-ty="${esc(t.id)}">取り組む</button><button class="btn sm" data-tn="${esc(t.id)}">提案しない</button></div></div>`).join('');
  if (!list.length) h += '<p class="empty">今のところ提案はありません</p>';
  if (act.length) h += '<h2 style="margin-top:14px">取り組み中</h2>' + act.map(([id, s]) => `<div class="tip"><div class="th"><b>${esc(s.title)}</b><small class="lab">${md(s.at)}から</small></div>
    <div class="acts"><input class="inp r num" inputmode="numeric" data-tv="${esc(id)}" placeholder="見直し後の月額（任意）" aria-label="見直し後の月額" style="flex:1;min-width:0;height:34px"><button class="btn sm pri" data-td="${esc(id)}">見直した</button><button class="btn sm" data-tc="${esc(id)}">やめる</button></div></div>`).join('');
  h += `<p class="ts" style="margin-top:12px">「提案しない」を選ぶと、その提案は1年間表示しません。相場は${MKT_ASOF}時点の目安です。${D.set.hh ? '' : '<br><button class="lnk" id="goHh">世帯人数を設定すると、光熱費・保険も相場と比べます ›</button>'}</p>`;
  $('#tips').innerHTML = h;
  $('#tips').dataset.json = JSON.stringify(all);
  return list;
}

function renderWish() {
  const now = Date.now(), H = 72 * 3.6e6;
  $('#saved').textContent = yen(D.wish.filter(w => w.st === 'skip').reduce((s, w) => s + w.amt, 0));
  const wait = D.wish.filter(w => w.st === 'wait').sort((a, b) => a.at - b.at), done = D.wish.filter(w => w.st !== 'wait').sort((a, b) => (b.dec || 0) - (a.dec || 0)).slice(0, 30);
  $('#wList').innerHTML = (wait.length ? '<h2>考え中</h2>' : '') + wait.map(w => { const left = H - (now - w.at), ready = left <= 0;
    return `<div class="wish"><span><b>${esc(w.name)}</b><small>${ready ? 'まだ欲しいですか？' : 'あと ' + Math.ceil(left / 3.6e6) + ' 時間'}</small></span><span class="num">${yen(w.amt)}</span>
      <div class="clock"><i style="width:${Math.min(100, (now - w.at) / H * 100)}%"></i></div>
      <div class="acts"><button class="btn sm" data-ws="${esc(w.id)}">見送る</button><button class="btn sm ${ready ? 'pri' : ''}" data-wb="${esc(w.id)}">${ready ? '買う' : '待たずに買う'}</button><button class="x" data-wd="${esc(w.id)}" aria-label="削除" style="margin-left:auto">×</button></div></div>`; }).join('')
    + (done.length ? '<h2>決めたもの</h2>' + done.map(w => `<div class="wish"><span><b>${esc(w.name)}</b><small>${w.st === 'skip' ? '見送り' : '購入'}${w.dec ? ' · ' + md(dateOf(w.dec)) : ''}</small></span><span class="num ${w.st === 'skip' ? 'inc' : ''}">${yen(w.amt)}</span></div>`).join('') : '')
    || '<p class="empty">買う前に、まずここへ</p>';
}
const dateOf = ts => { const d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };

function catOpts(t, sel) { return (t === 'i' ? D.set.inc : D.set.exp.map(c => c.n)).map(n => `<option${n === sel ? ' selected' : ''}>${esc(n)}</option>`).join(''); }
function renderSet() {
  freeSet(); renderSync();
  $('#sd').value = String(sd()); $('#carry').checked = !!D.set.carry; $('#lMin').value = String(D.set.lockMin ?? 1);
  $('#bsum').textContent = '合計 ' + yen(budget());
  $('#ecats').innerHTML = D.set.exp.map((c, i) => `<div class="srow"><span>${esc(c.n)}</span><input class="inp r num" inputmode="numeric" data-b="${i}" value="${c.b || ''}" aria-label="${esc(c.n)}の予算"><button class="x" data-dc="${i}" aria-label="${esc(c.n)}を削除">×</button></div>`).join('');
  $('#icats').innerHTML = D.set.inc.map((c, i) => `<button data-di="${i}" aria-label="${esc(c)}を削除">${esc(c)} ×</button>`).join('');
  $('#fsum').textContent = D.fixed.length ? D.fixed.length + '件' : '';
  $('#flist').innerHTML = D.fixed.map(f => `<div class="fr"><span>${esc(f.memo || f.cat)}<small>毎月${f.day >= 31 ? '末日' : f.day + '日'} · ${esc(f.cat)}${f.t === 'e' && f.pay ? ' · ' + esc(f.pay === 'カード' && cardOf({ pay: 'カード', card: f.card }) ? cardName(cardOf({ pay: 'カード', card: f.card })) : f.pay) : ''}${f.off ? ' · 停止中' : ''}</small></span><span class="num ${f.t === 'i' ? 'inc' : ''}">${yen(f.amt)}</span><span><button class="btn sm" data-fo="${esc(f.id)}">${f.off ? '再開' : '停止'}</button><button class="x" data-fd="${esc(f.id)}" aria-label="削除">×</button></span></div>`).join('') || '<p class="p">まだありません</p>';
  const fc = $('#fT').value === 'e' && $('#fPay').value === 'カード' && D.cards.length > 1; $('#fCard').hidden = !fc;
  if (fc) { const v = $('#fCard').value; $('#fCard').innerHTML = D.cards.map(c => `<option value="${esc(c.id)}">${esc(cardName(c))}</option>`).join(''); $('#fCard').value = D.cards.some(c => c.id === v) ? v : (D.set.mainCard || D.cards[0].id); }
  renderCards();
  if (!$('#fCat').options.length || $('#fCat').dataset.t !== $('#fT').value) { $('#fCat').innerHTML = catOpts($('#fT').value); $('#fCat').dataset.t = $('#fT').value; }
  $('#psum').textContent = D.presets.length ? D.presets.length + '件' : '';
  $('#plist').innerHTML = D.presets.map(p => `<div class="fr"><span>${esc(p.memo || p.cat)}<small>${esc(p.cat)}${p.pay ? '・' + esc(p.pay) : ''}</small></span><span class="num">${p.amt ? yen(p.amt) : '金額入力'}</span><button class="x" data-pd="${esc(p.id)}" aria-label="削除">×</button></div>`).join('') || '<p class="p">まだありません</p>';
  $('#rlist').innerHTML = D.rules.map((r, i) => `<div class="fr"><span>「${esc(r.k)}」を含む</span><span>→ ${esc(r.cat)}</span><button class="x" data-rd="${i}" aria-label="削除">×</button></div>`).join('');
  $('#rC').innerHTML = catOpts('e'); $('#learnN').textContent = '店 ' + Object.keys(D.memo).length + '件・品目 ' + Object.keys(D.pcat).length;
  $('#lsum').textContent = KEY ? 'オン' : 'オフ'; $('#lSet').hidden = !!KEY; $('#lChg').hidden = $('#lDel').hidden = !KEY;
  $('#lastbk').textContent = D.lastbk ? md(D.lastbk) : '未保存';
  $('#bkEncNote').textContent = KEY ? 'バックアップは同じパスコードで暗号化されます' : '「ファイル」の「このiPhone内」への保存がおすすめです';
  $('#where').textContent = '記録はこの端末内に保存されます（「家族・端末で共有」中は暗号化して共有サーバー経由で同期）。' + (PERSIST ? '' : 'ホーム画面に追加して使ってください。');
  $('#sHh').value = String(D.set.hh || 0); $('#sLines').value = String(D.set.lines || 1);
  const no = Object.entries(D.tips).filter(([, s]) => s.st === 'no' && dnum(today()) - dnum(s.at) < 365);
  $('#tsum').textContent = no.length ? '非表示 ' + no.length + '件' : '';
  $('#tipsOff').innerHTML = no.map(([id, s]) => `<div class="fr"><span>${esc(s.title)}<small>${(d => d.slice(0, 4) + "/" + md(d))(dstr(dnum(s.at) + 365))}まで非表示</small></span><span></span><button class="btn sm" data-tr="${esc(id)}">戻す</button></div>`).join('') || '<p class="p">非表示にした提案はありません</p>';
  $('#mktAuto').checked = mktOn(); const ma = LS.get('ms:mktAt');
  $('#mktInfo').textContent = '相場データ：' + MKT_ASOF + '時点' + (ma ? '（最終確認 ' + md(ma) + '）' : '（アプリ内蔵）');
  $('#ver').textContent = VER;
}

function render() {
  if (!D) return;
  for (const v of ['home', 'cal', 'rep', 'wish', 'kid', 'set']) $('#v-' + v).hidden = S.view !== v;
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.v === S.view ? 'page' : 'false'));
  $('#fab').hidden = S.view === 'set' || S.view === 'wish' || S.view === 'kid';
  renderHeader();
  ({ home: renderHome, cal: renderCal, rep: renderRep, wish: renderWish, kid: renderKid, set: renderSet })[S.view]();
}

// ---------- トースト ----------
let tt, undoFn = null;
function toast(msg, undo, label) {
  $('#tmsg').textContent = msg; undoFn = undo || null; $('#tact').hidden = !undo; $('#tact').textContent = label || '元に戻す';
  $('#toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => { $('#toast').hidden = true; undoFn = null; }, 5000);
}
$('#tact').addEventListener('click', () => { const f = undoFn; $('#toast').hidden = true; undoFn = null; if (f) f(); });

// ---------- 記録の追加・編集 ----------
function startReal() { S.sample = false; if (!D.started) D.started = today(); }
function upsert(x) { const i = D.items.findIndex(y => y.id === x.id); if (i >= 0) D.items[i] = x; else D.items.push(x); }
function removeIds(ids) { const s = new Set(ids); D.items = D.items.filter(y => !s.has(y.id)); }
function quickAdd(p) {
  startReal();
  const x = { id: newId(), t: p.t, amt: p.amt, cat: p.cat, date: today(), pay: p.t === 'e' ? p.pay || '' : '', memo: p.memo || '', ts: Date.now() };
  D.items.push(x); save(); S.cur = periodOf(x.date); render();
  toast('記録しました：' + (x.memo || x.cat) + ' ' + yen(x.amt), () => { removeIds([x.id]); save(); render(); });
}

const F = { t: 'e', cat: null, edit: null, touched: false, after: null, splits: [], who: '', card: '' };
function renderFCard() {
  const on = F.t === 'e' && $('#fpay').value === 'カード' && D.cards.length > 1;
  $('#cardw').hidden = !on; if (!on) return;
  if (!D.cards.some(c => c.id === F.card)) F.card = (D.cards.find(c => c.id === D.set.mainCard) || D.cards[0]).id;
  $('#fcard').innerHTML = D.cards.map(c => `<button type="button" data-cd="${esc(c.id)}" aria-pressed="${c.id === F.card}">${brandTag(c)}${esc(cardName(c))}</button>`).join('');
}
function renderWho() {
  const on = multi(); $('#whoW').hidden = !on; if (!on) return;
  if (F.who && !incs().some(x => x.id === F.who)) F.who = '';
  $('#fwho').innerHTML = [{ id: '', n: '共通' }, ...incOn().map(x => ({ id: x.id, n: incName(x) }))].map(o => `<button type="button" data-w="${esc(o.id)}" aria-pressed="${o.id === F.who}">${esc(o.n)}</button>`).join('');
}
function fRest() { return digits($('#famt').value) - F.splits.reduce((s, x) => s + (x.amt || 0), 0); }
function fRestText() { const p = $('#fSRest'); if (!p) return; const r = fRest(); p.hidden = !F.splits.length; p.className = 'rsum' + (r < 0 ? ' exp' : ''); p.textContent = r < 0 ? '分けた金額が合計を ' + yen(-r) + ' 超えています' : '残り ' + yen(r) + ' は「' + F.cat + '」'; }
function renderFSplit() {
  $('#fSplitW').hidden = F.t !== 'e';
  $('#fSplit').innerHTML = F.splits.map((s, j) => `<div class="rsr"><select class="inp" data-fsc="${j}" aria-label="分けるカテゴリ">${catOpts('e', s.cat)}</select><input class="inp r num" data-fsa="${j}" value="${s.amt ? s.amt.toLocaleString('ja-JP') : ''}" placeholder="金額" inputmode="numeric" aria-label="金額"><button type="button" class="x" data-fsx="${j}" aria-label="削除">×</button></div>`).join('');
  fRestText();
}
function fillCats() {
  const list = F.t === 'e' ? D.set.exp.map(c => c.n) : D.set.inc;
  if (!list.includes(F.cat)) F.cat = list[0];
  $('#fcat').className = 'chips ' + F.t;
  $('#fcat').innerHTML = list.map(n => `<button type="button" data-c="${esc(n)}" aria-pressed="${n === F.cat}">${icon(n, F.t, 16)}${esc(n)}</button>`).join('');
  $('#tE').setAttribute('aria-pressed', F.t === 'e'); $('#tI').setAttribute('aria-pressed', F.t === 'i');
  $('#payw').style.visibility = F.t === 'e' ? 'visible' : 'hidden';
  renderFSplit(); if (typeof renderFCard === 'function' && $('#fcard')) renderFCard();
}
$('#fpay').innerHTML = PAY.map(p => `<option>${p}</option>`).join('');
function openForm(x, opts = {}) {
  const real = x && x.id && !String(x.id).startsWith('s') && D.items.some(y => y.id === x.id) ? x : null;
  F.edit = real; F.splits = []; F.t = x ? x.t || 'e' : 'e'; F.cat = x ? x.cat : null; F.touched = !!(x && x.cat); F.after = opts.after || null;
  $('#fh').textContent = real ? '記録を編集' : '記録する';
  const T = today(), p = per(S.cur);
  $('#famt').value = x && x.amt ? Number(x.amt).toLocaleString('ja-JP') : ''; $('#fmemo').value = x ? x.memo || '' : '';
  $('#fpay').value = x && x.pay && PAY.includes(x.pay) ? x.pay : (LS.get('ms:pay') || '電子マネー');
  $('#fdate').value = x && x.date ? x.date : (T >= p.from && T <= p.to ? T : (T > p.to ? p.to : p.from));
  $('#fdel').hidden = !real; $('#fOpts').hidden = !!real; $('#fPre').checked = false; $('#fFix').checked = false;
  F.who = x && x.id ? x.who || '' : x && x.who != null ? x.who : (LS.get('ms:who') || ''); renderWho();
  F.card = x && x.card ? x.card : (LS.get('ms:card') || ''); renderFCard();
  $('#ferr').textContent = ''; $('#toast').hidden = true; fillCats(); $('#scrim').hidden = false;
  if (!x || !x.amt) setTimeout(() => $('#famt').focus(), 60);
}
const closeForm = () => { $('#scrim').hidden = true; };
$('#tE').addEventListener('click', () => { F.t = 'e'; fillCats(); });
$('#tI').addEventListener('click', () => { F.t = 'i'; fillCats(); });
$('#fcat').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) { F.cat = b.dataset.c; F.touched = true; fillCats(); } });
$('#fmemo').addEventListener('change', () => { if (!F.touched && !F.edit) { F.cat = catOf($('#fmemo').value, F.t); fillCats(); } });
$('#fcancel').addEventListener('click', closeForm);
$('#fpay').addEventListener('change', renderFCard);
$('#fcard').addEventListener('click', e => { const b = e.target.closest('[data-cd]'); if (b) { F.card = b.dataset.cd; renderFCard(); } });
$('#fwho').addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (b) { F.who = b.dataset.w; renderWho(); } });
$('#scrim').addEventListener('click', e => { if (e.target.id === 'scrim') closeForm(); });
$('#famt').addEventListener('input', e => { const v = toHalf(e.target.value).replace(/[^\d]/g, ''); e.target.value = v ? Number(v).toLocaleString('ja-JP') : ''; fRestText(); });
$('#fSAdd').addEventListener('click', () => { const used = new Set([F.cat, ...F.splits.map(s => s.cat)]); F.splits.push({ cat: D.set.exp.map(x => x.n).find(n => !used.has(n)) || F.cat, amt: 0 }); renderFSplit(); const a = document.querySelectorAll('[data-fsa]'); a[a.length - 1]?.focus(); });
$('#fSplit').addEventListener('click', e => { const b = e.target.closest('[data-fsx]'); if (b) { F.splits.splice(+b.dataset.fsx, 1); renderFSplit(); } });
$('#fSplit').addEventListener('change', e => { if (e.target.dataset.fsc != null) F.splits[+e.target.dataset.fsc].cat = e.target.value; });
$('#fSplit').addEventListener('input', e => { if (e.target.dataset.fsa == null) return; const v = digits(e.target.value); e.target.value = v ? v.toLocaleString('ja-JP') : ''; F.splits[+e.target.dataset.fsa].amt = v; fRestText(); });
$('#fPaste').addEventListener('click', () => { closeForm(); openImport('paste', true); });
$('#form').addEventListener('submit', e => {
  e.preventDefault();
  const amt = digits($('#famt').value), date = $('#fdate').value;
  if (!amt) { $('#ferr').textContent = '金額を入れてください'; return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { $('#ferr').textContent = '日付を選んでください'; return; }
  const sp = F.t === 'e' ? F.splits.filter(s => s.amt > 0) : [], rest = amt - sp.reduce((s, x) => s + x.amt, 0);
  if (rest < 0) { $('#ferr').textContent = '分けた金額が合計を超えています'; return; }
  if (sp.length && !F.edit && $('#fFix').checked) { $('#ferr').textContent = '固定費にする記録は分けられません'; return; }
  startReal();
  const old = F.edit, memo = $('#fmemo').value.trim().slice(0, 60);
  const main = rest > 0 ? { cat: F.cat, amt: rest } : sp.shift() || { cat: F.cat, amt };
  const grp = sp.length ? (old && old.grp) || newId() : old && old.grp;
  const x = { id: old ? old.id : newId(), t: F.t, cat: main.cat, amt: main.amt, date, pay: F.t === 'e' ? $('#fpay').value : '', memo, ts: old ? old.ts || Date.now() : Date.now() };
  if (old && old.src) x.src = old.src; if (old && old.fid) x.fid = old.fid; if (grp) x.grp = grp;
  if (multi() && F.who) x.who = F.who; else if (!multi() && old && old.who) x.who = old.who;
  if (x.pay === 'カード' && D.cards.length) { x.card = D.cards.length > 1 ? F.card : D.cards[0].id; LS.set('ms:card', x.card); }
  if (multi()) LS.set('ms:who', F.who);
  const extra = sp.map(s => ({ id: newId(), t: 'e', cat: s.cat, amt: s.amt, date, pay: x.pay, memo, ts: Date.now() + 1, ...(old && old.src ? { src: old.src } : {}), ...(x.who ? { who: x.who } : {}), ...(x.card ? { card: x.card } : {}), grp }));
  if (memo) learn(memo, F.cat);
  if (!old && $('#fPre').checked) { D.presets.push({ id: newId(), t: F.t, amt, cat: F.cat, pay: x.pay, memo }); if (D.presets.length > 16) D.presets.shift(); }
  if (!old && $('#fFix').checked) {
    const f = { id: newId(), t: F.t, amt, cat: F.cat, pay: x.pay, memo: memo || F.cat, day: Number(date.slice(8)), from: mk(date) };
    D.fixed.push(f); D.fixedDone[f.id + '|' + mk(date)] = 1; x.src = 'fixed'; x.fid = f.id;
  }
  upsert(x); for (const y of extra) D.items.push(y); LS.set('ms:pay', x.pay || PAY[0]); save();
  closeForm(); S.cur = periodOf(date); if (S.view === 'wish' || S.view === 'set') S.view = 'home'; render();
  if (F.after) F.after(x);
  const eids = extra.map(y => y.id);
  toast((old ? '更新しました：' : '記録しました：') + (extra.length ? (extra.length + 1) + 'カテゴリに分けて ' : x.cat + ' ') + yen(amt), old ? () => { removeIds(eids); upsert(old); save(); render(); } : () => { removeIds([x.id, ...eids]); save(); render(); });
});
$('#fdel').addEventListener('click', () => {
  const x = F.edit; closeForm(); if (!x) return;
  removeIds([x.id]); save(); render(); toast('削除しました', () => { upsert(x); save(); render(); });
});
function openItem(id) { const x = allItems().find(y => y.id === id); if (x) openForm(S.sample ? { ...x, id: null } : x); }
$('#list').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) openItem(b.dataset.id); });
$('#calList').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) openItem(b.dataset.id); });
$('#presets').addEventListener('click', e => { const b = e.target.closest('[data-pre]'); if (!b) return; const p = D.presets.find(x => x.id === b.dataset.pre); if (!p) return; if (p.amt) quickAdd(p); else openForm({ ...p, id: null, amt: 0, date: today() }); });
$('#fab').addEventListener('click', () => openForm());

// ---------- 画面切り替え ----------
$('#prev').addEventListener('click', () => { if (S.view === 'kid') { S.km = shiftM(S.km, -1); return render(); } S.cur = shiftM(S.cur, S.view === 'rep' && S.rmode === 'year' ? -12 : -1); render(); });
$('#next').addEventListener('click', () => { if (S.view === 'kid') { S.km = shiftM(S.km, 1); return render(); } S.cur = shiftM(S.cur, S.view === 'rep' && S.rmode === 'year' ? 12 : 1); render(); });
document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { S.view = b.dataset.v; render(); scrollTo(0, 0); } });
$('#q').addEventListener('input', e => { S.q = e.target.value; renderHome(); });
$('#homeNote').addEventListener('click', e => { if (e.target.id === 'gobk') { S.view = 'set'; render(); const d = $('#dljson').closest('details'); d.open = true; d.scrollIntoView(); } });
$('#catMore').addEventListener('click', () => { S.catAll = !S.catAll; renderHome(); });
$('#payCard').addEventListener('click', e => { if (e.target.id === 'goSd') { S.view = 'set'; render(); const d = $('#grpFree'); d.open = true; d.scrollIntoView(); } });
$('#eqWrap').addEventListener('click', e => { if (e.target.closest('#goFree')) { S.view = 'set'; render(); const d = $('#grpFree'); d.open = true; d.scrollIntoView(); setTimeout(() => document.querySelector('[data-ia]')?.focus(), 100); } });
$('#cal').addEventListener('click', e => { const b = e.target.closest('[data-d]'); if (b) { S.calSel = b.dataset.d; renderCal(); } });
$('#calAdd').addEventListener('click', () => openForm({ t: 'e', date: S.calSel }));
$('#rm6').addEventListener('click', () => { S.rmode = '6m'; render(); });
$('#rmY').addEventListener('click', () => { S.rmode = 'year'; render(); });
$('#subs').addEventListener('click', e => {
  const b = e.target.closest('[data-sub]'); if (!b || S.sample) return;
  const s = JSON.parse($('#subs').dataset.json || '[]')[+b.dataset.sub]; if (!s) return;
  const T = today(), day = s.last ? Number(s.last.slice(8)) : Number(T.slice(8));
  D.fixed.push({ id: newId(), t: 'e', amt: Math.round(s.amt), cat: s.cat, pay: s.pay || 'カード', memo: s.name, day, from: day <= Number(T.slice(8)) ? shiftM(mk(T), 1) : mk(T) });
  save(); render(); toast(s.name + ' を固定費に登録しました');
});

// ---------- 初回ガイド ----------
const G = { step: 0, inc: 0, save: 0, sd: 1, hh: 0, lines: 1, fixed: [], two: false, inc2: 0, d2: 10, n1: '', n2: '' };
const G_FIXED = () => [['家賃', '住居', '口座引落'], ['スマホ', '通信', 'カード'], ['ネット回線', '通信', 'カード'], ['保険', '保険', '口座引落'], ['サブスク', '娯楽', 'カード']]
  .map(([memo, cat, pay]) => ({ memo, cat: D.set.exp.some(c => c.n === cat) ? cat : (D.set.exp[0] || {}).n || 'その他', pay, amt: 0, day: 27 }));
const G_STEPS = 5;
function openGuide() {
  const L = incOn();
  Object.assign(G, { step: 0, inc: L.length ? L[0].amt : D.set.income || 0, save: D.set.save || 0, sd: sd(), hh: D.set.hh || 0, lines: D.set.lines || 1, fixed: G_FIXED(),
    two: L.length > 1, inc2: L[1] ? L[1].amt : 0, d2: L[1] ? L[1].day : 10, n1: L[0] ? L[0].n : '', n2: L[1] ? L[1].n : '' });
  $('#guide').hidden = false; renderGuide();
}
const gNum = (id, v, ph) => `<input class="inp r num" id="${id}" inputmode="numeric" value="${v ? Number(v).toLocaleString('ja-JP') : ''}" placeholder="${ph}">`;
const gInc = () => G.inc + (G.two ? G.inc2 : 0);
const gFree = () => gInc() - G.fixed.reduce((s, f) => s + (f.amt || 0), 0) - G.save;
function renderGuide() {
  const s = G.step, dots = `<div class="gdots">${[...Array(G_STEPS)].map((_, i) => `<i class="${i === s ? 'on' : i < s ? 'done' : ''}"></i>`).join('')}</div>`;
  let h = '';
  if (s === 0) h = `<div class="ghero"><img src="icon-192.png" alt="" width="84" height="84"><h2>Money Scope へようこそ</h2><p>今月あといくら自由に使えるかを、ひと目でわかるようにする家計簿です。</p></div>
    <ul class="gpts"><li>${icon('収入', 'i', 22)}<span><b>自由に使えるお金がすぐわかる</b>手取りから固定費と貯金を引いた残りを表示します</span></li>
    <li>${icon('保険', 'e', 22)}<span><b>記録はこのiPhoneの中だけ</b>外部に送ったり、誰かが見たりすることはありません</span></li>
    <li>${icon('その他', 'e', 22)}<span><b>設定は1分</b>あとからいつでも変えられます</span></li></ul>
    ${SYNC_ON ? '<button type="button" class="lnk gjoin" id="gJoin">家族から招待コードをもらった方はこちら</button>' : ''}`;
  if (s === 1) h = `<h2>毎月の手取りは？</h2><p class="p">給与明細の「差引支給額」（振り込まれる金額）です。家計全体で管理する場合は、世帯の合計を入れてください。</p>
    ${G.two ? `<div class="gtwo"><label class="flab" for="gN1">1人目</label><input class="inp" id="gN1" value="${esc(G.n1)}" maxlength="10" placeholder="名前（例：夫）"></div>` : ''}
    <div class="grid2"><div><label class="flab" for="gInc">月の手取り</label>${gNum('gInc', G.inc, '280,000')}</div>
    <div><label class="flab" for="gSd">給料日</label><select class="inp" id="gSd">${[...Array(28)].map((_, i) => `<option value="${i + 1}"${i + 1 === G.sd ? ' selected' : ''}>${i + 1}日${i === 0 ? '（月初め）' : ''}</option>`).join('')}</select></div></div>
    ${G.two ? `<div class="gtwo"><label class="flab" for="gN2">2人目</label><input class="inp" id="gN2" value="${esc(G.n2)}" maxlength="10" placeholder="名前（例：妻）"></div>
    <div class="grid2"><div><label class="flab" for="gInc2">月の手取り</label>${gNum('gInc2', G.inc2, '200,000')}</div>
    <div><label class="flab" for="gD2">給料日</label><select class="inp" id="gD2">${dayOpts(G.d2)}</select></div></div>
    <p class="p">1人目の給料日から1か月で集計します。ホームに「次の給料日まで使えるお金」が出ます。</p>
    <button type="button" class="lnk" id="gTwo">2人目を削除</button>`
    : `<p class="p">この日から1か月で集計します。</p><button type="button" class="lnk" id="gTwo">＋ 共働きの場合：2人目の給料を追加</button>`}
    <label class="flab" for="gSave">先取り貯金（毎月残したい金額）</label>${gNum('gSave', G.save, '30,000')}`;
  if (s === 2) h = `<h2>毎月の固定費は？</h2><p class="p">金額を入れたものだけ登録され、毎月その日に自動で記録されます。わからないものは空欄のままで大丈夫です。</p>
    <div class="gfx">${G.fixed.map((f, i) => `<div class="gfr"><span class="ci" style="--c:${catColor({ t: 'e', cat: f.cat })}">${icon(f.cat, 'e', 15)}</span><input class="inp" data-gm="${i}" value="${esc(f.memo)}" maxlength="30" aria-label="名前"><input class="inp r num" data-ga="${i}" inputmode="numeric" value="${f.amt ? f.amt.toLocaleString('ja-JP') : ''}" placeholder="金額" aria-label="金額"><select class="inp" data-gd="${i}" aria-label="引き落とし日">${[...Array(31)].map((_, d) => `<option value="${d + 1}"${d + 1 === f.day ? ' selected' : ''}>${d === 30 ? '末日' : d + 1 + '日'}</option>`).join('')}</select></div>`).join('')}</div>
    <button type="button" class="lnk" id="gAddF">＋ 固定費を追加</button>`;
  if (s === 3) h = `<h2>あなたについて</h2><p class="p">「見直し提案」で、光熱費やスマホ代を相場と比べるときに使います。</p>
    <div class="grid2"><div><label class="flab" for="gHh">世帯人数</label><select class="inp" id="gHh"><option value="0">答えない</option>${[1, 2, 3, 4].map(n => `<option value="${n}"${n === G.hh ? ' selected' : ''}>${n === 4 ? '4人以上' : n + '人'}</option>`).join('')}</select></div>
    <div><label class="flab" for="gLines">スマホの回線数</label><select class="inp" id="gLines">${[1, 2, 3, 4, 5, 6].map(n => `<option${n === G.lines ? ' selected' : ''}>${n}</option>`).join('')}</select></div></div>`;
  if (s === 4) { const fx = G.fixed.reduce((t, f) => t + (f.amt || 0), 0), fr = gFree();
    const two = G.two && G.inc2 ? `<span class="eqs">　${esc(G.n1 || '1人目')}</span><span class="num eqs">${yen(G.inc)}</span><span class="eqs">　${esc(G.n2 || '2人目')}</span><span class="num eqs">${yen(G.inc2)}</span>` : '';
    h = `<h2>準備ができました</h2>` + (gInc() ? `<div class="eq gsum"><span>手取り</span><span class="num">${yen(gInc())}</span>${two}<span>固定費</span><span class="num">−${yen(fx)}</span><span>先取り貯金</span><span class="num">−${yen(G.save)}</span><span class="tot">自由に使えるお金</span><span class="num tot">${yen(fr)}</span></div>
      <p class="p">1か月で自由に使えるのは <b class="num">${yen(fr)}</b>、1日あたり約 <b class="num">${yen(fr / 30)}</b> です。使った分はホームの「＋」から記録しましょう。</p>`
      : '<p class="p">手取りはあとから「設定 → 自由に使えるお金」で入れられます。</p>')
      + `<div class="gpass">${icon('保険', 'e', 22)}<span><b>パスコードロック（おすすめ）</b>6桁のパスコードで記録を暗号化し、アプリを離れると自動でロックします。</span></div>`; }
  $('#gBody').innerHTML = dots + `<div class="gin">${h}</div>`;
  $('#gBack').hidden = s === 0;
  $('#gSkip').hidden = s === G_STEPS - 1;
  $('#gNext').textContent = s === 0 ? 'はじめる' : s === G_STEPS - 1 ? '使いはじめる' : '次へ';
  $('#gLock').hidden = s !== G_STEPS - 1 || !!KEY;
  $('#gBody').scrollTop = 0;
}
function gCollect() {
  const v = id => $('#' + id) ? digits($('#' + id).value) : null;
  if (G.step === 1) { G.inc = v('gInc'); G.save = v('gSave'); G.sd = Number($('#gSd').value) || 1;
    if (G.two) { G.inc2 = v('gInc2'); G.d2 = Number($('#gD2').value) || 10; G.n1 = $('#gN1').value.trim().slice(0, 10); G.n2 = $('#gN2').value.trim().slice(0, 10); } }
  if (G.step === 3) { G.hh = Number($('#gHh').value) || 0; G.lines = Number($('#gLines').value) || 1; }
}
function finishGuide(lock) {
  gCollect();
  const T = today(), cm = mk(T);
  const L = []; if (G.inc) L.push({ id: newId(), n: G.two ? G.n1 : '', amt: G.inc, day: G.sd }); if (G.two && G.inc2) L.push({ id: newId(), n: G.n2, amt: G.inc2, day: G.d2 });
  D.set.incomes = L; D.set.income = gInc() || 0; D.set.save = G.save || 0; D.set.sd = G.sd; D.set.hh = G.hh; D.set.lines = G.lines;
  for (const f of G.fixed) if (f.amt > 0) D.fixed.push({ id: newId(), t: 'e', amt: f.amt, cat: f.custom ? catOf(f.memo, 'e') : f.cat, pay: f.pay, memo: (f.memo || f.cat).slice(0, 30), day: f.day, from: cm });
  D.onboarded = T; S.cur = periodOf(T);
  const n = applyFixed(); save();
  $('#guide').hidden = true; S.view = 'home'; render(); scrollTo(0, 0);
  if (lock && crypto.subtle) showLock('set1');
  else toast(n ? '設定しました。固定費を' + n + '件記録しました' : '設定しました');
}
$('#gNext').addEventListener('click', () => { gCollect(); if (G.step >= G_STEPS - 1) return finishGuide(false); G.step++; renderGuide(); });
$('#gBack').addEventListener('click', () => { gCollect(); G.step = Math.max(0, G.step - 1); renderGuide(); });
$('#gSkip').addEventListener('click', () => { if (G.step === 0) { D.onboarded = today(); save(); $('#guide').hidden = true; toast('設定はあとから「設定」タブでできます'); return; } gCollect(); G.step++; renderGuide(); });
$('#gLock').addEventListener('click', () => finishGuide(true));
$('#gBody').addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'gInc' || t.id === 'gSave' || t.dataset.ga != null) { const n = digits(t.value); t.value = n ? n.toLocaleString('ja-JP') : ''; if (t.dataset.ga != null) G.fixed[+t.dataset.ga].amt = n; }
  if (t.dataset.gm != null) { const f = G.fixed[+t.dataset.gm]; f.memo = t.value; }
});
$('#gBody').addEventListener('change', e => { const t = e.target; if (t.dataset.gd != null) G.fixed[+t.dataset.gd].day = Number(t.value); });
$('#gBody').addEventListener('click', e => { if (e.target.id === 'gJoin') { $('#guide').hidden = true; openSyncSet(true); setTimeout(() => $('#yName')?.focus(), 150); return; } if (e.target.id === 'gTwo') { gCollect(); G.two = !G.two; renderGuide(); if (G.two) $('#gN1')?.focus(); return; } if (e.target.id === 'gAddF') { gCollect(); G.fixed.push({ memo: '', cat: catOf('', 'e'), pay: 'カード', amt: 0, day: 27, custom: true }); renderGuide(); const a = document.querySelectorAll('[data-gm]'); a[a.length - 1]?.focus(); } });
$('#gAgain').addEventListener('click', openGuide);

// ---------- 見直し提案の操作 ----------
const tipSave = () => { if (!S.sample) save(); render(); };
function goTips() { S.view = 'rep'; render(); setTimeout(() => $('#tipsCard').scrollIntoView({ block: 'start' }), 30); }
$('#homeTip').addEventListener('click', goTips);
$('#tips').addEventListener('click', e => {
  const st = tipState(), all = JSON.parse($('#tips').dataset.json || '[]'), b = e.target.closest('button'); if (!b) return;
  const find = id => all.find(t => t.id === id);
  if (b.id === 'goHh') { S.view = 'set'; render(); const d = $('#sHh').closest('details'); d.open = true; d.scrollIntoView(); return; }
  if (b.dataset.ty) { const t = find(b.dataset.ty); if (!t) return;
    st[t.id] = { st: 'yes', at: today(), title: t.title, base: Math.round(t.now), fids: t.fids }; tipSave(); toast('「' + t.title + '」に取り組みます'); }
  if (b.dataset.tn) { const t = find(b.dataset.tn); if (!t) return; const prev = st[t.id];
    st[t.id] = { st: 'no', at: today(), title: t.title }; tipSave();
    toast('1年間この提案を表示しません', () => { if (prev) st[t.id] = prev; else delete st[t.id]; tipSave(); }); }
  if (b.dataset.tc) { delete st[b.dataset.tc]; tipSave(); }
  if (b.dataset.td) { const id = b.dataset.td, s = st[id]; if (!s) return;
    const inp = [...document.querySelectorAll('[data-tv]')].find(x => x.dataset.tv === id), v = digits(inp ? inp.value : '');
    let msg = 'お疲れさまでした';
    if (v) {
      s.got = Math.max(0, (s.base || 0) - v);
      const fx = S.sample ? [] : D.fixed.filter(f => (s.fids || []).includes(f.id));
      if (fx.length === 1) { fx[0].amt = v; msg = '固定費「' + (fx[0].memo || fx[0].cat) + '」を ' + yen(v) + ' に更新しました'; }
      else if (s.got) msg = '年 ' + yen(s.got * 12) + ' の節約です';
    }
    s.st = 'done'; s.at = today(); tipSave(); toast(msg); }
});
$('#tips').addEventListener('input', e => { if (e.target.dataset.tv != null) { const v = digits(e.target.value); e.target.value = v ? v.toLocaleString('ja-JP') : ''; } });
$('#sHh').addEventListener('change', e => { D.set.hh = Number(e.target.value); save(); });
$('#sLines').addEventListener('change', e => { D.set.lines = Number(e.target.value); save(); });
$('#mktAuto').addEventListener('change', e => { LS.set('ms:mktOff', e.target.checked ? '0' : '1'); if (e.target.checked) updateMarket().then(renderSet); });
$('#mktNow').addEventListener('click', async () => {
  const r = await updateMarket(true);
  toast({ ok: '相場データを更新しました（' + MKT_ASOF + '時点）', same: '相場データは最新です（' + MKT_ASOF + '時点）', offline: 'オフラインのため確認できません', local: 'ホーム画面のアプリから確認してください' }[r] || '確認できませんでした。次回起動時にもう一度試します');
  renderSet();
});
$('#tipsOff').addEventListener('click', e => { const b = e.target.closest('[data-tr]'); if (b) { delete D.tips[b.dataset.tr]; save(); renderSet(); toast('提案を再び表示します'); } });

// ---------- 保留リスト ----------
$('#wAmt').addEventListener('input', e => { const v = digits(e.target.value); e.target.value = v ? v.toLocaleString('ja-JP') : ''; });
$('#wForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('#wName').value.trim().slice(0, 40), amt = digits($('#wAmt').value);
  if (!name || !amt) return toast('欲しい物と金額を入れてください');
  D.wish.push({ id: newId(), name, amt, cat: $('#wCat').value, at: Date.now(), st: 'wait' });
  $('#wName').value = $('#wAmt').value = ''; save(); renderWish(); toast('72時間後にもう一度考えましょう');
});
$('#wList').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const id = b.dataset.wb || b.dataset.ws || b.dataset.wd, w = D.wish.find(x => x.id === id); if (!w) return;
  if (b.dataset.ws) { w.st = 'skip'; w.dec = Date.now(); save(); renderWish(); toast(yen(w.amt) + ' 節約できました', () => { w.st = 'wait'; delete w.dec; save(); renderWish(); }); }
  else if (b.dataset.wd) { D.wish = D.wish.filter(x => x !== w); save(); renderWish(); toast('削除しました', () => { D.wish.push(w); save(); renderWish(); }); }
  else if (b.dataset.wb) openForm({ t: 'e', amt: w.amt, cat: w.cat, memo: w.name, date: today() }, { after: () => { w.st = 'buy'; w.dec = Date.now(); save(); } });
});

// ---------- 設定 ----------
$('#sd').innerHTML = [...Array(28)].map((_, i) => `<option value="${i + 1}">毎月 ${i + 1} 日から</option>`).join('');
$('#fDay').innerHTML = [...Array(31)].map((_, i) => `<option value="${i + 1}">毎月 ${i === 30 ? '末日' : (i + 1) + ' 日'}</option>`).join('');
$('#fPay').innerHTML = PAY.map(p => `<option>${p}</option>`).join('');
function freeSet() {
  const c = calc(periodOf(today()));
  if (!$('#incList').children.length) renderIncList();
  if (document.activeElement !== $('#sSave')) $('#sSave').value = D.set.save ? D.set.save.toLocaleString('ja-JP') : '';
  const fixInc = D.fixed.filter(f => !f.off && f.t === 'i').reduce((s, f) => s + f.amt, 0);
  $('#sIncHint').textContent = !D.set.income && fixInc ? '未入力なら固定費の収入 ' + yen(fixInc) + ' を使います' : '固定費は「固定費」に登録した支出の合計です';
  const days = [...new Set(incOn().map(x => x.day))].filter(d => d <= 28 && d !== sd()).sort((a, b) => a - b);
  $('#incHint').hidden = !multi() || incOn().some(x => x.day === sd()) || !days.length;
  $('#incHint').innerHTML = `<span>月の開始日（いま${sd()}日）を給料日にそろえると、給料日ごとの残りがわかりやすくなります</span><span class="brow">${days.map(d => `<button type="button" class="btn sm" data-sdset="${d}">${d}日にする</button>`).join('')}</span>`;
  $('#incAdd').hidden = incs().length >= 4;
  $('#incAdd').textContent = incs().filter(x => x.amt > 0).length >= 1 ? '＋ もう1人の給料を追加' : '＋ 給料を追加';
  const ms = $('#incList').querySelectorAll('.incr').length; if (ms !== Math.max(1, incs().length)) renderIncList();
  const parts = multi() ? incOn().map(x => `<span class="eqs">　${esc(incName(x))}（${x.day === 31 ? '末日' : x.day + '日'}）</span><span class="num eqs">${yen(x.amt)}</span>`).join('') : '';
  $('#freeCalc').innerHTML = c.freeOn ? `<span>手取り</span><span class="num">${yen(c.income)}</span>${parts}<span>固定費</span><span class="num">−${yen(c.fixPart)}</span><span>先取り貯金</span><span class="num">−${yen(c.saving)}</span><span class="tot">自由に使えるお金</span><span class="num tot ${c.free < 0 ? 'exp' : ''}">${yen(c.free)}</span>` : '';
}
$('#sSave').addEventListener('input', e => { const v = digits(e.target.value); e.target.value = v ? v.toLocaleString('ja-JP') : ''; D.set.save = v; freeSet(); save(); });
const dayOpts = sel => [...Array(31)].map((_, d) => `<option value="${d + 1}"${d + 1 === sel ? ' selected' : ''}>${d === 30 ? '末日' : d + 1 + '日'}</option>`).join('');
function renderIncList() {
  const L = incs().length ? incs() : [{ id: '', n: '', amt: 0, day: sd() }];
  $('#incList').innerHTML = `<div class="inch"><span>名前</span><span>手取り</span><span>給料日</span><span></span></div>` + L.map((x, i) => `<div class="incr"><input class="inp" data-in="${i}" value="${esc(x.n)}" maxlength="10" placeholder="${i ? '例：妻' : '例：夫'}" aria-label="名前"><input class="inp r num" data-ia="${i}" inputmode="numeric" value="${x.amt ? x.amt.toLocaleString('ja-JP') : ''}" placeholder="280,000" aria-label="手取り"><select class="inp" data-iday="${i}" aria-label="給料日">${dayOpts(x.day)}</select><button type="button" class="x" data-ix="${i}" aria-label="削除"${L.length < 2 ? ' hidden' : ''}>×</button></div>`).join('');
}
const incAt = i => { if (!incs().length) D.set.incomes = [{ id: newId(), n: '', amt: 0, day: sd() }]; return D.set.incomes[i]; };
$('#incList').addEventListener('input', e => {
  const t = e.target, i = +(t.dataset.in ?? t.dataset.ia ?? -1); if (i < 0) return;
  const x = incAt(i);
  if (t.dataset.in != null) x.n = t.value.trim().slice(0, 10);
  else { const v = digits(t.value); t.value = v ? v.toLocaleString('ja-JP') : ''; x.amt = v; }
  syncInc(); freeSet(); save();
});
$('#incList').addEventListener('change', e => { const t = e.target; if (t.dataset.iday == null) return; incAt(+t.dataset.iday).day = Number(t.value) || 1; freeSet(); save(); });
$('#incList').addEventListener('click', e => { const b = e.target.closest('[data-ix]'); if (!b) return; D.set.incomes.splice(+b.dataset.ix, 1); syncInc(); renderIncList(); freeSet(); save(); });
$('#incAdd').addEventListener('click', () => { incAt(0); D.set.incomes.push({ id: newId(), n: '', amt: 0, day: 10 }); renderIncList(); freeSet(); save(); const a = document.querySelectorAll('[data-in]'); a[a.length - 1]?.focus(); });
$('#incHint').addEventListener('click', e => { const b = e.target.closest('[data-sdset]'); if (!b) return; D.set.sd = Number(b.dataset.sdset); $('#sd').value = String(D.set.sd); S.cur = periodOf(today()); save(); render(); toast('月の開始日を ' + D.set.sd + ' 日にしました'); });
$('#sd').addEventListener('change', e => { D.set.sd = Number(e.target.value); S.cur = periodOf(today()); save(); render(); toast('月の開始日を ' + D.set.sd + ' 日にしました'); });
$('#carry').addEventListener('change', e => { D.set.carry = e.target.checked; save(); });
$('#lMin').addEventListener('change', e => { D.set.lockMin = Number(e.target.value); save(); });
$('#ecats').addEventListener('change', e => { const i = e.target.dataset.b; if (i == null) return; D.set.exp[i].b = digits(e.target.value); save(); renderSet(); });
$('#ecats').addEventListener('click', e => { const b = e.target.closest('[data-dc]'); if (!b) return; const i = +b.dataset.dc, c = D.set.exp[i]; D.set.exp.splice(i, 1); save(); renderSet(); toast(c.n + 'を削除しました', () => { D.set.exp.splice(i, 0, c); save(); renderSet(); }); });
$('#addc').addEventListener('click', () => { const n = $('#nc').value.trim().slice(0, 12), b = digits($('#nb').value); if (!n || D.set.exp.some(c => c.n === n)) return toast(n ? '同じ名前があります' : '名前を入れてください'); D.set.exp.push({ n, b }); $('#nc').value = $('#nb').value = ''; save(); renderSet(); });
$('#icats').addEventListener('click', e => { const b = e.target.closest('[data-di]'); if (!b || D.set.inc.length < 2) return; D.set.inc.splice(+b.dataset.di, 1); save(); renderSet(); });
$('#addi').addEventListener('click', () => { const n = $('#ni').value.trim().slice(0, 12); if (!n || D.set.inc.includes(n)) return; D.set.inc.push(n); $('#ni').value = ''; save(); renderSet(); });
$('#fT').addEventListener('change', renderSet);
$('#fPay').addEventListener('change', renderSet);
$('#fAmt').addEventListener('input', e => { const v = digits(e.target.value); e.target.value = v ? v.toLocaleString('ja-JP') : ''; });
$('#fAdd').addEventListener('click', () => {
  const memo = $('#fMemo').value.trim().slice(0, 30), amt = digits($('#fAmt').value), day = Number($('#fDay').value), T = today();
  if (!memo || !amt) return toast('名前と金額を入れてください');
  const from = Math.min(day, dim(mk(T))) <= Number(T.slice(8)) ? shiftM(mk(T), 1) : mk(T);
  const pay = $('#fT').value === 'e' ? $('#fPay').value : '';
  D.fixed.push({ id: newId(), t: $('#fT').value, amt, cat: $('#fCat').value, pay, memo, day, from, ...(pay === 'カード' && D.cards.length ? { card: $('#fCard').value } : {}) });
  $('#fMemo').value = $('#fAmt').value = ''; save(); renderSet();
  toast(memo + '：' + mlabel(from) + 'から自動で記録します');
});
$('#flist').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const f = D.fixed.find(x => x.id === (b.dataset.fo || b.dataset.fd)); if (!f) return;
  if (b.dataset.fo) { f.off = !f.off; if (!f.off) { const T = today(); for (let m = f.from; m <= mk(T); m = shiftM(m, 1)) D.fixedDone[f.id + '|' + m] = 1; } save(); renderSet(); }
  else { D.fixed = D.fixed.filter(x => x !== f); save(); renderSet(); toast(f.memo + ' を削除しました（記録済みの分は残ります）', () => { D.fixed.push(f); save(); renderSet(); }); }
});
$('#plist').addEventListener('click', e => { const b = e.target.closest('[data-pd]'); if (!b) return; D.presets = D.presets.filter(p => p.id !== b.dataset.pd); save(); renderSet(); });
$('#rAdd').addEventListener('click', () => { const k = $('#rK').value.trim().slice(0, 30); if (!k) return; D.rules.push({ k, cat: $('#rC').value }); $('#rK').value = ''; save(); renderSet(); });
$('#rlist').addEventListener('click', e => { const b = e.target.closest('[data-rd]'); if (!b) return; D.rules.splice(+b.dataset.rd, 1); save(); renderSet(); });
let resetArm = false;
$('#rReset').addEventListener('click', () => { if (!resetArm) { resetArm = true; $('#rReset').textContent = 'もう一度押すとリセット'; return; } resetArm = false; $('#rReset').textContent = '覚えた分類をリセット'; D.memo = {}; D.pcat = {}; save(); renderSet(); });

// ---------- 設定：クレジットカード ----------
const CE = { edit: null };
// 主なカードの締め日・支払日（一般的な設定。カードや契約で違うことがあるため、登録後も変更できる）
const CARD_PRE = [
  ['楽天カード', 'VISA', 31, 27, 1], ['三井住友カード（15日締め）', 'VISA', 15, 10, 1], ['三井住友カード（月末締め）', 'VISA', 31, 26, 1],
  ['JCBカード', 'JCB', 15, 10, 1], ['PayPayカード', 'VISA', 31, 27, 1], ['dカード', 'VISA', 15, 10, 1], ['au PAYカード', 'VISA', 15, 10, 1],
  ['イオンカード', 'VISA', 10, 2, 1], ['セゾンカード', 'VISA', 10, 4, 1], ['エポスカード（27日払い）', 'VISA', 27, 27, 1], ['エポスカード（4日払い）', 'VISA', 4, 4, 1],
  ['アメックス（3日ごろ締め）', 'American Express', 3, 21, 0], ['アメックス（7日ごろ締め）', 'American Express', 7, 26, 0], ['アメックス（19日ごろ締め）', 'American Express', 19, 10, 1],
  ['三菱UFJカード', 'Mastercard', 15, 10, 1], ['ビューカード', 'VISA', 5, 4, 1], ['オリコカード', 'Mastercard', 31, 27, 1], ['Amazon Mastercard', 'Mastercard', 31, 26, 1]];
$('#cPre').innerHTML = '<option value="">カード会社から選ぶ</option>' + CARD_PRE.map((c, i) => `<option value="${i}">${esc(c[0])}（${dayLab(c[2], '締め')}・${PMN[c[4]]}${dayLab(c[3], '払い')}）</option>`).join('') + '<option value="x">その他（自分で入力）</option>';
$('#cPre').addEventListener('change', () => {
  const c = CARD_PRE[$('#cPre').value];
  if (c) { $('#cName').value = c[0].replace(/（.*）$/, ''); $('#cBrand').value = c[1]; $('#cClose').value = String(c[2]); $('#cPay').value = String(c[3]); $('#cPm').value = String(c[4]); }
  $('#cPre').value = ''; $('#cClose').dispatchEvent(new Event('change'));
  if (c) toast(c[1] === 'American Express' ? 'アメックスの締め日は会員ごとに少し違います。明細の締め日に合わせて変えてください' : '一般的な締め日・支払日を入れました。会員サイトや明細と違うときは変えてください');
});
$('#cBrand').innerHTML = BRANDS.map(b => `<option>${b}</option>`).join('');
$('#cClose').innerHTML = [...Array(31)].map((_, i) => `<option value="${i + 1}"${i === 30 ? ' selected' : ''}>${dayLab(i + 1, '締め')}</option>`).join('');
$('#cPay').innerHTML = [...Array(31)].map((_, i) => `<option value="${i + 1}"${i === 26 ? ' selected' : ''}>${dayLab(i + 1, '')}</option>`).join('');
function renderCards() {
  $('#csum').textContent = D.cards.length ? D.cards.length + '枚' : '';
  $('#clist').innerHTML = D.cards.map(c => `<div class="fr"><span>${brandTag(c)}${esc(cardName(c))}<small>${dayLab(c.close, '締め')} · ${PMN[c.pm]}${dayLab(c.pay, '払い')}${D.cards.length > 1 && (D.set.mainCard || D.cards[0].id) === c.id ? ' · メイン' : ''}</small></span><span></span><span>${D.cards.length > 1 && (D.set.mainCard || D.cards[0].id) !== c.id ? `<button class="btn sm" data-cm="${esc(c.id)}">メイン</button>` : ''}<button class="btn sm" data-ce="${esc(c.id)}">編集</button><button class="x" data-cx="${esc(c.id)}" aria-label="削除">×</button></span></div>`).join('') || '<p class="p">まだありません</p>';
  $('#cAdd').textContent = CE.edit ? '更新' : '登録'; $('#cCancel').hidden = !CE.edit;
  const ex = D.cards.find(c => c.id === CE.edit) || { close: Number($('#cClose').value), pay: Number($('#cPay').value), pm: Number($('#cPm').value) };
  const cy = cycleOf(ex, today());
  $('#cHint').textContent = `例：今日（${md(today())}）の利用分は ${md(cy.close)} に締めて、${mdw(cy.pay)} に引き落とされます（土日祝・年末年始は翌営業日で計算）`;
}
for (const id of ['#cClose', '#cPay', '#cPm']) $(id).addEventListener('change', () => { const ex = { close: Number($('#cClose').value), pay: Number($('#cPay').value), pm: Number($('#cPm').value) }, cy = cycleOf(ex, today()); $('#cHint').textContent = `例：今日（${md(today())}）の利用分は ${md(cy.close)} に締めて、${mdw(cy.pay)} に引き落とされます（土日祝・年末年始は翌営業日で計算）`; });
$('#cAdd').addEventListener('click', () => {
  const v = { name: $('#cName').value.trim().slice(0, 20), brand: $('#cBrand').value, close: Number($('#cClose').value), pay: Number($('#cPay').value), pm: Number($('#cPm').value) };
  if (v.pm === 0 && Math.min(v.pay, 31) <= v.close) return toast('当月払いのときは、支払日を締め日より後にしてください');
  if (!v.name) { $('#cName').focus(); return toast('カードの名前を入れてください（例：楽天カード）'); }
  const old = D.cards.find(c => c.id === CE.edit);
  if (old) Object.assign(old, v); else { if (D.cards.length >= 12) return toast('登録できるのは12枚までです'); D.cards.push({ id: newId(), ...v }); }
  toast((old ? '更新しました：' : '登録しました：') + v.name + (D.cards.length > 1 && !old ? '（記録するときにカードを選べます）' : ''));
  CE.edit = null; $('#cName').value = ''; $('#cPre').value = ''; save(); renderSet();
});
$('#cCancel').addEventListener('click', () => { CE.edit = null; $('#cName').value = ''; renderSet(); });
$('#clist').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const c = D.cards.find(x => x.id === (b.dataset.cm || b.dataset.ce || b.dataset.cx)); if (!c) return;
  if (b.dataset.cm) { D.set.mainCard = c.id; save(); renderSet(); toast(cardName(c) + ' をメインにしました（カードを選ばなかった記録はこのカードで計算）'); }
  else if (b.dataset.ce) { CE.edit = c.id; $('#cName').value = c.name; $('#cBrand').value = c.brand; $('#cClose').value = String(c.close); $('#cPay').value = String(c.pay); $('#cPm').value = String(c.pm); renderSet(); $('#cName').focus(); }
  else { const i = D.cards.indexOf(c); D.cards.splice(i, 1); if (D.set.mainCard === c.id) delete D.set.mainCard; save(); renderSet(); toast(cardName(c) + ' を削除しました', () => { D.cards.splice(i, 0, c); save(); renderSet(); }); }
});
$('#billCard').addEventListener('click', e => { if (e.target.closest('#goCard')) { S.view = 'set'; render(); const d = $('#grpCard'); d.open = true; d.scrollIntoView(); setTimeout(() => $('#cName').focus(), 100); } });

// ---------- 書き出し・バックアップ ----------
function csv() {
  const q = v => /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  const all = [...D.items].sort((a, b) => a.date.localeCompare(b.date));
  return '﻿日付,区分,カテゴリ,金額,支払い方法,カード,メモ\n' + all.map(x => [x.date, x.t === 'e' ? '支出' : '収入', q(String(x.cat)), x.amt, q(String(x.pay || '')), q(cardOf(x) ? cardName(cardOf(x)) : ''), q(String(x.memo || ''))].join(',')).join('\n');
}
async function saveFile(name, text, type) {
  const blob = new Blob([text], { type }), file = new File([blob], name, { type });
  try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return true; } }
  catch (e) { if (e && e.name === 'AbortError') return false; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); return true;
}
$('#dlcsv').addEventListener('click', () => saveFile('moneyscope-' + today() + '.csv', csv(), 'text/csv'));
$('#dljson').addEventListener('click', async () => {
  const body = { v: 2, app: 'moneyscope', saved: today() };
  const snap = { ...D, lastbk: today(), _sync: undefined, kroom: undefined, _ks: undefined };
  if (KEY) body.enc = await encrypt(KEY, SALT, JSON.stringify(snap)); else body.data = snap;
  if (await saveFile('moneyscope-backup-' + today() + '.json', JSON.stringify(body), 'application/json')) { D.lastbk = today(); save(); renderSet(); }
});
let pending = null;
$('#rsf').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  let d; try { d = JSON.parse(await f.text()); } catch (_) { return toast('バックアップの形式が正しくありません'); }
  if (!d || typeof d !== 'object') return toast('バックアップの形式が正しくありません');
  pending = d; $('#rsPinW').hidden = !d.enc; $('#rsPin').value = ''; $('#rsb').hidden = false;
  if (!d.enc) { const n = d.data ? (d.data.items || []).length : Object.values(d.months || {}).reduce((s, a) => s + (Array.isArray(a) ? a.length : 0), 0); $('#rsb').textContent = n + '件を復元（今のデータを上書き）'; }
  else $('#rsb').textContent = 'パスコードを入れて復元（今のデータを上書き）';
});
$('#rsb').addEventListener('click', async () => {
  const d = pending; if (!d) return;
  let data = null;
  try {
    if (d.enc) { const k = await derive($('#rsPin').value, ub64(d.enc.salt)); data = JSON.parse(await decrypt(k, d.enc)); }
    else if (d.data) data = d.data;
    else if (d.months) { const g = n => n === 'settings' ? d.settings : null; g.months = d.months; data = fromV1(g); }
  } catch (_) { return toast(d.enc ? 'パスコードが違います' : '復元できませんでした'); }
  if (!data) return toast('バックアップの形式が正しくありません');
  pending = null; $('#rsb').hidden = true; $('#rsPinW').hidden = true;
  if (D._sync && D._sync.st === 'ok' && !confirm('共有中です。復元した内容は相手の端末にも反映されます。続けますか？')) return;
  const keep = D._sync, kr = D.kroom, kst = D._ks; delete data._sync;
  D = normalize(data); if (keep) D._sync = keep; D.kroom = kr || null; if (kst) D._ks = kst; S.sample = !D.items.length; applyFixed(); save(); render(); toast('復元しました');
});

// ---------- 取り込み（通知・受信箱・CSV） ----------
let CAND = [], CSVROWS = null, CSVHEAD = null, CSVSIG = '';
function parseDate(s) {
  const t = toHalf(s), T = today();
  let m = t.match(/(\d{4})\s*[\/\-.年]\s*(\d{1,2})\s*[\/\-.月]\s*(\d{1,2})/);
  let y, mo, d;
  if (m) { [y, mo, d] = [+m[1], +m[2], +m[3]]; }
  else if ((m = t.match(/(?:^|\D)(\d{2})[\/.](\d{1,2})[\/.](\d{1,2})(?:\D|$)/))) { [y, mo, d] = [2000 + +m[1], +m[2], +m[3]]; }
  else if ((m = t.match(/(\d{8})/)) && /^20/.test(m[1])) { [y, mo, d] = [+m[1].slice(0, 4), +m[1].slice(4, 6), +m[1].slice(6)]; }
  else if ((m = t.match(/(\d{1,2})\s*[\/月]\s*(\d{1,2})\s*日?/))) { y = +T.slice(0, 4); [mo, d] = [+m[1], +m[2]]; if (y + '-' + pad(mo) + '-' + pad(d) > T) y--; }
  else return null;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return y + '-' + pad(mo) + '-' + pad(Math.min(d, dim(y + '-' + pad(mo))));
}
function parseAmt(s) {
  const t = toHalf(s).trim(); if (!t) return null;
  const neg = /^[-△▲]/.test(t) || /^\(.*\)$/.test(t);
  const n = parseFloat(t.replace(/[^\d.]/g, ''));
  return isNaN(n) ? null : (neg ? -1 : 1) * Math.round(n);
}
const payOf = card => /suica|pasmo|icoca|nanaco|waon|edy|id|quicpay|paypay|楽天ペイ|d払い/i.test(card || '') ? '電子マネー' : 'カード';
function parseText(txt) {
  const out = [];
  const lines = txt.split(/\r?\n/);
  let rn = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (/^MSRCPT\s*$/i.test(line)) {
      let j = i + 1; while (j < lines.length && !/^MSEND\s*$/i.test(lines[j].trim())) j++;
      const body = lines.slice(i + 1, j).join('\n'); if (body.trim()) out.push(parseReceipt(body, ++rn));
      i = j; continue;
    }
    if (/^MSMAIL\|/i.test(line)) {
      let j = i + 1; while (j < lines.length && !/^MSEND\s*$/i.test(lines[j].trim())) j++;
      const body = lines.slice(i + 1, j).join('\n'), got = parseNotice(body, parseDate(line.slice(7)));
      for (const g of got) out.push({ ...g, key: 'mail:' + line + '|' + g.amt + '|' + norm(g.memo), src: 'mail' });
      i = j; continue;
    }
    if (!/^MS\|/i.test(line)) continue;
    const [, dt, am, shop, card, cat] = line.split('|');
    const date = parseDate(dt || '') || today(), amt = parseAmt(am || '');
    if (!amt) continue;
    out.push({ date, amt: Math.abs(amt), t: 'e', memo: (shop || '').trim().slice(0, 60), pay: payOf(card), cat: (cat || '').trim(), key: 'ms:' + line, src: 'pay' });
  }
  if (out.length || /^MS(MAIL\||RCPT)/im.test(txt)) return out;
  if (looksReceipt(txt) || S.imp === 'rcpt') return txt.trim() ? [parseReceipt(txt, 1)] : [];
  return parseNotice(txt, null);
}
function parseNotice(txt, recv) {
  const t = toHalf(txt).replace(/[■●◆◇□▼・※]/g, ' ');
  let m = t.match(/(?:ご?利用金額|お?支払い?金額|決済金額|お?買上げ?金額|ご?請求金額|金額)[^\d]{0,15}?([\d,]+)/) || t.match(/([\d,]{2,})\s*円/) || t.match(/[¥]\s*([\d,]+)/);
  if (!m) return [];
  const amt = digits(m[1]); if (!amt) return [];
  const sm = t.match(/(?:ご?利用先|ご?利用店舗?名?|加盟店名?|決済店舗?|店舗名?|ご?利用場所|お?支払い?先)[\s】:：]*([^\n\r]+)/);
  const shop = sm ? sm[1].replace(/(ご?利用金額|金額|ご?利用日).*$/, '').trim().slice(0, 60) : '';
  const dm = t.match(/(?:ご?利用日時?|決済日時?|日時|日付)[^\n\r\d]{0,12}([^\n\r]+)/);
  const date = (dm && parseDate(dm[1])) || parseDate(t) || recv || today();
  const income = /入金|振込(?:が|を)?(?:あり|入金)|ご入金/.test(t) && !/利用/.test(t);
  return [{ date, amt, t: income ? 'i' : 'e', memo: shop, pay: 'カード', cat: '', key: 'n:' + date + '|' + amt + '|' + norm(shop), src: 'paste' }];
}
// ---------- レシート・領収書（iPhoneの文字認識の結果を読み取る） ----------
const RC_SKIP = /小計|対象|内税|外税|消費税|税率|税額|預り|預かり|お釣|おつり|釣銭|釣り|ポイント|値引|割引|点数|個数|残高|クーポン/;
const RC_TOTAL = /合計|お?買上げ?計|お会計|ご?請求額|ご?請求金額|領収金額|お?支払(?:い)?(?:合計|金額)|ご?利用(?:金)?額|税込計/;
const rcNums = s => (s.replace(/(\d)[\s.](?=\d{3}(?!\d))/g, '$1,').match(/[¥\\Y]?\s?\d{1,3}(?:,\d{3})+|[¥\\Y]?\s?\d+/g) || [])
  .map(x => digits(x)).filter(n => n > 0 && n < 10000000);
function rcDate(lines) {
  const T = today(), y0 = Number(T.slice(0, 4));
  for (const l of lines) {
    if (/tel|電話|登録番号|no\.?\s*\d|レジ/i.test(l)) continue;
    const r = l.match(/(?:令和|r\.?)\s*0?(\d{1,2})\s*[年.\/]\s*(\d{1,2})\s*[月.\/]\s*(\d{1,2})/i);
    const d = r ? parseDate((2018 + Number(r[1])) + '/' + r[2] + '/' + r[3]) : /\d\s*[年\/.\-]\s*\d|\d月\s*\d/.test(l) ? parseDate(l) : null;
    if (d && Number(d.slice(0, 4)) >= y0 - 2 && dnum(d) <= dnum(T) + 1) return d;
  }
  return null;
}
function rcStore(lines, ryo) {
  const bad = /領収|レシート|receipt|いらっしゃいませ|ありがと|ご来店|またのお越し|tel|電話|fax|〒|登録番号|^t\d{6,}|www\.|http|@|様|御中|^no\b|レジ|責任者|担当|合計|小計|[¥\\]\s?\d|\d{2,}\s*円?$|^[\d\s\-:\/.,¥()（）年月日時分]+$|[都道府県].{1,6}[市区町村郡]|\d{2,4}-\d{2,4}-\d{3,4}/i;
  const ok = l => l.length >= 2 && l.length <= 32 && !bad.test(l) && /[ぁ-んァ-ヶ一-龠a-z]{2,}/i.test(l) && !parseDate(l);
  const pool = ryo ? lines : lines.slice(0, 10);
  const iss = ryo && pool.find(l => ok(l) && /株式会社|有限会社|\(株\)|㈱|店|堂|屋|商店|クリニック|医院|病院/.test(l));
  const hit = pool.find(l => ok(l) && BUILTIN.some(([re]) => re.test(l)));
  let s = iss || hit || pool.find(ok) || '';
  if (s) { const i = lines.indexOf(s), nx = (lines[i + 1] || '').trim(); if (/店$/.test(nx) && nx.length <= 16 && !s.endsWith('店')) s += ' ' + nx; }
  return s.replace(/株式会社|有限会社|合同会社|\(株\)|（株）|㈱|\(有\)|㈲/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}
function parseReceipt(raw, n) {
  const lines = toHalf(raw).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const flat = lines.map(l => l.replace(/\s+/g, '')), all = flat.join('\n');
  const ryo = /領収[書証]/.test(all);
  let amt = 0;
  const tot = [];
  flat.forEach((l, i) => {
    if (!RC_TOTAL.test(l) || RC_SKIP.test(l)) return;
    let ns = rcNums(l.replace(RC_TOTAL, ' '));
    if (!ns.length) for (const k of [1, 2]) { const nx = flat[i + k] || ''; if (RC_SKIP.test(nx)) break; ns = rcNums(nx); if (ns.length) break; }
    if (ns.length) tot.push(ns[ns.length - 1]);
  });
  if (tot.length) amt = Math.max(...tot);
  if (!amt && ryo) { const m = all.match(/金([\d,]+)円|[¥\\]([\d,]+)-|金額[¥\\]?([\d,]+)/); if (m) amt = digits(m[1] || m[2] || m[3]); }
  if (!amt) { const a = flat.find(l => /預り|預かり/.test(l)), c = flat.find(l => /釣/.test(l));
    if (a) { const av = rcNums(a).pop() || 0, cv = c ? rcNums(c).pop() || 0 : 0; if (av > cv) amt = av - cv; } }
  let guess = false;
  if (!amt) { const yen1 = flat.filter(l => /[¥\\]|円/.test(l) && !RC_SKIP.test(l)).flatMap(rcNums); if (yen1.length) { amt = Math.max(...yen1); guess = true; } }
  const date = rcDate(lines);
  const tad = all.match(/但し?[:：]?(.{1,20}?)(?:代|として|$)/m);
  let memo = rcStore(lines, ryo);
  if (!memo && tad) memo = tad[1].replace(/^[\s:：]+/, '') + '代';
  const pay = /クレジット|credit|visa|jcb|master|amex|カード(?!ポイント)/i.test(all) ? 'カード'
    : /電子マネー|suica|pasmo|icoca|nanaco|waon|edy|quicpay|paypay|d払い|aupay|楽天ペイ|交通系|(^|[^a-z])id([^a-z]|$)/im.test(all) ? '電子マネー' : '現金';
  const warn = [];
  if (!amt) warn.push('金額を読み取れませんでした');
  else if (guess) warn.push('合計が見つからないため、金額は推定です');
  if (!date) warn.push('日付が見つからないため今日にしています');
  if (!memo) warn.push('店名を入れてください');
  const d = date || today();
  return { date: d, amt, t: 'e', memo, pay, cat: tad && !BUILTIN.some(([re]) => re.test(memo)) ? rcTadCat(tad[1]) : '', key: 'r:' + d + '|' + amt + '|' + norm(memo), src: 'rcpt', raw: raw.slice(0, 3000), warn, no: n, items: rcItems(lines) };
}
const rcTadCat = t => { const c = [[/食事|飲食|弁当|会食|お茶|喫茶/, '食費'], [/交通|タクシー|乗車|駐車/, '交通'], [/診療|治療|医療|薬/, '医療'], [/書籍|図書|教材|受講|授業/, '教育'], [/文具|事務用品|消耗品|日用品/, '日用品'], [/慶弔|祝|御礼|贈答/, '交際']].find(([re]) => re.test(t)); return c ? c[1] : catOf(t, 'e'); };
const looksReceipt = t => /合計|小計|お預り|お釣|領収[書証]|レシート|お買上/.test(toHalf(t).replace(/\s+/g, ''));
// ---------- レシートのカテゴリ分け ----------
const PRODUCT = [
  [/洗剤|柔軟剤|漂白|ティッシュ|ティシュ|トイレット|キッチンペーパー|ペーパータオル|シャンプー|リンス|コンディショナー|ボディソープ|ハンドソープ|石鹸|せっけん|歯ブラシ|歯みがき|歯磨|ハミガキ|ゴミ袋|ごみ袋|ポリ袋|ラップ|アルミホイル|スポンジ|電池|マスク|綿棒|おむつ|オムツ|ナプキン|消臭|芳香剤|殺虫|防虫|入浴剤|カミソリ|化粧水|乳液|日焼け止め/i, '日用品'],
  [/薬|錠|ロキソニン|バファリン|イブ|目薬|湿布|絆創膏|ばんそうこう|かぜ|胃腸|マスク/i, '医療'],
  [/靴下|ソックス|肌着|下着|ストッキング|タイツ|インナー/i, '衣服'],
  [/雑誌|週刊|月刊|コミック|文庫/i, '娯楽']
];
function rcItems(lines) {
  const out = [];
  for (const l of lines) {
    const f = l.replace(/\s+/g, '');
    if (RC_TOTAL.test(f) || /小計/.test(f)) break;
    if (RC_SKIP.test(f) || /tel|電話|登録番号|レジ|責|no\.|〒|^\d|^[×x@]/i.test(f) || parseDate(l)) continue;
    const m = l.match(/^(.*?[ぁ-んァ-ヶ一-龠a-z].*?)\s*[¥\\]?\s?(\d{1,3}(?:,\d{3})+|\d{2,6})\s*円?\s*[※*軽外内税]*$/i);
    if (m && m[1].replace(/[\s¥\\]/g, '').length >= 2) out.push({ name: m[1].trim().slice(0, 30), amt: digits(m[2]) });
  }
  return out.slice(0, 80);
}
function productCat(name, base) {
  const list = D.set.exp.map(c => c.n), t = toHalf(name), low = t.toLowerCase(), lp = D.pcat[norm(name)];
  if (lp && list.includes(lp)) return lp;
  for (const r of D.rules) if (r.k && low.includes(toHalf(r.k).toLowerCase()) && list.includes(r.cat)) return r.cat;
  for (const [re, c] of PRODUCT) if (re.test(t) && list.includes(c)) return c;
  return base;
}
// 品目ごとのカテゴリを合計し、税や値引きを合計金額に合わせて按分する
function autoSplit(c) {
  if (!c.items || c.items.length < 2 || !c.amt) return [];
  const by = {}; for (const it of c.items) { const k = it.cat || productCat(it.name, c.cat); by[k] = (by[k] || 0) + it.amt; }
  const ks = Object.keys(by).filter(k => k !== c.cat), sum = Object.values(by).reduce((s, v) => s + v, 0);
  if (!ks.length || !sum) return [];
  return ks.map(k => ({ cat: k, amt: Math.round(c.amt * by[k] / sum), auto: true })).filter(s => s.amt > 0);
}
const rcRest = c => c.amt - (c.splits || []).reduce((s, x) => s + (x.amt || 0), 0);
const rcParts = c => { const sp = (c.splits || []).filter(x => x.amt > 0), r = rcRest(c); return [...(r > 0 ? [{ cat: c.cat, amt: r }] : []), ...sp]; };
const rcSplitHtml = (c, i) => {
  const sp = c.splits || [], r = rcRest(c), many = (c.items || []).length >= 2;
  return `<div class="rs" data-rsi="${i}">${sp.map((s, j) => `<div class="rsr"><select class="inp" data-sc="${i}|${j}" aria-label="分けるカテゴリ">${catOpts('e', s.cat)}</select><input class="inp r num" data-sa="${i}|${j}" value="${s.amt ? s.amt.toLocaleString('ja-JP') : ''}" placeholder="金額" inputmode="numeric" aria-label="金額"><button type="button" class="x" data-sx="${i}|${j}" aria-label="削除">×</button></div>`).join('')}
  ${sp.length ? `<p class="rsum ${r < 0 ? 'exp' : ''}" data-rr="${i}">${r < 0 ? '分けた金額が合計を ' + yen(-r) + ' 超えています' : '残り ' + yen(r) + ' は「' + esc(c.cat) + '」'}${sp.some(s => s.auto) ? '<small>品目から自動で分けました</small>' : ''}</p>` : ''}
  <div class="rsb"><button type="button" class="lnk" data-sadd="${i}">＋ カテゴリを分ける</button>${many ? `<button type="button" class="lnk" data-sauto="${i}">品目から分け直す</button>` : ''}${sp.length ? `<button type="button" class="lnk" data-sclr="${i}">分けない</button>` : ''}</div></div>`;
};
const rcRedraw = i => { const el = document.querySelector(`.rc[data-rc="${i}"] .rs`); if (el) el.outerHTML = rcSplitHtml(CAND[i], i); };
function finishCand(list) {
  const seen = new Set(D.seen);
  CAND = list.map(c => {
    const cats = c.t === 'i' ? D.set.inc : D.set.exp.map(x => x.n);
    const cat = cats.includes(c.cat) ? c.cat : catOf(c.memo, c.t);
    const imported = seen.has(c.key), dup = imported || D.items.some(x => x.date === c.date && x.amt === c.amt && x.t === c.t);
    const o = { ...c, cat, dup, imported, sel: !dup && c.amt > 0 };
    if (o.src === 'rcpt') o.splits = autoSplit(o);
    return o;
  });
  renderCand();
}
const rcCard = (c, i) => `<div class="rc${c.sel ? '' : ' off'}" data-rc="${i}">
  <div class="rch"><label class="chk"><input type="checkbox" data-ci="${i}" ${c.sel ? 'checked' : ''}>レシート ${c.no || i + 1}</label>${c.dup ? `<span class="dup">${c.imported ? '取り込み済み' : '重複の可能性'}</span>` : ''}</div>
  ${c.warn && c.warn.length ? `<p class="rw">${c.warn.map(esc).join('<br>')}</p>` : ''}
  <div class="rg"><input class="inp" data-rf="memo" data-ri="${i}" value="${esc(c.memo)}" placeholder="店名" maxlength="60" aria-label="店名"><input class="inp r num" data-rf="amt" data-ri="${i}" value="${c.amt ? c.amt.toLocaleString('ja-JP') : ''}" placeholder="金額" inputmode="numeric" aria-label="金額"></div>
  <div class="rg3"><input class="inp" type="date" data-rf="date" data-ri="${i}" value="${c.date}" aria-label="日付"><select class="inp" data-rf="pay" data-ri="${i}" aria-label="支払い方法">${PAY.map(p => `<option${p === c.pay ? ' selected' : ''}>${p}</option>`).join('')}</select><select class="inp" data-cc="${i}" aria-label="カテゴリ">${catOpts('e', c.cat)}</select></div>
  ${rcSplitHtml(c, i)}
  ${(c.items || []).length ? `<details class="tipd"><summary>品目ごとのカテゴリ（${c.items.length}品）</summary>${c.items.map((it, k) => `<div class="rir"><span>${esc(it.name)}</span><span class="num">${yen(it.amt)}</span><select class="inp" data-ic="${i}|${k}" aria-label="${esc(it.name)}のカテゴリ">${catOpts('e', it.cat || productCat(it.name, c.cat))}</select></div>`).join('')}<p class="ts">ここで直したカテゴリは品目ごとに覚え、次から自動で分けます</p></details>` : ''}
  ${c.raw ? `<details class="tipd"><summary>読み取った文字</summary><pre class="raw">${esc(c.raw)}</pre></details>` : ''}
</div>`;
const candCount = () => { const n = CAND.filter(c => c.sel).length; $('#iGo').textContent = n + '件を取り込む'; $('#iGo').disabled = !n; };
function renderCand() {
  if (!CAND.length) { $('#iRes').innerHTML = '<p class="empty">読み取れる明細がありませんでした</p>'; $('#iGoW').hidden = true; return; }
  const n = CAND.filter(c => c.sel).length, dn = CAND.filter(c => c.dup).length;
  $('#iRes').innerHTML = `<p class="p">${CAND.length}件を読み取りました${dn ? `（<span class="dup">${dn}件は取り込み済みか、同じ日・同じ金額の記録があります</span>）` : ''}</p>`
    + CAND.slice(0, 400).map((c, i) => c.src === 'rcpt' ? rcCard(c, i) : `<div class="cand"><input type="checkbox" data-ci="${i}" ${c.sel ? 'checked' : ''} aria-label="取り込む"><span class="m">${esc(c.memo || '（内容なし）')}<small>${dlabel(c.date)}${c.dup ? ` <span class="dup">${c.imported ? '取り込み済み' : '重複の可能性'}</span>` : ''}</small></span><span class="num ${c.t === 'i' ? 'inc' : ''}">${c.t === 'i' ? '+' : ''}${yen(c.amt)}</span><select data-cc="${i}" aria-label="カテゴリ">${catOpts(c.t, c.cat)}</select></div>`).join('');
  $('#iGoW').hidden = false; $('#iGo').textContent = n + '件を取り込む'; $('#iGo').disabled = !n;
}
$('#iRes').addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.ci != null) { CAND[+t.dataset.ci].sel = t.checked; const card = t.closest('.rc'); if (card) card.classList.toggle('off', !t.checked); candCount(); }
  if (t.dataset.cc != null) { const c = CAND[+t.dataset.cc]; c.cat = t.value; c.catSet = true; if (c.src === 'rcpt') rcRedraw(+t.dataset.cc); }
  if (t.dataset.ic != null) { const [i, k] = t.dataset.ic.split('|').map(Number), c = CAND[i]; c.items[k].cat = t.value; c.items[k].catSet = true; c.splits = autoSplit(c); rcRedraw(i); }
  if (t.dataset.sc != null) { const [i, j] = t.dataset.sc.split('|').map(Number); CAND[i].splits[j].cat = t.value; CAND[i].splits[j].auto = false; rcRedraw(i); }
});
$('#iRes').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset, i = Number(d.sadd ?? d.sauto ?? d.sclr ?? (d.sx || '').split('|')[0]); if (isNaN(i) || !CAND[i]) return;
  const c = CAND[i]; c.splits = c.splits || [];
  if (d.sadd != null) { const used = new Set([c.cat, ...c.splits.map(s => s.cat)]), nx = D.set.exp.map(x => x.n).find(n => !used.has(n)) || c.cat; c.splits.push({ cat: nx, amt: 0 }); }
  else if (d.sauto != null) { c.splits = autoSplit(c); if (!c.splits.length) toast('品目からは分けられませんでした'); }
  else if (d.sclr != null) c.splits = [];
  else if (d.sx) c.splits.splice(Number(d.sx.split('|')[1]), 1);
  else return;
  rcRedraw(i);
  if (d.sadd != null) { const a = document.querySelectorAll(`.rc[data-rc="${i}"] [data-sa]`); a[a.length - 1]?.focus(); }
});
$('#iRes').addEventListener('input', e => {
  const t = e.target, f = t.dataset.rf;
  if (t.dataset.sa != null) { const [i, j] = t.dataset.sa.split('|').map(Number), v = digits(t.value); t.value = v ? v.toLocaleString('ja-JP') : ''; const c = CAND[i]; c.splits[j].amt = v; c.splits[j].auto = false;
    const p = document.querySelector(`[data-rr="${i}"]`), r = rcRest(c); if (p) { p.className = 'rsum' + (r < 0 ? ' exp' : ''); p.textContent = r < 0 ? '分けた金額が合計を ' + yen(-r) + ' 超えています' : '残り ' + yen(r) + ' は「' + c.cat + '」'; } return; }
  if (!f) return;
  const c = CAND[+t.dataset.ri]; if (!c) return;
  if (f === 'amt') { const v = digits(t.value); t.value = v ? v.toLocaleString('ja-JP') : ''; const was = c.amt; c.amt = v;
    if (c.splits && c.splits.length) { const p = document.querySelector(`[data-rr="${+t.dataset.ri}"]`), r = rcRest(c); if (p) { p.className = 'rsum' + (r < 0 ? ' exp' : ''); p.textContent = r < 0 ? '分けた金額が合計を ' + yen(-r) + ' 超えています' : '残り ' + yen(r) + ' は「' + c.cat + '」'; } }
    if (v && !was && !c.sel) { c.sel = true; const box = t.closest('.rc'); box.querySelector('[data-ci]').checked = true; box.classList.remove('off'); } candCount(); }
  else if (f === 'memo') { c.memo = t.value.slice(0, 60); if (!c.catSet && c.memo) { c.cat = catOf(c.memo, 'e'); const s = t.closest('.rc').querySelector('[data-cc]'); if (s) s.value = c.cat; if (c.splits && c.splits.length) rcRedraw(+t.dataset.ri); } }
  else if (f === 'date') { if (/^\d{4}-\d{2}-\d{2}$/.test(t.value)) c.date = t.value; }
  else if (f === 'pay') c.pay = t.value;
  if (c.src === 'rcpt') c.key = 'r:' + c.date + '|' + c.amt + '|' + norm(c.memo);
});
$('#iGo').addEventListener('click', () => {
  const pick = CAND.filter(c => c.sel); if (!pick.length) return;
  if (pick.some(c => !c.amt)) return toast('金額が入っていないレシートがあります');
  if (pick.some(c => c.src === 'rcpt' && rcRest(c) < 0)) return toast('分けた金額が合計を超えているレシートがあります');
  startReal();
  const ids = [];
  for (const c of pick) {
    const parts = c.src === 'rcpt' ? rcParts(c) : [{ cat: c.cat, amt: c.amt }], grp = parts.length > 1 ? newId() : undefined;
    for (const pt of parts) {
      const x = { id: newId(), t: c.t, amt: pt.amt, cat: pt.cat, date: c.date, pay: c.t === 'e' ? c.pay : '', memo: c.memo, ts: Date.now(), src: c.src, ...(grp ? { grp } : {}) };
      D.items.push(x); ids.push(x.id);
    }
    if (c.key) D.seen.push(c.key);
    if (c.catSet && c.memo) learn(c.memo, c.cat);
    for (const it of c.items || []) if (it.catSet && norm(it.name)) D.pcat[norm(it.name)] = it.cat;
  }
  for (const c of CAND) if (c.key && c.imported === false && !c.sel && c.src === 'pay') {} // 選ばなかった受信箱の行は次回も候補に出す
  if (D.seen.length > 8000) D.seen = D.seen.slice(-8000);
  { const pk = Object.keys(D.pcat); if (pk.length > 3000) for (const k of pk.slice(0, pk.length - 3000)) delete D.pcat[k]; }
  if (CSVSIG && CSVHEAD) D.csvMaps[CSVSIG] = mapNow();
  save(); closeImport();
  S.cur = periodOf(pick.reduce((m, c) => c.date > m ? c.date : m, pick[0].date)); S.view = 'home'; render();
  toast(pick.length + '件を取り込みました' + (ids.length > pick.length ? '（カテゴリ別に' + ids.length + '件）' : ''), () => { removeIds(ids); const ks = new Set(pick.map(c => c.key)); D.seen = D.seen.filter(k => !ks.has(k)); save(); render(); });
});
function openImport(mode, clip) {
  CAND = []; $('#iRes').innerHTML = ''; $('#iGoW').hidden = true; setImpMode(mode); $('#iscrim').hidden = false; $('#toast').hidden = true;
  if (clip) readClip();
}
const closeImport = () => { $('#iscrim').hidden = true; };
function setImpMode(m) { S.imp = m; $('#iTR').setAttribute('aria-pressed', m === 'rcpt'); $('#iTP').setAttribute('aria-pressed', m === 'paste'); $('#iTC').setAttribute('aria-pressed', m === 'csv'); $('#iPaste').hidden = m === 'csv'; $('#iRHint').hidden = m !== 'rcpt'; $('#iInboxL').hidden = m === 'rcpt'; $('#iText').placeholder = m === 'rcpt' ? 'ショートカットで読み取ったレシートの文字を貼り付け' : '利用通知のメールやSMSを貼り付け'; $('#iCsv').hidden = m !== 'csv'; CAND = []; $('#iRes').innerHTML = ''; $('#iGoW').hidden = true; if (m === 'csv' && CSVROWS) buildCsvCand(); }
async function readClip() {
  try { const t = await navigator.clipboard.readText(); if (t) { $('#iText').value = t; finishCand(parseText(t)); return; } } catch (_) {}
  $('#iText').focus(); toast('欄を長押しして「ペースト」してください');
}
$('#openImp').addEventListener('click', () => openImport('paste'));
$('#iClose').addEventListener('click', closeImport);
$('#iscrim').addEventListener('click', e => { if (e.target.id === 'iscrim') closeImport(); });
$('#iTP').addEventListener('click', () => setImpMode('paste'));
$('#iTC').addEventListener('click', () => setImpMode('csv'));
$('#iTR').addEventListener('click', () => setImpMode('rcpt'));
$('#openRc').addEventListener('click', () => openImport('rcpt'));
$('#iRHint').addEventListener('click', e => { if (e.target.id === 'goRcHow') { closeImport(); S.view = 'set'; render(); const d = $('#rcHow').closest('details'); d.open = true; $('#rcHow').scrollIntoView(); } });
$('#iClip').addEventListener('click', readClip);
$('#iParse').addEventListener('click', () => finishCand(parseText($('#iText').value)));
$('#iInbox').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; const t = await readTextFile(f); $('#iText').value = t.split(/\r?\n/).filter(l => /^MS\|/i.test(l.trim())).slice(-300).join('\n'); finishCand(parseText(t)); });
async function readTextFile(f) {
  const buf = await f.arrayBuffer();
  let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (_) { t = new TextDecoder('shift_jis').decode(buf); }
  return t.replace(/^﻿/, '');
}
function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}
const mapNow = () => ({ d: $('#mDate').value, m: $('#mMemo').value, o: $('#mOut').value, i: $('#mIn').value, p: $('#mPay').value });
$('#iFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  $('#iFname').textContent = f.name;
  const rows = parseCSV(await readTextFile(f));
  const first = rows.findIndex(r => r.some(c => parseDate(c) && /\d{1,4}[\/\-.年月]\d/.test(toHalf(c))));
  if (first < 0) { CSVROWS = null; $('#iMap').hidden = true; $('#iRes').innerHTML = '<p class="empty">日付の入った行が見つかりませんでした</p>'; return; }
  const width = Math.max(...rows.slice(first, first + 20).map(r => r.length));
  CSVHEAD = first > 0 && rows[first - 1].length >= Math.min(width, 2) ? rows[first - 1].map(h => h.trim()) : [];
  CSVROWS = rows.slice(first);
  const name = i => (CSVHEAD[i] || '列' + (i + 1)) + (CSVROWS[0][i] ? '（例：' + String(CSVROWS[0][i]).trim().slice(0, 14) + '）' : '');
  const opts = (none) => (none ? '<option value="">なし</option>' : '') + [...Array(width)].map((_, i) => `<option value="${i}">${esc(name(i))}</option>`).join('');
  $('#mDate').innerHTML = opts(); $('#mMemo').innerHTML = opts(true); $('#mOut').innerHTML = opts(); $('#mIn').innerHTML = opts(true);
  $('#mPay').innerHTML = PAY.map(p => `<option>${p}</option>`).join(''); $('#mPay').value = 'カード';
  CSVSIG = CSVHEAD.join('|') + '#' + width;
  const saved = D.csvMaps[CSVSIG];
  if (saved) { $('#mDate').value = saved.d; $('#mMemo').value = saved.m; $('#mOut').value = saved.o; $('#mIn').value = saved.i; $('#mPay').value = saved.p || 'カード'; }
  else {
    const hi = re => CSVHEAD.findIndex(h => re.test(h));
    const sample = CSVROWS.slice(0, 15);
    const isDate = i => sample.filter(r => parseDate(r[i] || '')).length > sample.length / 2;
    const isNum = i => sample.filter(r => /^[\s\-△▲¥￥\d,.円]+$/.test(toHalf(r[i] || '')) && /\d/.test(r[i] || '')).length > sample.length / 2;
    let d = hi(/利用日|ご利用日|取引日|日付|年月日|date/i); if (d < 0 || !isDate(d)) d = [...Array(width).keys()].find(isDate) ?? 0;
    let o = hi(/利用金額|ご利用金額|支払金額|お支払金額|出金|お引出し|引出|支払|金額|amount/i); if (o < 0 || !isNum(o)) o = [...Array(width).keys()].filter(i => i !== d).find(isNum) ?? 1;
    let inn = hi(/入金|お預入れ|預入/); if (inn === o) inn = -1;
    let m = hi(/利用店|店名|ご利用先|加盟店|内容|摘要|取引内容|お取引|description|明細/i);
    if (m < 0) { let best = -1, len = -1; for (let i = 0; i < width; i++) { if (i === d || i === o || i === inn) continue; const L = sample.reduce((s, r) => s + (/[^\d\s,.\-\/]/.test(r[i] || '') ? (r[i] || '').length : 0), 0); if (L > len) { len = L; best = i; } } m = best; }
    $('#mDate').value = String(d); $('#mOut').value = String(o); $('#mIn').value = inn >= 0 ? String(inn) : ''; $('#mMemo').value = m >= 0 ? String(m) : '';
    if (inn >= 0) $('#mPay').value = '口座引落';
  }
  $('#iMap').hidden = false; buildCsvCand();
});
$('#iMap').addEventListener('change', buildCsvCand);
function buildCsvCand() {
  if (!CSVROWS) return;
  const mp = mapNow(), out = [];
  for (const r of CSVROWS) {
    const date = parseDate(r[+mp.d] || ''); if (!date) continue;
    const memo = mp.m !== '' ? String(r[+mp.m] || '').trim().slice(0, 60) : '';
    const o = parseAmt(r[+mp.o] || ''), i = mp.i !== '' ? parseAmt(r[+mp.i] || '') : null;
    let t, amt;
    if (i && i > 0) { t = 'i'; amt = i; }
    else if (o) { t = o > 0 ? 'e' : 'i'; amt = Math.abs(o); if (mp.i !== '' && o < 0) { t = 'e'; } }
    else continue;
    out.push({ date, amt, t, memo, pay: t === 'e' ? mp.p : '', cat: '', key: 'c:' + date + '|' + t + amt + '|' + norm(memo), src: 'csv' });
  }
  finishCand(out);
}

// ---------- パスコードロック ----------
let PIN = '', LMODE = 'unlock', LFIRST = '', LNEXT = null;
$('#keys').innerHTML = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'c', '0', 'b'].map(k => k === 'c' ? '<button class="t" data-k="c" id="kCancel">キャンセル</button>' : k === 'b' ? '<button class="t" data-k="b" aria-label="1文字消す">消す</button>' : `<button data-k="${k}">${k}</button>`).join('');
const dots = () => { $('#dots').innerHTML = [...Array(6)].map((_, i) => `<i class="${i < PIN.length ? 'on' : ''}"></i>`).join(''); };
function showLock(mode, msg) {
  LMODE = mode; PIN = ''; dots(); $('#lerr').textContent = '';
  $('#lmsg').textContent = msg || { unlock: 'パスコードを入力', set1: '新しい6桁のパスコード', set2: 'もう一度入力してください', verify: '今のパスコードを入力' }[mode];
  $('#kCancel').style.visibility = mode === 'unlock' ? 'hidden' : 'visible';
  $('#lock').hidden = false;
}
const hideLock = () => { $('#lock').hidden = true; };
function failWait() { try { const f = JSON.parse(LS.get('ms:fail') || '{}'); return f.until && f.until > Date.now() ? f.until : 0; } catch (_) { return 0; } }
function addFail() { let f = {}; try { f = JSON.parse(LS.get('ms:fail') || '{}'); } catch (_) {} f.n = (f.n || 0) + 1; if (f.n >= 5) f.until = Date.now() + Math.min(15 * 60e3, 30e3 * 2 ** (f.n - 5)); LS.set('ms:fail', JSON.stringify(f)); }
// 連続で押しても拡大されないよう、指が触れた瞬間に反応させ、ダブルタップの拡大を止める
let keyPtr = false;
$('#keys').addEventListener('touchend', e => { if (e.target.closest('[data-k]')) e.preventDefault(); }, { passive: false });
$('#keys').addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') { keyPtr = true; setTimeout(() => { keyPtr = false; }, 700); e.preventDefault(); onKey(e); } });
$('#keys').addEventListener('click', e => { if (keyPtr) { keyPtr = false; return; } onKey(e); });
$('#lock').addEventListener('dblclick', e => e.preventDefault());
async function onKey(e) {
  const b = e.target.closest('[data-k]'); if (!b) return; const k = b.dataset.k;
  if (navigator.vibrate) try { navigator.vibrate(8); } catch (_) {}
  if (k === 'c') { hideLock(); return; }
  if (k === 'b') { PIN = PIN.slice(0, -1); dots(); return; }
  if (PIN.length >= 6) return;
  PIN += k; dots();
  if (PIN.length < 6) return;
  const pin = PIN;
  if (LMODE === 'unlock' || LMODE === 'verify') {
    const w = failWait(); if (w) { PIN = ''; dots(); $('#lerr').textContent = Math.ceil((w - Date.now()) / 1000) + '秒後にもう一度お試しください'; return; }
    $('#lerr').textContent = '確認中…';
    try {
      const o = JSON.parse(LS.get('ms:enc')), salt = ub64(o.salt), key = await derive(pin, salt), txt = await decrypt(key, o);
      LS.del('ms:fail');
      if (LMODE === 'unlock') { KEY = key; SALT = salt; D = normalize(JSON.parse(txt)); hideLock(); document.body.classList.remove('locked'); start(); }
      else { hideLock(); const n = LNEXT; LNEXT = null; if (n) n(); }
    } catch (_) { addFail(); PIN = ''; dots(); $('#lerr').textContent = 'パスコードが違います'; }
  } else if (LMODE === 'set1') { LFIRST = pin; showLock('set2'); }
  else if (LMODE === 'set2') {
    if (pin !== LFIRST) { showLock('set1', '一致しませんでした。もう一度新しいパスコードを入力'); return; }
    $('#lerr').textContent = '設定中…';
    SALT = crypto.getRandomValues(new Uint8Array(16)); KEY = await derive(pin, SALT); await flush();
    hideLock(); renderSet(); toast('パスコードロックをオンにしました');
  }
}
$('#lSet').addEventListener('click', () => { if (!crypto.subtle) return toast('この環境では暗号化を使えません（https で開いてください）'); showLock('set1'); });
$('#lChg').addEventListener('click', () => { LNEXT = () => showLock('set1'); showLock('verify'); });
$('#lDel').addEventListener('click', () => { LNEXT = async () => { KEY = null; SALT = null; await flush(); renderSet(); toast('ロックを解除しました'); }; showLock('verify'); });
let hidAt = 0;
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { hidAt = Date.now(); if (D) flush(); if (KEY) document.body.classList.add('cover'); return; }
  document.body.classList.remove('cover');
  if (KEY && D && Date.now() - hidAt >= (D.set.lockMin ?? 1) * 60e3) {
    await flushing; D = null; KEY = null; closeForm(); closeImport(); document.body.classList.add('locked'); showLock('unlock'); return;
  }
  if (D) { if (applyFixed()) toast('固定費を自動で記録しました'); render(); syTick(); }
  updateMarket();
});
window.addEventListener('pagehide', () => { if (D) flush(); });

// ---------- 家族・端末で共有（自動同期・エンドツーエンド暗号化） ----------
// 共有サーバーが受け取るのは、この端末で暗号化したデータだけ。暗号の鍵は招待コードの中にしかなく、サーバーには送らない。
// 記録・固定費などは1件ずつ「新しく変更したほうが勝つ」方式で合流する。端末ごとの設定（ロックまでの時間・バックアップ日）は共有しない。
const SYNC_URL = 'https://money-scope-sync.xxx-432-yy.workers.dev';
const SYNC_ON = !/REPLACE_ME/.test(SYNC_URL);
const SY = { key: null, keyFor: '', ticking: false, last: 0, err: '', members: [], invite: null, joinOpen: false, timer: null };
const SY_ARR = { i: 'items', f: 'fixed', p: 'presets', w: 'wish', kc: 'kids', kh: 'chores', kd: 'kdone', c: 'cards', kp: 'kpay', kb: 'kbank', kq: 'kshop', kl: 'kplan', kg: 'kcard' };
// おこづかいの記録は消さずに del を付ける。古い版の端末が送ってくる「消した」は無視する（古い版はこの記録を知らないため）
const SY_KEEP = new Set(['kc', 'kh', 'kd', 'kp', 'kb', 'kq', 'kl', 'kg']);
// kroom：こども用タブレットとつなぐ鍵（家族の Money Scope で共有する）
const SY_OBJ = ['rules', 'memo', 'tips', 'pcat', 'csvMaps', 'seen', 'onboarded', 'started', 'kroom'];
const u64 = u => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const d64 = s => ub64(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
const rnd = n => u64(crypto.getRandomValues(new Uint8Array(n)));
const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36) + s.length.toString(36); };
const syS = () => D && D._sync;
const syLive = () => { const s = syS(); return !!(s && s.st === 'ok' && !s.init); };

async function syKey() {
  const s = syS(); if (SY.key && SY.keyFor === s.sec) return SY.key;
  const base = await crypto.subtle.importKey('raw', d64(s.sec), 'HKDF', false, ['deriveKey']);
  SY.key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode('moneyscope-sync-v1') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  SY.keyFor = s.sec; return SY.key;
}
const zip = async (b, f) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(f)).arrayBuffer());
async function seal(obj) {
  let b = new TextEncoder().encode(JSON.stringify(obj)), z = 'p';
  if (self.CompressionStream) { b = await zip(b, new CompressionStream('gzip')); z = 'z'; }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(syS().room) }, await syKey(), b);
  return z + '.' + u64(iv) + '.' + u64(new Uint8Array(ct));
}
async function unseal(s) {
  const [z, iv, ct] = String(s).split('.');
  let b = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: d64(iv), additionalData: new TextEncoder().encode(syS().room) }, await syKey(), d64(ct)));
  if (z === 'z') b = await zip(b, new DecompressionStream('gzip'));
  return JSON.parse(new TextDecoder().decode(b));
}
async function syApi(act, body, method) {
  const s = syS(), m = method || (body ? 'POST' : 'GET');
  const r = await fetch(SYNC_URL + '/v1/r/' + s.room + '/' + act + (m === 'GET' && body ? '?' + new URLSearchParams(body) : ''), {
    method: m, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
    headers: { ...(s.tk ? { authorization: 'Bearer ' + s.tk } : {}), ...(m !== 'GET' ? { 'content-type': 'application/json' } : {}) },
    body: m !== 'GET' ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.e || 'http'); e.code = j.e; e.status = r.status; throw e; }
  return j;
}

// 共有する単位（キー → 値）
function syUnits() {
  const u = {};
  for (const [p, n] of Object.entries(SY_ARR)) for (const x of D[n]) u[p + ':' + x.id] = x;
  for (const k in D.fixedDone) u['fd:' + k] = D.fixedDone[k];
  const { lockMin, ...set } = D.set; u.set = set;
  for (const k of SY_OBJ) if (D[k] != null) u[k] = D[k];
  return u;
}
function syPut(k, v) {
  const i = k.indexOf(':'), p = i < 0 ? k : k.slice(0, i), id = i < 0 ? '' : k.slice(i + 1);
  if (SY_ARR[p]) { const a = D[SY_ARR[p]], j = a.findIndex(x => x.id === id); if (v == null) { if (SY_KEEP.has(p)) return; if (j >= 0) a.splice(j, 1); } else if (v && typeof v === 'object') { if (j >= 0) a[j] = v; else a.push(v); } }
  else if (p === 'fd') { if (v == null) delete D.fixedDone[id]; else D.fixedDone[id] = v; }
  else if (k === 'set') { if (v && typeof v === 'object') D.set = { ...v, lockMin: D.set.lockMin }; }
  else if (SY_OBJ.includes(k)) D[k] = v == null ? (blank()[k] ?? null) : v;
}
// 新しいほうを採用（同時刻なら内容で決める＝どの端末でも同じ結果）
function syApply(k, v, t, gone) {
  if (v == null && SY_KEEP.has(k.split(':')[0])) return false;
  const s = syS(), lt = s.t[k] || 0, h = v == null ? '' : fnv(JSON.stringify(v));
  if (lt > t || (lt === t && (s.h[k] || '') >= h)) return false;
  syPut(k, v); s.t[k] = t; if (v == null) delete s.h[k]; else s.h[k] = h; gone.add(k);
  return true;
}
// この端末の変更を集める（保存のたびに呼ばれる）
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
    const batch = s.q.slice(0, 300), ct = await seal({ d: s.id, ops: batch });
    await syApi('push', { ct });
    const sent = new Set(batch); s.q = s.q.filter(o => !sent.has(o));
  }
}
async function syPull() {
  const s = syS(), gone = new Set(); let more = true, n = 0, r;
  while (more) {
    r = await syApi('pull', { after: s.seq }, 'GET');
    if (r.snap) { const o = await unseal(r.snap.ct); for (const k in o.t) n += syApply(k, k in o.u ? o.u[k] : null, o.t[k], gone); s.seq = r.snap.seq; }
    for (const op of r.ops) { const o = await unseal(op.ct); if (o.d !== s.id) for (const x of o.ops) n += syApply(x.k, x.v, x.t, gone); s.seq = op.seq; }
    more = r.ops.length >= 200;
  }
  if (gone.size) s.q = s.q.filter(o => !gone.has(o.k));
  SY.members = await Promise.all(r.members.map(async m => ({ ...m, name: await unseal(m.nm).catch(() => '（名前を読めません）') })));
  if (s.init) {
    // 参加した直後：相手の記録を取り込んだうえで、この端末にしかない記録（明細・固定費など）だけを共有に加える
    const u = syUnits();
    for (const k in u) if (!(k in s.h)) { const p = k.split(':')[0]; if (!(s.merge && (SY_ARR[p] || p === 'fd') && !(k in s.t))) s.h[k] = fnv(JSON.stringify(u[k])); }
    s.init = false; n++;
  }
  if (n) {
    const keep = D._sync; D = normalize(D); D._sync = keep;
    S.sample = S.sample && !D.items.length; applyFixed(); S.cur = S.cur || periodOf(today());
  }
  // 変更の記録がたまったら、まとめた状態を置いて古い記録を消す
  if (r.head - r.since > 300 && !s.q.length && s.seq === r.head) {
    const ct = await seal({ u: syUnits(), t: s.t });
    if (ct.length < 1.9e6) await syApi('snap', { seq: s.seq, ct }, 'PUT').catch(() => {});
  }
  return n;
}
async function syTick(force) {
  const s = syS();
  if (!SYNC_ON || !s || SY.ticking || s.st === 'gone' || (document.hidden && !force)) return;
  SY.ticking = true; let changed = 0;
  try {
    if (s.st === 'pending') { const r = await syApi('me'); if (r.st === 'ok') { s.st = 'ok'; s.init = true; changed++; toast('共有に参加しました'); } }
    if (s.st === 'ok') { if (!s.init) { syCollect(); await syPush(); } changed += await syPull(); syCollect(); await syPush(); }
    SY.err = ''; SY.last = Date.now();
  } catch (e) {
    if (e.status === 401) { s.st = 'gone'; changed++; toast('共有から外れました。記録はこの端末に残っています'); }
    else SY.err = navigator.onLine === false ? 'offline' : 'error';
  } finally {
    SY.ticking = false;
    if (changed) { await flush(); render(); } else { flush(); if (S.view === 'set') renderSync(); renderSyncNote(); }
  }
}
function syLater(ms) { clearTimeout(SY.timer); SY.timer = setTimeout(() => syTick(), ms); }
setInterval(() => syTick(), 12e3);

// 共有を始める（この端末が最初の1台）
async function syCreate(name) {
  D._sync = { room: rnd(16), sec: rnd(32), tk: rnd(32), id: rnd(9), st: 'ok', seq: 0, h: {}, t: {}, q: [], init: false };
  const s = D._sync;
  try {
    await syApi('create', { tk: s.tk, id: s.id, nm: await seal(name) });
    const u = syUnits(), now = Date.now();
    for (const k in u) { s.h[k] = fnv(JSON.stringify(u[k])); s.t[k] = now; }
    await syApi('snap', { seq: 0, ct: await seal({ u, t: s.t }) }, 'PUT');
    await flush(); syTick(true); return true;
  } catch (e) { delete D._sync; toast('共有を始められませんでした（通信を確認してください）'); return false; }
}
async function syInvite() {
  const inv = rnd(32);
  await syApi('invite', { inv });
  const s = syS(); SY.invite = { code: 'MS1-' + s.room + s.sec + inv, exp: Date.now() + 24 * 3600e3 };
}
async function syJoin(code, name, merge) {
  const m = String(code).replace(/\s/g, '').match(/MS1-([A-Za-z0-9_-]{22})([A-Za-z0-9_-]{43})([A-Za-z0-9_-]{43})/);
  if (!m) { toast('招待コードの形が正しくありません'); return false; }
  D._sync = { room: m[1], sec: m[2], tk: rnd(32), id: rnd(9), st: 'pending', seq: -1, h: {}, t: {}, q: [], init: false, merge };
  const s = D._sync;
  try { await syApi('join', { inv: m[3], tk: s.tk, id: s.id, nm: await seal(name) }); }
  catch (e) { delete D._sync; toast(e.code === 'invite' ? 'この招待コードは使えません（期限切れか使用済み）。新しいコードをもらってください' : e.code === 'full' ? 'これ以上参加できません' : '参加できませんでした（通信を確認してください）'); return false; }
  if (!merge) { const keep = D._sync, lm = D.set.lockMin, lb = D.lastbk; D = normalize(blank()); D.set.lockMin = lm; D.lastbk = lb; D._sync = keep; S.sample = true; }
  await flush(); return true;
}
async function syLeave() {
  const s = syS(); if (!s) return;
  if (s.st !== 'gone') await syApi('leave', {}).catch(() => {});
  delete D._sync; SY.members = []; SY.invite = null; await flush(); render();
}
const syName = () => (SY.members.find(m => m.id === syS().id) || {}).name || 'この端末';

// 設定画面
function renderSync() {
  $('#grpSync').hidden = !SYNC_ON; if (!SYNC_ON) return;
  const s = syS(), box = $('#syncBox');
  const pend = s && s.st === 'ok' ? SY.members.filter(m => m.st === 'pending') : [];
  $('#ysum').textContent = !s ? '' : s.st === 'pending' ? '許可待ち' : s.st === 'gone' ? '終了' : pend.length ? '許可待ち ' + pend.length : SY.members.filter(m => m.st === 'ok').length + '台で共有中';
  if (box.contains(document.activeElement) && document.activeElement.matches('input,textarea')) return;
  if (!s) {
    const keepNm = $('#yName') ? $('#yName').value : '', keepCode = $('#yCode') ? $('#yCode').value : '';
    box.innerHTML = `<p class="p">iPhoneやタブレットなど、ほかの端末と同じ家計簿・おこづかいを見て、どの端末からでも記録できます（10秒ほどで反映）。記録はこの端末で暗号化してから送るため、共有サーバーにも運営者にも中身は見えません。</p>
      <label class="flab" for="yName">この端末の名前</label><input class="inp" id="yName" maxlength="20" placeholder="例：パパのiPhone">
      <div class="brow">${SY.joinOpen ? '' : '<button class="btn red" id="yCreate">共有を始める</button>'}<button class="btn" id="yJoinOpen">${SY.joinOpen ? '閉じる' : '招待コードで参加'}</button></div>
      <div id="yJoin" ${SY.joinOpen ? '' : 'hidden'}><label class="flab" for="yCode">招待コード</label><textarea class="inp ycode" id="yCode" rows="3" placeholder="相手から届いた MS1- で始まるコード"></textarea>
      <div class="brow"><button class="btn sm" id="yPaste">貼り付け</button></div>
      ${D.items.length ? `<label class="chk"><input type="checkbox" id="yMerge" checked>この端末の記録（${D.items.length}件）も共有に加える</label>` : ''}
      <button class="btn red" id="yJoinGo">参加をリクエスト</button><p class="p">相手が許可すると共有が始まります。</p></div>`;
    $('#yName').value = keepNm; $('#yCode').value = keepCode;
    return;
  }
  if (s.st === 'pending') { box.innerHTML = `<p class="p"><b>相手の許可を待っています</b><br>共有を始めた端末で「設定 → 家族・端末で共有」を開くと、許可のボタンが出ます。</p><div class="brow"><button class="btn sm" id="yCheck">確認する</button><button class="btn sm" id="yLeave">取り消す</button></div>`; return; }
  if (s.st === 'gone') { box.innerHTML = `<p class="p">共有は終了しました。これまでの記録はこの端末に残っています。</p><button class="btn sm" id="yForget">閉じる</button>`; return; }
  const st = SY.err === 'offline' ? 'オフライン（つながったら送ります）' : SY.err ? '同期できませんでした（あとでもう一度試します）' : SY.last ? '同期済み ' + new Date(SY.last).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }) : '同期中…';
  const ago = t => { const m = Math.round((Date.now() - t) / 60e3); return m < 2 ? '今' : m < 60 ? m + '分前' : m < 1440 ? Math.round(m / 60) + '時間前' : Math.round(m / 1440) + '日前'; };
  box.innerHTML = `<p class="ystat ${SY.err ? 'exp' : ''}">${st}${s.q.length ? ' · 未送信 ' + s.q.length + '件' : ''}</p>
    <div class="ymem">${SY.members.map(m => `<div class="fr"><span>${esc(m.name)}${m.id === s.id ? '<small>この端末</small>' : m.st === 'pending' ? '<small class="exp">参加を希望しています</small>' : `<small>最終 ${ago(m.seen)}</small>`}</span><span></span><span>${m.id === s.id ? '' : m.st === 'pending' ? `<button class="btn sm red" data-yok="${esc(m.id)}">許可</button><button class="btn sm" data-yrm="${esc(m.id)}">断る</button>` : `<button class="btn sm" data-yrm="${esc(m.id)}">外す</button>`}</span></div>`).join('')}</div>
    ${SY.invite && SY.invite.exp > Date.now() ? `<label class="flab" for="yInv">招待コード（24時間有効・1回だけ使えます）</label><textarea class="inp ycode" id="yInv" rows="3" readonly>${SY.invite.code}</textarea>
      <div class="brow"><button class="btn sm" id="yCopy">コピー</button>${navigator.share ? '<button class="btn sm" id="yShare">送る</button>' : ''}</div><p class="p">AirDrop・メッセージ・LINEなどで、参加させる端末だけに送ってください。相手が参加をリクエストすると、ここに「許可」ボタンが出ます。</p>`
      : `<div class="brow"><button class="btn" id="yInvite">相手を招待</button></div>`}
    <div class="brow"><button class="btn sm dan" id="yLeave">この端末の共有をやめる</button></div>
    <p class="p">外した端末や共有をやめた端末には、それ以降の記録は届きません。</p>`;
}
function renderSyncNote() {
  const el = $('#syncNote'), s = syS();
  const pend = s && s.st === 'ok' ? SY.members.filter(m => m.st === 'pending') : [];
  el.hidden = !pend.length;
  el.innerHTML = pend.length ? `<span class="lab"><b>${esc(pend[0].name)}</b> が共有への参加を希望しています</span><button class="btn sm red" id="goSync">確認する</button>` : '';
}
function openSyncSet(join) { S.view = 'set'; SY.joinOpen = !!join; render(); const d = $('#grpSync'); d.open = true; d.scrollIntoView(); }
$('#syncNote').addEventListener('click', e => { if (e.target.id === 'goSync') openSyncSet(); });
$('#syncBox').addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t || t.disabled) return;
  const done = async () => { t.disabled = false; renderSync(); renderSyncNote(); };
  t.disabled = true;
  try {
    if (t.id === 'yJoinOpen') { SY.joinOpen = !SY.joinOpen; return done(); }
    if (t.id === 'yCreate') { const nm = $('#yName').value.trim(); if (!nm) { $('#yName').focus(); toast('この端末の名前を入れてください'); return done(); } if (await syCreate(nm)) toast('共有を始めました。「相手を招待」から招待コードを送ってください'); return done(); }
    if (t.id === 'yPaste') { try { $('#yCode').value = await navigator.clipboard.readText(); } catch (_) { toast('長押しして貼り付けてください'); } return done(); }
    if (t.id === 'yJoinGo') { const nm = $('#yName').value.trim(); if (!nm) { $('#yName').focus(); toast('この端末の名前を入れてください'); return done(); } if (await syJoin($('#yCode').value, nm, !!($('#yMerge') && $('#yMerge').checked))) { SY.joinOpen = false; toast('参加をリクエストしました。相手の許可を待っています'); } return done(); }
    if (t.id === 'yCheck') { await syTick(true); return done(); }
    if (t.id === 'yInvite') { await syInvite(); return done(); }
    if (t.id === 'yCopy') { try { await navigator.clipboard.writeText(SY.invite.code); toast('コピーしました'); } catch (_) { $('#yInv').select(); toast('長押ししてコピーしてください'); } return done(); }
    if (t.id === 'yShare') { await navigator.share({ text: 'Money Scope の招待コード（アプリの「設定 → 家族・端末で共有 → 招待コードで参加」に貼り付けてください）\n' + SY.invite.code }).catch(() => {}); return done(); }
    if (t.id === 'yLeave') { if (!confirm(syS().st === 'pending' ? '参加のリクエストを取り消しますか？' : 'この端末の共有をやめますか？\nこれまでの記録はこの端末に残ります。')) return done(); await syLeave(); toast('共有をやめました'); return done(); }
    if (t.id === 'yForget') { delete D._sync; SY.members = []; await flush(); return done(); }
    if (t.dataset.yok) { await syApi('approve', { id: t.dataset.yok }); toast('許可しました'); await syTick(true); return done(); }
    if (t.dataset.yrm) { const m = SY.members.find(x => x.id === t.dataset.yrm); if (!confirm((m ? m.name : 'この端末') + (m && m.st === 'pending' ? ' の参加を断りますか？' : ' を共有から外しますか？\n外した端末には、これ以降の記録は届きません。'))) return done(); await syApi('remove', { id: t.dataset.yrm }); await syTick(true); return done(); }
  } catch (_) { toast('通信できませんでした。あとでもう一度お試しください'); }
  done();
});

// ---------- おこづかい（お手伝いの記録と月末の支払い） ----------
// kids: {id, n, base, from}  chores: {id, n, amt}  kdone: {id, kid, cid, n, amt, date, ts}  kpay: {id, kid, m, amt, date, iid, ts}
// 消すときは del を付ける（夫婦で共有したときに確実に伝わるように）
const KCAT = 'おこづかい';
const K_DEF = () => [['お皿洗い', 100], ['洗濯物をたたむ', 50], ['お風呂掃除', 150], ['ゴミ出し', 50], ['買い物の手伝い', 100], ['玄関掃除', 50]].map(([n, amt]) => ({ id: newId(), n, amt }));
const live = a => a.filter(x => !x.del);
const kids = () => live(D.kids);
const chores = () => live(D.chores);
const kidOf = id => kids().find(k => k.id === id);
const kDone = (kid, m) => live(D.kdone).filter(x => x.kid === kid && mk(x.date) === m);
// 支払いは、家計簿の明細が残っているものだけ数える（明細を消したら未払いに戻る）
const kPays = (kid, m) => live(D.kpay).filter(x => x.kid === kid && x.m === m && D.items.some(i => i.id === x.iid));
function kCalc(k, m) {
  const done = kDone(k.id, m), base = !k.from || k.from <= m ? (k.base || 0) : 0;
  const work = done.reduce((s, x) => s + x.amt, 0), cd = cardCalc(k.id, D.kcard, m), due = base + work + cd.bonus, paid = kPays(k.id, m).reduce((s, x) => s + x.amt, 0);
  return { done, base, work, bonus: cd.bonus, due, paid, rest: due - paid };
}
const mEnd = m => m + '-' + pad(dim(m));
// 支払いを待っている月（終わった月、または月末の3日前から今月）
function kUnpaid() {
  const T = today(), cm = mk(T), out = [];
  for (const k of kids()) for (let i = 12; i >= 0; i--) {
    const m = shiftM(cm, -i);
    if (m === cm && dnum(mEnd(m)) - dnum(T) > 2) continue;
    const c = kCalc(k, m); if (c.rest > 0) out.push({ k, m, rest: c.rest });
  }
  return out;
}
function renderKidNote() {
  const el = $('#kidNote'), u = S.sample ? [] : kUnpaid();
  el.hidden = !u.length; if (!u.length) { el.innerHTML = ''; return; }
  const cm = mk(today()), past = u.filter(x => x.m < cm), tot = u.reduce((s, x) => s + x.rest, 0);
  const who = [...new Set(u.map(x => x.k.n))].join('・');
  el.innerHTML = `<span class="lab"><b>${past.length ? 'おこづかいが未払いです' : '月末はおこづかいの日'}</b><br>${esc(who)} · ${yen(tot)}</span><button class="btn sm red" id="goKid" data-m="${esc(u[0].m)}" data-k="${esc(u[0].k.id)}">確認する</button>`;
}
$('#kidNote').addEventListener('click', e => { const b = e.target.closest('#goKid'); if (b) { S.view = 'kid'; S.km = b.dataset.m; S.kid = b.dataset.k; render(); scrollTo(0, 0); } });

function renderKid() {
  const ks = kids(), m = S.km, T = today();
  if (!kidOf(S.kid)) S.kid = ks.length ? ks[0].id : '';
  if (!S.kdate || mk(S.kdate) !== m) S.kdate = m === mk(T) ? T : (m < mk(T) ? mEnd(m) : m + '-01');
  $('#kSel').hidden = ks.length < 2;
  $('#kSel').innerHTML = ks.map(k => `<button data-ks="${esc(k.id)}" aria-pressed="${k.id === S.kid}">${k.av} ${esc(k.n)}<small class="num">${yen(kCalc(k, m).due)}</small></button>`).join('');
  $('#kSetS').textContent = ks.length ? ks.length + '人・' + chores().length + '種類' : '';
  for (const id of ['kRecW', 'kSumW', 'kLogW']) $('#' + id).hidden = !ks.length;
  const hero = $('#kHero');
  if (!ks.length) {
    hero.innerHTML = '<h2>お手伝いでおこづかい</h2><p class="p">お手伝いをしたらタップして記録 → 月末に合計を支払うと、家計簿に支出として記録されます。</p><p class="p">まず、こどもの名前を登録してください。</p><button class="btn red" id="kStart">こどもを登録する</button>';
    $('#kSetG').open = true; renderKidSet(); renderKidLink(); for (const id of ['kJarW', 'kCardW', 'kShopW']) $('#' + id).hidden = true; return;
  }
  const k = kidOf(S.kid), c = kCalc(k, m), cm = mk(T), ended = m < cm, isLast = m === cm && dnum(mEnd(m)) - dnum(T) <= 2;
  const st = c.due === 0 ? '' : c.rest <= 0 ? '<span class="pill good">支払い済み</span>' : c.paid ? `<span class="pill bad">追加分 ${yen(c.rest)} が未払い</span>` : ended ? '<span class="pill bad">未払い</span>' : '';
  const payBtn = c.rest > 0 && m <= cm ? (S.kps ? kPaySplit(k, m, c) : `<button class="btn red" id="kPay" style="flex:1">${yen(c.rest)} を${c.paid ? '追加で' : ''}支払う</button>`) : '';
  const pays = kPays(k.id, m).map(p => `<span>${md(p.date)} に ${yen(p.amt)} 支払い</span>`).join('');
  hero.innerHTML = `<div class="h2r"><span class="lab">${esc(k.n)} · ${Number(m.slice(5))}月のおこづかい</span>${st}</div>
    <div class="big num">${yen(c.due)}</div>
    <div class="eq">${c.base ? `<span>基本のおこづかい</span><span class="num">${yen(c.base)}</span>` : ''}<span>お手伝い ${c.done.length}回</span><span class="num">${yen(c.work)}</span>${c.bonus ? `<span>🃏 がんばりカード ボーナス</span><span class="num">${yen(c.bonus)}</span>` : ''}${c.paid ? `<span>支払い済み</span><span class="num">−${yen(c.paid)}</span>` : ''}<span class="tot">${c.paid ? 'これから支払う' : '合計'}</span><span class="num tot">${yen(Math.max(0, c.paid ? c.rest : c.due))}</span></div>
    ${pays ? `<p class="p kpays">${pays}</p>` : ''}
    ${payBtn ? `<div class="brow" style="margin-bottom:0">${payBtn}</div>${!ended && !isLast ? '<p class="p">月末にまとめて支払うのがおすすめです（月末が近づくとホームでお知らせします）</p>' : ''}` : ''}
    ${m > cm ? '<p class="p">まだ始まっていない月です</p>' : ''}`;
  const di = $('#kDate'); di.value = S.kdate; di.min = m + '-01'; di.max = mEnd(m) < T ? mEnd(m) : T;
  const cnt = {}; for (const x of c.done) if (x.date === S.kdate) cnt[x.cid] = (cnt[x.cid] || 0) + 1;
  $('#kChores').innerHTML = chores().map(h => `<button data-kc="${esc(h.id)}"${m > cm ? ' disabled' : ''}><b>${esc(h.n)}</b><small class="num">${yen(h.amt)}</small>${cnt[h.id] ? `<i class="kcnt">${cnt[h.id]}</i>` : ''}</button>`).join('')
    + '<button class="kadd" id="kGoSet">＋ 追加</button>';
  const by = {}; for (const x of c.done) { const b = by[x.n] = by[x.n] || { n: 0, amt: 0 }; b.n++; b.amt += x.amt; }
  $('#kSum').innerHTML = Object.entries(by).sort((a, b) => b[1].amt - a[1].amt).map(([n, b]) => `<div class="fr"><span>${esc(n)}</span><span class="lab">${b.n}回</span><span class="num">${yen(b.amt)}</span></div>`).join('') || '<p class="empty">まだ記録がありません</p>';
  const g = {}; for (const x of [...c.done].sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts)) (g[x.date] = g[x.date] || []).push(x);
  $('#kLog').innerHTML = Object.keys(g).map(d => `<div class="day"><span>${dlabel(d)}</span><span class="num">${yen(g[d].reduce((s, x) => s + x.amt, 0))}</span></div>`
    + g[d].map(x => `<div class="fr"><span>${esc(x.n)}</span><span class="num">${yen(x.amt)}</span><button class="x" data-kx="${esc(x.id)}" aria-label="${esc(x.n)}の記録を取り消す">×</button></div>`).join('')).join('') || '<p class="empty">お手伝いをしたら上のボタンをタップ</p>';
  renderKidSet(); renderKidLink(); renderKidJar(); renderKidCard(); renderKidShop();
  idxFetch('okozukai/index.json', 'ms:idx', () => { if (S.view === 'kid') renderKid(); });
}
function renderKidSet() {
  const pk = S.kpick || '';
  $('#kKids').innerHTML = kids().map(k => `<div class="srow"><button class="avb" data-kpk="${esc(k.id)}" style="--kc:${K_COL[k.col] || K_COL[0]}" aria-expanded="${pk === 'k:' + k.id}" aria-label="${esc(k.n)}のアイコンと色を選ぶ">${k.av}</button><input class="inp" data-kn="${esc(k.id)}" value="${esc(k.n)}" maxlength="10" aria-label="名前"><input class="inp r num" inputmode="numeric" data-kb="${esc(k.id)}" value="${k.base ? k.base.toLocaleString('ja-JP') : ''}" placeholder="基本 0円" aria-label="${esc(k.n)}の基本のおこづかい"><button class="x" data-kd="${esc(k.id)}" aria-label="${esc(k.n)}を削除">×</button></div>`
    + (pk === 'k:' + k.id ? `<div class="pick" role="group" aria-label="${esc(k.n)}のアイコン">${K_AV.map(a => `<button data-kav="${esc(k.id)}" data-v="${a}" aria-pressed="${a === k.av}">${a}</button>`).join('')}</div>
      <div class="pick" role="group" aria-label="${esc(k.n)}の色">${K_COL.map((c, i) => `<button class="cdot" data-kcol="${esc(k.id)}" data-v="${i}" style="--c:${c}" aria-pressed="${i === k.col}" aria-label="色 ${i + 1}"></button>`).join('')}</div>` : '')).join('');
  $('#kCh').innerHTML = chores().map(h => `<div class="srow"><button class="avb em" data-hpk="${esc(h.id)}" aria-expanded="${pk === 'h:' + h.id}" aria-label="${esc(h.n)}の絵を選ぶ">${hEm(h)}</button><input class="inp" data-hn="${esc(h.id)}" value="${esc(h.n)}" maxlength="20" aria-label="お手伝いの名前"><input class="inp r num" inputmode="numeric" data-ha="${esc(h.id)}" value="${h.amt.toLocaleString('ja-JP')}" aria-label="${esc(h.n)}の金額"><button class="x" data-hd="${esc(h.id)}" aria-label="${esc(h.n)}を削除">×</button></div>`
    + (pk === 'h:' + h.id ? `<div class="pick" role="group" aria-label="${esc(h.n)}の絵">${K_EM.map(a => `<button data-hem="${esc(h.id)}" data-v="${a}" aria-pressed="${a === hEm(h)}">${a}</button>`).join('')}</div>` : '')).join('') || '<p class="p">まだありません</p>';
}
const kSave = () => { save(); renderKid(); ksLater(); };
$('#kSel').addEventListener('click', e => { const b = e.target.closest('[data-ks]'); if (b) { S.kid = b.dataset.ks; renderKid(); } });
$('#kDate').addEventListener('change', e => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value) && e.target.value <= today()) { S.kdate = e.target.value; S.km = mk(S.kdate); render(); } });
$('#v-kid').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'kStart' || b.id === 'kGoSet') { const d = $('#kSetG'); d.open = true; d.scrollIntoView({ block: 'start' }); setTimeout(() => $(b.id === 'kStart' ? '#kN' : '#khN').focus(), 300); return; }
  if (b.dataset.kc) {
    const h = chores().find(x => x.id === b.dataset.kc), k = kidOf(S.kid); if (!h || !k) return;
    const x = { id: newId(), kid: k.id, cid: h.id, n: h.n, amt: h.amt, date: S.kdate, ts: Date.now() };
    D.kdone.push(x); kSave();
    toast(k.n + '：' + h.n + ' ' + yen(h.amt) + (S.kdate === today() ? '' : '（' + md(S.kdate) + '）'), () => { x.del = 1; kSave(); });
    return;
  }
  if (b.dataset.kx) { const x = D.kdone.find(y => y.id === b.dataset.kx); if (!x) return; x.del = 1; kSave(); toast('取り消しました', () => { delete x.del; kSave(); }); return; }
  if (b.dataset.kpk || b.dataset.hpk) { const v = b.dataset.kpk ? 'k:' + b.dataset.kpk : 'h:' + b.dataset.hpk; S.kpick = S.kpick === v ? '' : v; renderKidSet(); return; }
  if (b.dataset.kav) { const k = kidOf(b.dataset.kav); if (k) { k.av = b.dataset.v; kSave(); } return; }
  if (b.dataset.kcol) { const k = kidOf(b.dataset.kcol); if (k) { k.col = Number(b.dataset.v); kSave(); } return; }
  if (b.dataset.hem) { const h = chores().find(x => x.id === b.dataset.hem); if (h) { h.em = b.dataset.v; S.kpick = ''; kSave(); } return; }
  if (b.id === 'kAdd') {
    const n = $('#kN').value.trim().slice(0, 10); if (!n) { $('#kN').focus(); return toast('名前を入れてください'); }
    const k = { id: newId(), n, base: digits($('#kB').value), from: mk(today()), av: K_AV[D.kids.length % K_AV.length], col: D.kids.length % K_COL.length };
    D.kids.push(k); if (!D.chores.length) D.chores = K_DEF();
    S.kid = k.id; $('#kN').value = $('#kB').value = ''; kSave(); toast(n + ' を登録しました');
  }
  if (b.id === 'khAdd') {
    const n = $('#khN').value.trim().slice(0, 20), amt = digits($('#khA').value); if (!n || !amt) return toast('お手伝いと金額を入れてください');
    D.chores.push({ id: newId(), n, amt }); $('#khN').value = $('#khA').value = ''; kSave();
  }
  if (b.dataset.kd) { const k = kidOf(b.dataset.kd); if (!k || !confirm(k.n + ' を削除しますか？\nお手伝いの記録も表示されなくなります（家計簿の明細は残ります）')) return; k.del = 1; kSave(); toast('削除しました', () => { delete k.del; kSave(); }); }
  if (b.dataset.hd) { const h = D.chores.find(x => x.id === b.dataset.hd); if (!h) return; h.del = 1; kSave(); toast('「' + h.n + '」を削除しました', () => { delete h.del; kSave(); }); }
});
$('#v-kid').addEventListener('input', e => { const t = e.target; if (t.dataset.kb != null || t.dataset.ha != null || t.id === 'kB' || t.id === 'khA') { const v = digits(t.value); t.value = v ? v.toLocaleString('ja-JP') : ''; } });
$('#v-kid').addEventListener('change', e => {
  const t = e.target, d = t.dataset;
  if (d.kn) { const k = kidOf(d.kn), v = t.value.trim().slice(0, 10); if (k && v) k.n = v; }
  else if (d.kb) { const k = kidOf(d.kb); if (k) { k.base = digits(t.value); if (!k.from || k.from > mk(today())) k.from = mk(today()); } }
  else if (d.hn) { const h = chores().find(x => x.id === d.hn), v = t.value.trim().slice(0, 20); if (h && v) h.n = v; }
  else if (d.ha) { const h = chores().find(x => x.id === d.ha), v = digits(t.value); if (h && v) h.amt = v; }
  else return;
  kSave();
});
function kPay(sv = 0, iv = 0) {
  const k = kidOf(S.kid), m = S.km, c = k && kCalc(k, m); if (!c || c.rest <= 0) return;
  startReal();
  if (!D.set.exp.some(x => x.n === KCAT)) { const i = D.set.exp.findIndex(x => x.n === 'その他'); D.set.exp.splice(i < 0 ? D.set.exp.length : i, 0, { n: KCAT, b: 0 }); }
  const T = today();
  const it = { id: newId(), t: 'e', amt: c.rest, cat: KCAT, date: T, pay: '現金', memo: KCAT + ' ' + k.n + '（' + Number(m.slice(5)) + '月分）', ts: Date.now(), src: 'kid' };
  const p = { id: newId(), kid: k.id, m, amt: c.rest, date: T, iid: it.id, ts: Date.now() };
  const bk = [['s', sv], ['i', iv]].filter(([, v]) => v > 0).map(([jar, v]) => ({ id: newId(), kid: k.id, jar, amt: v, date: T, ts: Date.now(), pid: p.id, memo: Number(m.slice(5)) + '月のおこづかいから' }));
  D.items.push(it); D.kpay.push(p); D.kbank.push(...bk); kSave();
  toast(k.n + ' に ' + yen(c.rest) + ' 支払い、家計簿に記録しました' + (bk.length ? '（びんにも記録）' : ''), () => { removeIds([it.id]); p.del = 1; for (const x of bk) x.del = 1; kSave(); });
}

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

// ---------- がんばりカード（テストに向けた取り組みを、おうちの人がカードで認める） ----------
// 点数ではなく取り組み方を認める。CARD_N 枚たまるごとに CARD_Y 円を、その枚数に届いた月のおこづかいに足す
const CARD_N = 5, CARD_Y = 500;
const CARD_R = { prep: ['📝', 'テストに向けて準備した', 'テストに むけて じゅんびした'], fix: ['🔍', '間違いを見直して直した', 'まちがいを みなおして なおした'], grow: ['🆙', '前よりできるようになった', 'まえより できるように なった'], try: ['💪', '最後まであきらめなかった', 'さいごまで あきらめなかった'], hard: ['🧗', '苦手に挑戦した', 'にがてに ちょうせんした'] };
function cardCalc(kid, cards, m) {
  const all = cards.filter(x => !x.del && x.kid === kid && /^\d{4}-\d{2}-\d{2}$/.test(x.date)).sort((a, b) => a.date.localeCompare(b.date) || (a.ts || 0) - (b.ts || 0));
  const n0 = all.filter(x => x.date < m + '-01').length, n1 = all.filter(x => x.date.slice(0, 7) <= m).length;
  return { all, n: n1, bonus: (Math.floor(n1 / CARD_N) - Math.floor(n0 / CARD_N)) * CARD_Y, inM: all.filter(x => x.date.slice(0, 7) === m) };
}
// ---------- まなび：3つのびん（ためる・ふやす）とおみせ（保護者の操作） ----------
// お金は全部現金で渡し、「ためる」「ふやす」に入れた分をここに記録する（記録だけ）。利息と株価の増減はアプリが毎月計算する。
const msPayOk = pid => { const ids = new Set(D.items.map(i => i.id)); return D.kpay.some(p => p.id === pid && !p.del && ids.has(p.iid)); };
const GOAL_EM = ['🎁', '🎮', '🧸', '📚', '⚽', '🚲', '🎨', '🎧', '👟', '🎒', '🍰', '🐶'];
const RATES = [0, 1, 2, 3, 5, 10];
function renderKidJar() {
  const el = $('#kJarW'), k = kidOf(S.kid); el.hidden = !k; if (!k) return;
  if (el.contains(document.activeElement) && document.activeElement.matches('input,select')) return;
  const J = jarCalc(k, D.kbank, IDX.m, msPayOk), cm = mk(today()), r = rateFor(k, cm), g = k.goal || {};
  const es = [...J.es].sort((a, b) => b.date.localeCompare(a.date) || (b.ts || 0) - (a.ts || 0)).slice(0, 8);
  const keep = { amt: $('#jAmt') ? $('#jAmt').value : '', memo: $('#jMemo') ? $('#jMemo').value : '', jar: $('#jJar') ? $('#jJar').value : 's', dir: $('#jDir') ? $('#jDir').value : '1', open: $('#jSetG') ? $('#jSetG').open : false };
  el.innerHTML = `<h2>${k.av} ${esc(k.n)}のびん（ためる・ふやす）</h2>
    <div class="eq"><span>${K_PIG} ためる（利息 ${r ? '月' + r + '%' : 'なし'}）</span><span class="num">${yen(J.s)}</span><span>📈 ふやす（入れた額 ${yen(J.put)}）</span><span class="num ${J.i > J.put ? 'good' : J.i < J.put ? 'exp' : ''}">${yen(J.i)}</span>${g.amt ? `<span>🎯 目標：${esc(g.em || '🎁')} ${esc(g.n || '')}</span><span class="num">${yen(g.amt)}</span>` : ''}</div>
    <p class="p">つかう分は現金で渡し、ためる・ふやすに入れた分をここに記録します（お金はおうちで保管）。利息と、ふやすびんの増減（${esc(IDX.label)}の月平均の変化${/日経/.test(IDX.label) ? '。出典：日本経済新聞社、FRED 経由' : ''}）は、アプリが毎月計算します。</p>
    <span class="flab">びんに入れる・出す</span>
    <div class="jrow"><select class="inp" id="jJar" aria-label="びん"><option value="s">ためる（貯金箱）</option><option value="i">ふやす（株）</option></select><select class="inp" id="jDir" aria-label="入れる・出す"><option value="1">入れた</option><option value="-1">出した</option></select><input class="inp r" id="jAmt" inputmode="numeric" placeholder="金額" aria-label="金額"><button class="btn sm red" id="jAdd">記録</button></div>
    <input class="inp" id="jMemo" maxlength="20" placeholder="メモ（例：お年玉）" aria-label="メモ" style="margin-top:8px">
    ${es.length ? '<div class="jlist">' + es.map(x => `<div class="fr"><span>${x.jar === 'i' ? '📈' : K_PIG} ${esc(x.memo || (x.amt > 0 ? '入れた' : '出した'))}<small>${md(x.date)}${x.pid ? ' · 支払いと一緒に記録' : ''}</small></span><span class="num">${x.amt > 0 ? '+' : ''}${yen(x.amt)}</span>${x.pid ? '<span></span>' : `<button class="x" data-jx="${esc(x.id)}" aria-label="この記録を消す">×</button>`}</div>`).join('') + '</div>' : ''}
    <details class="jset" id="jSetG"${keep.open ? ' open' : ''}><summary>目標と利息の設定</summary>
      <label class="flab" for="jGn">目標（ほしいもの）</label>
      <div class="jrow2"><button class="avb em" id="jGe" aria-expanded="${S.kpick === 'g'}" aria-label="目標の絵を選ぶ">${g.em || '🎁'}</button><input class="inp" id="jGn" maxlength="12" value="${esc(g.n || '')}" placeholder="例：ゲーム"><input class="inp r" id="jGa" inputmode="numeric" value="${g.amt ? Number(g.amt).toLocaleString('ja-JP') : ''}" placeholder="金額"></div>
      ${S.kpick === 'g' ? `<div class="pick">${GOAL_EM.map(a => `<button data-gem="${a}" aria-pressed="${a === (g.em || '🎁')}">${a}</button>`).join('')}</div>` : ''}
      <label class="flab" for="jRate">ためるびんの利息（1か月あたり）</label>
      <select class="inp" id="jRate">${RATES.map(v => `<option value="${v}"${v === r ? ' selected' : ''}>${v ? '月 ' + v + '%' : 'なし'}</option>`).join('')}</select>
      <p class="p">本物の銀行（年0.数%）よりずっと高くして、増えるのを実感させるのがおすすめです（例：月5%）。変更は今月の利息から反映されます。</p>
    </details>`;
  $('#jJar').value = keep.jar; $('#jDir').value = keep.dir; $('#jAmt').value = keep.amt; $('#jMemo').value = keep.memo;
}
function renderKidCard() {
  const el = $('#kCardW'), k = kidOf(S.kid); el.hidden = !k; if (!k) return;
  if (el.contains(document.activeElement) && document.activeElement.matches('input')) return;
  const C = cardCalc(k.id, D.kcard, mk(today())), have = C.n % CARD_N || (C.n ? CARD_N : 0), r = S.kcr || 'prep';
  const es = [...C.all].reverse().slice(0, 6);
  el.innerHTML = `<h2>🃏 がんばりカード（テスト）<small class="num">${have} / ${CARD_N}</small></h2>
    <p class="p">点数ではなく、テストに向けた取り組み方を認めてカードを渡します。${CARD_N}枚たまるごとに ${yen(CARD_Y)} が、その月のおこづかいに足されます（${have === CARD_N ? `${CARD_N}枚たまりました。次のカードから新しく数えます` : `あと ${CARD_N - have} 枚`}）。</p>
    <div class="crs">${Object.entries(CARD_R).map(([key, v]) => `<button data-kcr="${key}" aria-pressed="${key === r}">${v[0]} ${v[1]}</button>`).join('')}</div>
    <input class="inp" id="kcM" maxlength="40" placeholder="ひとこと（ひらがなで）" aria-label="ひとこと">
    <div class="brow" style="margin:8px 0 0"><button class="btn red" id="kcGo" style="flex:1">${esc(k.n)} にカードを渡す</button></div>
    ${es.length ? '<div class="jlist">' + es.map(x => `<div class="fr"><span>${(CARD_R[x.r] || CARD_R.try)[0]} ${(CARD_R[x.r] || CARD_R.try)[1]}<small>${md(x.date)}${x.memo ? ' · ' + esc(x.memo) : ''}</small></span><span></span><button class="x" data-kcx="${esc(x.id)}" aria-label="このカードを消す">×</button></div>`).join('') + '</div>' : ''}`;
}
$('#v-kid').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const k = kidOf(S.kid); if (!k) return;
  if (b.dataset.kcr) { S.kcr = b.dataset.kcr; for (const x of $('#kCardW').querySelectorAll('[data-kcr]')) x.setAttribute('aria-pressed', x === b); return; }
  if (b.id === 'kcGo') {
    const x = { id: newId(), kid: k.id, r: S.kcr || 'prep', memo: $('#kcM').value.trim().slice(0, 40), date: today(), ts: Date.now() };
    D.kcard.push(x); $('#kcM').value = ''; kSave();
    const n = cardCalc(k.id, D.kcard, mk(today())).n;
    toast(k.n + ' にがんばりカードを渡しました' + (n % CARD_N === 0 ? `（${CARD_N}枚たまったので ${yen(CARD_Y)} を足しました）` : `（あと ${CARD_N - n % CARD_N} 枚で ${yen(CARD_Y)}）`), () => { x.del = 1; kSave(); }); return;
  }
  if (b.dataset.kcx) { const x = D.kcard.find(y => y.id === b.dataset.kcx); if (!x || !confirm('このカードを消しますか？（ボーナスの計算も変わります）')) return; x.del = 1; kSave(); toast('消しました', () => { delete x.del; kSave(); }); }
});
function renderKidShop() {
  const el = $('#kShopW'), k = kidOf(S.kid); el.hidden = !k; if (!k) return;
  const m = S.km, C = shopCalc(k.id, D.kshop, m), es = [...C.es].sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts);
  el.innerHTML = `<h2>おみせ（${Number(m.slice(5))}月）${C.wait ? `<small class="exp">確認待ち ${C.wait}</small>` : ''}</h2>
    ${es.length ? `<div class="eq"><span>売上</span><span class="num">${yen(C.sale)}</span><span>材料費</span><span class="num">${C.cost ? '−' : ''}${yen(C.cost)}</span><span class="tot">もうけ</span><span class="num tot">${yen(C.prof)}</span></div>
      <div class="jlist">${es.map(x => `<div class="fr"><span>${x.t === 'sale' ? '💴 売上' : '🛒 材料費'}：${esc(x.n)}<small>${md(x.date)}${x.ok ? ' · 確認済み' : ''}</small></span><span class="num">${x.t === 'sale' ? '+' : '−'}${yen(x.amt)}</span><span class="nw">${x.ok ? '' : `<button class="btn sm red" data-qok="${esc(x.id)}">確認</button>`}<button class="x" data-qx="${esc(x.id)}" aria-label="この記録を消す">×</button></span></div>`).join('')}</div>`
      : '<p class="p">こどもがタブレットの「おみせ」で、売れたもの（売上）と買った材料（材料費）を記録します。ここで「確認」すると、こどもの画面の「もうけ」の計算に入ります。</p>'}`;
}
function kPaySplit(k, m, c) {
  const pl = live(D.kplan).find(x => x.id === k.id + ':' + m), ps = pl ? Math.min(pl.s || 0, c.rest) : 0, pi = pl ? Math.min(pl.i || 0, c.rest - ps) : 0;
  return `<div class="ksplit"><b>${yen(c.rest)} の分け方</b>${pl ? '<small>こどもが決めた分け方です</small>' : '<small>こどもと相談して決めます</small>'}
    <div class="jrow3"><label><span>${K_PIG} ためる</span><input class="inp r num" id="kpS" inputmode="numeric" value="${ps ? ps.toLocaleString('ja-JP') : ''}" placeholder="0"></label><label><span>📈 ふやす</span><input class="inp r num" id="kpI" inputmode="numeric" value="${pi ? pi.toLocaleString('ja-JP') : ''}" placeholder="0"></label></div>
    <p class="p" id="kpU" data-rest="${c.rest}">🛒 つかう（現金で渡す）：${yen(c.rest - ps - pi)}</p>
    <div class="brow" style="margin-bottom:0"><button class="btn red" id="kPayGo" style="flex:1">支払う</button><button class="btn" id="kPayX">やめる</button></div>
    <p class="p">家計簿には ${yen(c.rest)} 全額が「おこづかい」の支出として記録されます。</p></div>`;
}
$('#v-kid').addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'kpS' || t.id === 'kpI' || t.id === 'jAmt' || t.id === 'jGa') { const v = digits(t.value); t.value = v ? v.toLocaleString('ja-JP') : ''; }
  if (t.id === 'kpS' || t.id === 'kpI') { const u = $('#kpU'), rest = Number(u.dataset.rest), left = rest - digits($('#kpS').value) - digits($('#kpI').value); u.textContent = '🛒 つかう（現金で渡す）：' + yen(left); u.classList.toggle('exp', left < 0); }
});
// 入力中に作り直さないよう、目標・利息の変更は保存だけ（表示は次に開いたときに更新）
$('#v-kid').addEventListener('change', e => {
  const t = e.target, k = kidOf(S.kid); if (!k) return;
  if (t.id === 'jGn' || t.id === 'jGa') { const n = $('#jGn').value.trim().slice(0, 12), amt = digits($('#jGa').value); k.goal = amt || n ? { n, amt, em: (k.goal && k.goal.em) || '🎁' } : null; save(); ksLater(); }
  if (t.id === 'jRate') { const cm = mk(today()), r = Number(t.value) || 0; k.rh = (Array.isArray(k.rh) ? k.rh : []).filter(x => x.m !== cm).concat({ m: cm, r }); save(); ksLater(); toast(r ? '利息を月 ' + r + '% にしました' : '利息をなしにしました'); }
});
$('#v-kid').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const k = kidOf(S.kid); if (!k) return;
  if (b.id === 'kPay') { S.kps = true; renderKid(); setTimeout(() => { const el = $('#kpS'); if (el) el.scrollIntoView({ block: 'center' }); }, 50); return; }
  if (b.id === 'kPayX') { S.kps = false; renderKid(); return; }
  if (b.id === 'kPayGo') { const s = digits($('#kpS').value), i = digits($('#kpI').value), c = kCalc(k, S.km); if (s + i > c.rest) return toast('ためる・ふやすの合計が、支払う金額より多いです'); S.kps = false; kPay(s, i); return; }
  if (b.id === 'jAdd') {
    const amt = digits($('#jAmt').value), jar = $('#jJar').value === 'i' ? 'i' : 's', dir = $('#jDir').value === '-1' ? -1 : 1; if (!amt) { $('#jAmt').focus(); return toast('金額を入れてください'); }
    const J = jarCalc(k, D.kbank, IDX.m, msPayOk), bal = jar === 'i' ? J.i : J.s;
    if (dir < 0 && amt > bal) return toast('びんにあるお金（' + yen(bal) + '）より多くは出せません');
    const x = { id: newId(), kid: k.id, jar, amt: dir * amt, date: today(), ts: Date.now(), memo: $('#jMemo').value.trim().slice(0, 20) };
    D.kbank.push(x); $('#jAmt').value = ''; $('#jMemo').value = ''; kSave();
    toast((jar === 'i' ? 'ふやす' : 'ためる') + 'びんに ' + yen(amt) + (dir > 0 ? ' 入れました' : ' 出しました'), () => { x.del = 1; kSave(); }); return;
  }
  if (b.dataset.jx) { const x = D.kbank.find(y => y.id === b.dataset.jx); if (!x || !confirm('この記録を消しますか？')) return; x.del = 1; kSave(); toast('消しました', () => { delete x.del; kSave(); }); return; }
  if (b.id === 'jGe') { S.kpick = S.kpick === 'g' ? '' : 'g'; renderKidJar(); return; }
  if (b.dataset.gem) { k.goal = { n: (k.goal && k.goal.n) || '', amt: (k.goal && k.goal.amt) || 0, em: b.dataset.gem }; S.kpick = ''; kSave(); return; }
  if (b.dataset.qok) { const x = D.kshop.find(y => y.id === b.dataset.qok); if (x) { x.ok = true; kSave(); } return; }
  if (b.dataset.qx) { const x = D.kshop.find(y => y.id === b.dataset.qx); if (!x || !confirm('このおみせの記録を消しますか？')) return; x.del = 1; kSave(); toast('消しました', () => { delete x.del; kSave(); }); }
});

// ---------- こども用タブレット（おこづかいアプリ）とつなぐ ----------
// Money Scope が家計簿とは別の「こども用の共有」を作り、タブレットを招待する。鍵が別なので、タブレットに家計簿の中身は渡らない。
// 送る：こども・お手伝い・記録・支払い（設定・支払い・取り消しは Money Scope だけで行う）。受け取る：お手伝いの記録（d:）だけ。
// D.kroom（鍵）は家族の Money Scope どうしで共有する。D._ks（どこまで同期したか）は端末ごとで共有しない。
const KS_INFO = 'okozukai-sync-v1';
const KS = { key: null, keyFor: '', ticking: false, err: '', last: 0, members: [], invite: null, timer: null };
async function ksKey(c) {
  if (KS.key && KS.keyFor === c.sec) return KS.key;
  const base = await crypto.subtle.importKey('raw', d64(c.sec), 'HKDF', false, ['deriveKey']);
  KS.key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode(KS_INFO) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  KS.keyFor = c.sec; return KS.key;
}
async function ksSeal(c, obj) {
  let b = new TextEncoder().encode(JSON.stringify(obj)), z = 'p';
  if (self.CompressionStream) { b = await zip(b, new CompressionStream('gzip')); z = 'z'; }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(c.room) }, await ksKey(c), b);
  return z + '.' + u64(iv) + '.' + u64(new Uint8Array(ct));
}
async function ksUnseal(c, s) {
  const [z, iv, ct] = String(s).split('.');
  let b = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: d64(iv), additionalData: new TextEncoder().encode(c.room) }, await ksKey(c), d64(ct)));
  if (z === 'z') b = await zip(b, new DecompressionStream('gzip'));
  return JSON.parse(new TextDecoder().decode(b));
}
async function ksApi(c, act, body, method) {
  const m = method || (body ? 'POST' : 'GET');
  const r = await fetch(SYNC_URL + '/v1/r/' + c.room + '/' + act + (m === 'GET' && body ? '?' + new URLSearchParams(body) : ''), {
    method: m, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
    headers: { authorization: 'Bearer ' + c.tk, ...(m !== 'GET' ? { 'content-type': 'application/json' } : {}) },
    body: m !== 'GET' ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.e || 'http'); e.code = j.e; e.status = r.status; throw e; }
  return j;
}
// タブレットに見せる内容。家計簿の明細を消した支払いは「取り消し」として送る
function ksUnits() {
  const u = {}, ids = new Set(D.items.map(i => i.id));
  for (const x of D.kids) u['k:' + x.id] = x;
  for (const x of D.chores) u['c:' + x.id] = x;
  for (const x of D.kdone) u['d:' + x.id] = x;
  for (const x of D.kpay) u['p:' + x.id] = ids.has(x.iid) || x.del ? x : { ...x, del: 1 };
  for (const x of D.kbank) u['b:' + x.id] = x;
  for (const x of D.kshop) u['s:' + x.id] = x;
  for (const x of D.kplan) u['l:' + x.id] = x;
  for (const x of D.kcard) u['g:' + x.id] = x;
  return u;
}
function ksState() {
  const c = D && D.kroom; if (!c) return null;
  if (!D._ks || D._ks.room !== c.room) D._ks = { room: c.room, seq: 0, h: {}, t: {}, q: [] };
  return D._ks;
}
// おこづかいアプリから受け取る。タブレット（こどもアカウント）が送るのは d:・s:・l: だけ。
// 親の iPhone の管理アカウントは、こども・お手伝い・支払い・びん・カード・おみせの確認も送ってくる
const ksD = v => /^\d{4}-\d{2}-\d{2}$/.test(v), ksN = (v, a, b) => Math.max(a, Math.min(b, Math.round(Number(v) || 0)));
const ksKid = v => ({ ...v, n: String(v.n || '').slice(0, 10), base: ksN(v.base, 0, 1e5), from: /^\d{4}-\d{2}$/.test(v.from) ? v.from : mk(today()), av: String(v.av || '').slice(0, 8) || undefined, col: v.col == null ? undefined : ksN(v.col, 0, 99),
  goal: v.goal && typeof v.goal === 'object' ? { n: String(v.goal.n || '').slice(0, 12), amt: ksN(v.goal.amt, 0, 1e7), em: String(v.goal.em || '🎁').slice(0, 8) } : null,
  rh: Array.isArray(v.rh) ? v.rh.filter(e => e && /^\d{4}-\d{2}$/.test(e.m)).slice(-60).map(e => ({ m: e.m, r: ksN(e.r, 0, 100) })) : undefined });
// 管理アカウントが支払ったとき：家計簿の明細はこちらで作る。id を支払いから決めるので、夫婦の2台で同時に作っても1件になる
function ksPayItem(v) {
  const k = D.kids.find(x => x.id === v.kid), iid = v.iid || 'kp-' + v.id;
  if (v.del) { removeIds([iid]); return { ...v, iid }; }
  // Money Scope で支払った分（iid あり）の明細が消えていたら、支払いも取り消し扱い（作り直さない）
  if (v.iid && !D.items.some(i => i.id === iid)) return { ...v, del: 1 };
  if (!D.items.some(i => i.id === iid)) {
    if (!D.set.exp.some(x => x.n === KCAT)) { const i = D.set.exp.findIndex(x => x.n === 'その他'); D.set.exp.splice(i < 0 ? D.set.exp.length : i, 0, { n: KCAT, b: 0 }); }
    D.items.push({ id: iid, t: 'e', amt: v.amt, cat: KCAT, date: v.date, pay: '現金', memo: KCAT + ' ' + (k ? k.n : '') + '（' + Number(v.m.slice(5)) + '月分）', ts: v.ts || Date.now(), src: 'kid' });
  }
  return { ...v, iid };
}
function ksApply(s, k, v, t, gone) {
  const p = k.split(':')[0], id = k.slice(p.length + 1); let arr;
  if (!v || typeof v !== 'object' || !id) return 0;
  const lt = s.t[k] || 0, h0 = fnv(JSON.stringify(v));
  if (lt > t || (lt === t && (s.h[k] || '') >= h0)) return 0;
  if (p === 'd') { if (!ksD(v.date)) return 0; v = { ...v, id, amt: ksN(v.amt, 0, 1e5) }; arr = D.kdone; }
  else if (p === 's') { if (!ksD(v.date)) return 0; v = { ...v, id, t: v.t === 'cost' ? 'cost' : 'sale', n: String(v.n || '').slice(0, 20), amt: ksN(v.amt, 0, 99999), ok: !!v.ok }; arr = D.kshop; }
  else if (p === 'l') { if (!/^\d{4}-\d{2}$/.test(v.m)) return 0; v = { ...v, id, s: ksN(v.s, 0, 1e6), i: ksN(v.i, 0, 1e6) }; arr = D.kplan; }
  else if (p === 'k') { v = { ...ksKid(v), id }; arr = D.kids; }
  else if (p === 'c') { v = { ...v, id, n: String(v.n || '').slice(0, 20), amt: ksN(v.amt, 0, 1e5), em: v.em ? String(v.em).slice(0, 8) : undefined }; arr = D.chores; }
  else if (p === 'b') { if (!ksD(v.date)) return 0; v = { ...v, id, jar: v.jar === 'i' ? 'i' : 's', amt: ksN(v.amt, -1e7, 1e7), memo: String(v.memo || '').slice(0, 20) }; arr = D.kbank; }
  else if (p === 'g') { if (!ksD(v.date)) return 0; v = { ...v, id, r: CARD_R[v.r] ? v.r : 'try', memo: String(v.memo || '').slice(0, 40) }; arr = D.kcard; }
  else if (p === 'p') { if (!/^\d{4}-\d{2}$/.test(v.m) || !ksD(v.date)) return 0; v = ksPayItem({ ...v, id, amt: ksN(v.amt, 0, 1e7) }); arr = D.kpay; }
  else return 0;
  const j = arr.findIndex(x => x.id === id); if (j >= 0) arr[j] = v; else arr.push(v);
  s.t[k] = t; s.h[k] = h0; gone.add(k); return 1;
}
function ksCollect(s) {
  const u = ksUnits(), now = Date.now(); let n = 0;
  for (const k in u) { const h = fnv(JSON.stringify(u[k])); if (s.h[k] !== h) { s.h[k] = h; s.q = s.q.filter(o => o.k !== k); s.q.push({ k, v: u[k], t: now }); s.t[k] = now; n++; } }
  return n;
}
async function ksTick(force) {
  const c = D && D.kroom; if (!c || KS.ticking || (document.hidden && !force)) return;
  const s = ksState(); KS.ticking = true; let n = 0;
  try {
    const gone = new Set(); let more = true, r;
    while (more) {
      r = await ksApi(c, 'pull', { after: s.seq }, 'GET');
      if (r.snap) { const o = await ksUnseal(c, r.snap.ct); for (const k in o.t) n += ksApply(s, k, o.u[k], o.t[k], gone); s.seq = r.snap.seq; }
      for (const op of r.ops) { const o = await ksUnseal(c, op.ct); if (o.d !== c.id) for (const x of o.ops) n += ksApply(s, x.k, x.v, x.t, gone); s.seq = op.seq; }
      more = r.ops.length >= 200;
    }
    if (gone.size) s.q = s.q.filter(o => !gone.has(o.k));
    KS.members = await Promise.all(r.members.filter(m => m.id !== c.id).map(async m => ({ ...m, name: await ksUnseal(c, m.nm).catch(() => '（名前を読めません）') })));
    ksCollect(s);
    while (s.q.length) { const batch = s.q.slice(0, 300); await ksApi(c, 'push', { ct: await ksSeal(c, { d: c.id, ops: batch }) }); const sent = new Set(batch); s.q = s.q.filter(o => !sent.has(o)); }
    if (r.head - r.since > 300 && s.seq === r.head) { const ct = await ksSeal(c, { u: ksUnits(), t: s.t }); if (ct.length < 1.9e6) await ksApi(c, 'snap', { seq: s.seq, ct }, 'PUT').catch(() => {}); }
    KS.err = ''; KS.last = Date.now();
  } catch (e) {
    if (e.status === 401) { D.kroom = null; delete D._ks; LS.del('okz:admin'); KS.members = []; n++; toast('こども用タブレットとのつながりが終わりました'); }
    else KS.err = navigator.onLine === false ? 'offline' : 'error';
  } finally {
    KS.ticking = false; save();
    if (S.view === 'kid') { if (n) renderKid(); else renderKidLink(); }
    else if (n && S.view === 'home') render();
  }
}
const kAgo = t => { const m = Math.round((Date.now() - t) / 60e3); return m < 2 ? '今' : m < 60 ? m + '分前' : m < 1440 ? Math.round(m / 60) + '時間前' : Math.round(m / 1440) + '日前'; };
const ksLater = () => { clearTimeout(KS.timer); KS.timer = setTimeout(() => ksTick(true), 800); };
setInterval(() => ksTick(), 12e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden && D) ksTick(true); });
async function ksCreate() {
  const c = { room: rnd(16), sec: rnd(32), tk: rnd(32), id: rnd(9) };
  await ksApi(c, 'create', { tk: c.tk, id: c.id, nm: await ksSeal(c, 'Money Scope') });
  const s = { room: c.room, seq: 0, h: {}, t: {}, q: [] }, u = ksUnits(), now = Date.now();
  for (const k in u) { s.h[k] = fnv(JSON.stringify(u[k])); s.t[k] = now; }
  await ksApi(c, 'snap', { seq: 0, ct: await ksSeal(c, { u, t: s.t }) }, 'PUT');
  D.kroom = c; D._ks = s; save();
}
// おこづかいアプリ（同じサイトの okozukai/）を管理アカウントで開く。こども用の共有の鍵を渡すので、招待コードは要らない
// 鍵は家計簿の鍵とは別。この端末の中（localStorage）だけで受け渡す
async function kOpenApp(b) {
  b.disabled = true;
  try {
    if (!D.kroom) await ksCreate();
    await ksTick(true).catch(() => {});
    const c = D.kroom; if (!c) throw new Error('room');
    LS.set('okz:admin', JSON.stringify({ room: c.room, sec: c.sec, tk: c.tk, id: c.id, at: Date.now() }));
    await flush();
    location.href = 'okozukai/?adm=1';
  } catch (_) { b.disabled = false; toast('おこづかいアプリを開けませんでした（通信を確認してください）'); }
}
$('#kOpenApp').addEventListener('click', e => kOpenApp(e.currentTarget));
// かんたんコード（8文字）：Amazon Kids の中など、長い招待コードを貼り付けられないタブレット用。
// コードから決まる一時的な共有スペースに、招待コードを暗号化して置く。タブレットが受け取ったらそのスペースは消える。
// コードを当てられても、Money Scope で「許可」を押さない限りつながらない
const PAIR_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const pairNew = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), v => PAIR_ABC[v & 31]).join('').replace(/^(.{4})/, '$1-');
async function pairKeys(code) {
  const n = String(code).toUpperCase().replace(/[^A-Z0-9]/g, ''), h = async l => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(l + n)));
  return { room: u64((await h('okz-pair-room:')).subarray(0, 16)), tk: u64(await h('okz-pair-tk:')), sec: u64(await h('okz-pair-key:')), id: 'pair' };
}
async function ksInvite() {
  const c = D.kroom, inv = rnd(32), code = 'OK1-' + c.room + c.sec + inv; await ksApi(c, 'invite', { inv });
  if (KS.invite && KS.invite.pk) ksApi(KS.invite.pk, 'leave', {}).catch(() => {});
  let short = '', pk = null;
  try { short = pairNew(); pk = await pairKeys(short); await ksApi(pk, 'create', { tk: pk.tk, id: 'pair', nm: await ksSeal(pk, 'pair') }); await ksApi(pk, 'snap', { seq: 0, ct: await ksSeal(pk, { code }) }, 'PUT'); }
  catch (_) { short = ''; pk = null; }
  KS.invite = { code, short, pk, exp: Date.now() + 24 * 3600e3 };
}
function renderKidLink() {
  const g = $('#kTabG'), box = $('#kTab'); if (!g) return;
  g.hidden = !SYNC_ON; if (!SYNC_ON) return;
  const c = D.kroom, pend = KS.members.filter(m => m.st === 'pending'), ok = KS.members.filter(m => m.st === 'ok');
  $('#kTabS').textContent = !c ? '' : pend.length ? '許可待ち ' + pend.length : ok.length ? ok.length + '台とつながっています' : 'タブレット待ち';
  if (pend.length) g.open = true;
  if (box.contains(document.activeElement) && document.activeElement.matches('input,textarea')) return;
  if (!c) {
    box.innerHTML = `<p class="p">こどもが使うタブレットに「おこづかい」アプリを置くと、こどもはお手伝いをタップして記録し、今月のおこづかいを見られます。</p>
      <p class="p">こども・お手伝い・金額の設定、支払い、記録の取り消しは、この Money Scope だけで行います。タブレットに家計簿の中身は送りません。</p>
      <div class="brow"><button class="btn red" id="ksStart">タブレットを招待</button></div>`;
    return;
  }
  const st = KS.err === 'offline' ? 'オフライン（つながったら同期します）' : KS.err ? '同期できませんでした（あとでもう一度試します）' : KS.last ? '同期済み ' + new Date(KS.last).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }) : '同期中…';
  box.innerHTML = `<p class="p ${KS.err ? 'exp' : ''}">${st}</p>
    <div>${KS.members.map(m => `<div class="fr"><span>${esc(m.name)}${m.st === 'pending' ? '<small class="exp">つなぐのを希望しています</small>' : `<small>最終 ${kAgo(m.seen)}</small>`}</span><span></span><span class="nw">${m.st === 'pending' ? `<button class="btn sm red" data-kok="${esc(m.id)}">許可</button> <button class="btn sm" data-krm="${esc(m.id)}">断る</button>` : `<button class="btn sm" data-krm="${esc(m.id)}">外す</button>`}</span></div>`).join('') || '<p class="p">まだタブレットはつながっていません。</p>'}</div>
    ${KS.invite && KS.invite.exp > Date.now() ? `${KS.invite.short ? `<span class="flab">かんたんコード（24時間有効・1回だけ）</span><div class="kpair num">${KS.invite.short}</div><p class="p">タブレットで打ちこみます（Amazon Kids の中など、貼り付けができないとき用）。</p>` : ''}<label class="flab" for="ksInv">招待コード（24時間有効・1回だけ使えます）</label><textarea class="inp" id="ksInv" rows="3" readonly>${KS.invite.code}</textarea>
      <div class="brow"><button class="btn sm" id="ksCopy">コピー</button>${navigator.share ? '<button class="btn sm" id="ksShare">送る</button>' : ''}</div>
      <p class="p">タブレットで「おこづかい」アプリの設定を開き、かんたんコードを打ちこむか招待コードを貼り付けて「つなぐ」を押します。このあと、ここに出る「許可」を押してください。</p>`
      : '<div class="brow"><button class="btn" id="ksInvite">タブレットを招待</button></div>'}
    <div class="brow"><button class="btn sm dan" id="ksStop">タブレットとつなぐのをやめる</button></div>`;
}
$('#kTab').addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t || t.disabled) return;
  t.disabled = true;
  try {
    if (t.id === 'ksStart') { await ksCreate(); await ksInvite(); toast(KS.invite.short ? 'かんたんコードを出しました。タブレットで打ちこんでください' : '招待コードを出しました。タブレットに送ってください'); }
    if (t.id === 'ksInvite') await ksInvite();
    if (t.id === 'ksCopy') { try { await navigator.clipboard.writeText(KS.invite.code); toast('コピーしました'); } catch (_) { $('#ksInv').select(); toast('長押ししてコピーしてください'); } }
    if (t.id === 'ksShare') await navigator.share({ text: 'おこづかいアプリの招待コード（タブレットの「おこづかい」アプリの設定に貼り付けてください）\n' + KS.invite.code }).catch(() => {});
    if (t.dataset.kok) { await ksApi(D.kroom, 'approve', { id: t.dataset.kok }); toast('許可しました'); await ksTick(true); }
    if (t.dataset.krm) {
      const m = KS.members.find(x => x.id === t.dataset.krm);
      if (confirm((m ? m.name : 'このタブレット') + (m && m.st === 'pending' ? ' を断りますか？' : ' のつながりを外しますか？\nタブレットのこれまでの記録は Money Scope に残ります。'))) { await ksApi(D.kroom, 'remove', { id: t.dataset.krm }); await ksTick(true); }
    }
    if (t.id === 'ksStop' && confirm('こども用タブレットとつなぐのをやめますか？\nつながっているタブレットはすべて外れます。これまでの記録は Money Scope に残ります。')) {
      const c = D.kroom; await ksTick(true);
      for (const m of KS.members) await ksApi(c, 'remove', { id: m.id }).catch(() => {});
      await ksApi(c, 'leave', {}).catch(() => {});
      D.kroom = null; delete D._ks; LS.del('okz:admin'); KS.members = []; KS.invite = null; save(); toast('タブレットとつなぐのをやめました');
    }
  } catch (_) { toast('通信できませんでした。あとでもう一度お試しください'); }
  t.disabled = false; renderKidLink();
});

// 下へスクロールしている間は ＋ を隠す（少しでも上へ戻すと出る）。明細の金額などに重ならないように
{ let y0 = scrollY; const fab = $('#fab');
  addEventListener('scroll', () => { const y = scrollY, d = y - y0; if (Math.abs(d) < 6) return; fab.classList.toggle('away', d > 0 && y > 120); y0 = y; }, { passive: true }); }

// ---------- 起動 ----------
let PERSIST = false, lastDay = today();
function start() {
  S.cur = periodOf(today()); S.sample = !D.items.length;
  $('#wCat').innerHTML = catOpts('e');
  const n = applyFixed(); render(); if (n) toast('固定費を' + n + '件、自動で記録しました');
  if (!D.onboarded && !D.items.length && !D.fixed.length && !D.set.income && !D._sync) openGuide();
  updateMarket(); syTick(); idxLoad('ms:idx');
}
setInterval(() => { if (D && today() !== lastDay) { lastDay = today(); applyFixed(); render(); } }, 60e3);
(async () => { try { if (navigator.storage && navigator.storage.persist) PERSIST = await navigator.storage.persisted() || await navigator.storage.persist(); } catch (_) {} })();
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  // 新しいバージョンに入れかわったらお知らせ（押すと読みこみ直す）。開きっぱなしでも1時間ごとに確かめる
  const hadSW = !!navigator.serviceWorker.controller; let swDone = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadSW || swDone) return; swDone = true;
    toast('新しいバージョンになりました', () => Promise.resolve(flush()).then(() => location.reload()), '読みこむ');
  });
  navigator.serviceWorker.register('sw.js').then(r => { setInterval(() => r.update().catch(() => {}), 3600e3); }).catch(() => {});
}
if (LS.get('ms:enc')) { document.body.classList.add('locked'); showLock('unlock'); }
else {
  let d = null; try { d = JSON.parse(LS.get('ms:data') || 'null'); } catch (_) {}
  D = normalize(d || loadV1());
  start();
}
}
