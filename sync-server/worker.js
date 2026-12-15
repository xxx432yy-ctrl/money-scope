// Money Scope 共有サーバー（Cloudflare Workers + Durable Objects）
//
// このサーバーが扱うのは、iPhoneの中で暗号化されたデータだけです。
// 暗号の鍵は招待コードの中にしかなく、サーバーには送られません。
// そのため、サーバーやその運営者は家計の中身（金額・メモ・名前）を読めません。
//
// 共有スペース（room）ごとに Durable Object を1つ使い、その中の SQLite に保存します。
//   dev  : 参加している端末（トークンのハッシュ、状態 ok/pending、暗号化された端末名）
//   inv  : 招待（招待キーのハッシュ、有効期限。1回使うと消える）
//   ops  : 変更の記録（暗号文）
//   snap : まとめた状態（暗号文。これより古い ops は消す）

const MAX_OP = 512 * 1024, MAX_SNAP = 1900 * 1024, MAX_NAME = 400, INV_TTL = 24 * 3600e3, MAX_DEV = 8, PER_MIN = 240;
const ROOM_RE = /^[A-Za-z0-9_-]{22}$/, TOKEN_RE = /^[A-Za-z0-9_-]{43}$/, B64_RE = /^[A-Za-z0-9_\-+/=.:]*$/;

const json = (body, status = 200, h = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...h } });
async function sha(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return btoa(String.fromCharCode(...new Uint8Array(b))); }

function cors(req, env) {
  const o = req.headers.get('origin') || '', ok = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  return ok.includes(o) ? { 'access-control-allow-origin': o, 'access-control-allow-methods': 'GET,POST,PUT', 'access-control-allow-headers': 'authorization,content-type', 'access-control-max-age': '86400', vary: 'origin' } : null;
}

export default {
  async fetch(req, env) {
    const c = cors(req, env);
    if (!c) return new Response('forbidden', { status: 403 });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: c });
    const u = new URL(req.url), m = u.pathname.match(/^\/v1\/r\/([^/]+)\/([a-z]+)$/);
    if (!m || !ROOM_RE.test(m[1])) return json({ e: 'not_found' }, 404, c);
    const len = Number(req.headers.get('content-length') || 0);
    if (len > MAX_SNAP + 4096) return json({ e: 'too_large' }, 413, c);
    const stub = env.ROOM.get(env.ROOM.idFromName(m[1]));
    const r = await stub.fetch('https://room/' + m[2] + u.search, { method: req.method, headers: { authorization: req.headers.get('authorization') || '' }, body: req.method === 'GET' ? undefined : await req.text() });
    return new Response(r.body, { status: r.status, headers: { ...Object.fromEntries(r.headers), ...c } });
  },
};

export class Room {
  constructor(state) {
    this.st = state; this.sql = state.storage.sql; this.rate = { m: 0, n: 0 };
    this.sql.exec(`CREATE TABLE IF NOT EXISTS dev (id TEXT PRIMARY KEY, th TEXT UNIQUE, st TEXT, nm TEXT, at INTEGER, seen INTEGER);
      CREATE TABLE IF NOT EXISTS inv (ih TEXT PRIMARY KEY, exp INTEGER);
      CREATE TABLE IF NOT EXISTS ops (seq INTEGER PRIMARY KEY AUTOINCREMENT, dev TEXT, ct TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS snap (k INTEGER PRIMARY KEY, seq INTEGER, ct TEXT, at INTEGER);`);
  }
  one(q, ...a) { return this.sql.exec(q, ...a).toArray()[0] || null; }
  all(q, ...a) { return this.sql.exec(q, ...a).toArray(); }
  head() { const r = this.one('SELECT MAX(seq) s FROM ops'); const s = this.one('SELECT seq FROM snap WHERE k=1'); return Math.max(r && r.s || 0, s ? s.seq : 0); }
  members() { return this.all('SELECT id, st, nm, at, seen FROM dev ORDER BY at'); }

  async fetch(req) {
    const now = Date.now(), min = Math.floor(now / 60e3);
    if (this.rate.m !== min) this.rate = { m: min, n: 0 };
    if (++this.rate.n > PER_MIN) return json({ e: 'rate' }, 429);
    const u = new URL(req.url), act = u.pathname.slice(1);
    let b = {};
    if (req.method !== 'GET') { try { b = JSON.parse(await req.text() || '{}'); } catch (_) { return json({ e: 'bad' }, 400); } if (!b || typeof b !== 'object') return json({ e: 'bad' }, 400); }
    const str = (v, max) => typeof v === 'string' && v.length <= max && B64_RE.test(v);
    this.sql.exec('DELETE FROM inv WHERE exp < ?', now);

    // 新しい共有スペースを作る（まだ誰もいないときだけ）
    if (act === 'create' && req.method === 'POST') {
      if (!TOKEN_RE.test(b.tk || '') || !str(b.id, 40) || !str(b.nm, MAX_NAME)) return json({ e: 'bad' }, 400);
      if (this.one('SELECT COUNT(*) n FROM dev').n) return json({ e: 'exists' }, 409);
      this.sql.exec('INSERT INTO dev VALUES (?,?,?,?,?,?)', b.id, await sha(b.tk), 'ok', b.nm, now, now);
      return json({ ok: 1 });
    }
    // 招待コードで参加をリクエスト（相手の許可が出るまで pending）
    if (act === 'join' && req.method === 'POST') {
      if (!TOKEN_RE.test(b.tk || '') || !TOKEN_RE.test(b.inv || '') || !str(b.id, 40) || !str(b.nm, MAX_NAME)) return json({ e: 'bad' }, 400);
      const ih = await sha(b.inv);
      if (!this.one('SELECT ih FROM inv WHERE ih=?', ih)) return json({ e: 'invite' }, 403);
      if (this.one('SELECT COUNT(*) n FROM dev').n >= MAX_DEV) return json({ e: 'full' }, 403);
      this.sql.exec('DELETE FROM inv WHERE ih=?', ih);
      this.sql.exec('INSERT OR REPLACE INTO dev VALUES (?,?,?,?,?,?)', b.id, await sha(b.tk), 'pending', b.nm, now, now);
      return json({ ok: 1, st: 'pending' });
    }

    // ここから先は端末トークンが必要
    const tk = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
    if (!TOKEN_RE.test(tk)) return json({ e: 'auth' }, 401);
    const me = this.one('SELECT id, st FROM dev WHERE th=?', await sha(tk));
    if (!me) return json({ e: 'gone' }, 401);
    this.sql.exec('UPDATE dev SET seen=? WHERE id=?', now, me.id);
    if (act === 'me') return json({ st: me.st, id: me.id });
    if (act === 'leave' && req.method === 'POST') { this.leave(me.id); return json({ ok: 1 }); }
    if (me.st !== 'ok') return json({ e: 'pending', st: me.st }, 403);

    if (act === 'pull' && req.method === 'GET') {
      const after = Math.max(-1, Number(u.searchParams.get('after')) || 0); // 参加直後は -1（まとめた状態から受け取る）
      const s = this.one('SELECT seq, ct FROM snap WHERE k=1');
      const useSnap = s && after < s.seq;
      const from = useSnap ? s.seq : after;
      const ops = this.all('SELECT seq, dev, ct FROM ops WHERE seq > ? ORDER BY seq LIMIT 200', from);
      return json({ snap: useSnap ? { seq: s.seq, ct: s.ct } : null, ops, head: this.head(), since: s ? s.seq : 0, members: this.members(), me: me.id });
    }
    if (act === 'push' && req.method === 'POST') {
      if (!str(b.ct, MAX_OP)) return json({ e: 'bad' }, 400);
      this.sql.exec('INSERT INTO ops (dev, ct, at) VALUES (?,?,?)', me.id, b.ct, now);
      return json({ seq: this.one('SELECT MAX(seq) s FROM ops').s });
    }
    if (act === 'snap' && req.method === 'PUT') {
      const seq = Number(b.seq);
      if (!Number.isInteger(seq) || seq < 0 || seq > this.head() || !str(b.ct, MAX_SNAP)) return json({ e: 'bad' }, 400);
      const s = this.one('SELECT seq FROM snap WHERE k=1');
      if (s && s.seq > seq) return json({ ok: 0 });
      this.sql.exec('INSERT OR REPLACE INTO snap VALUES (1,?,?,?)', seq, b.ct, now);
      this.sql.exec('DELETE FROM ops WHERE seq <= ?', seq);
      return json({ ok: 1 });
    }
    if (act === 'invite' && req.method === 'POST') {
      if (!TOKEN_RE.test(b.inv || '')) return json({ e: 'bad' }, 400);
      if (this.one('SELECT COUNT(*) n FROM inv').n >= 5) this.sql.exec('DELETE FROM inv WHERE ih IN (SELECT ih FROM inv ORDER BY exp LIMIT 1)');
      this.sql.exec('INSERT OR REPLACE INTO inv VALUES (?,?)', await sha(b.inv), now + INV_TTL);
      return json({ ok: 1, exp: now + INV_TTL });
    }
    if ((act === 'approve' || act === 'remove') && req.method === 'POST') {
      if (!str(b.id, 40) || b.id === me.id) return json({ e: 'bad' }, 400);
      if (act === 'approve') this.sql.exec("UPDATE dev SET st='ok' WHERE id=? AND st='pending'", b.id);
      else this.leave(b.id);
      return json({ ok: 1, members: this.members() });
    }
    return json({ e: 'not_found' }, 404);
  }
  leave(id) {
    this.sql.exec('DELETE FROM dev WHERE id=?', id);
    // 最後の1台が抜けたら共有スペースごと消す
    if (!this.one("SELECT COUNT(*) n FROM dev WHERE st='ok'").n) { this.sql.exec('DELETE FROM dev; DELETE FROM inv; DELETE FROM ops; DELETE FROM snap;'); }
  }
}
