import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = dirname(fileURLToPath(import.meta.url));
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * 60 * minute;
const lease = 50_000;
const capacity = 100;
const moods = ['松一点了', '差不多', '有点累'];
const lessonChapters = {
  A: ['站姿与热身', '慢慢起势', '左右换重心', '起势与重心串联', '收势与放松'],
  B: ['站姿与热身', '原地拆解云手', '云手配合重心', '左右连贯练习', '收势与放松'],
};
const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/studio.js', ['studio.js', 'text/javascript; charset=utf-8']],
  ['/ambience.js', ['ambience.js', 'text/javascript; charset=utf-8']],
  ['/vendor/three.module.js', ['../node_modules/three/build/three.module.js', 'text/javascript; charset=utf-8']],
  ['/vendor/three.core.js', ['../node_modules/three/build/three.core.js', 'text/javascript; charset=utf-8']],
  ['/mountains.svg', ['mountains.svg', 'image/svg+xml']],
  ['/stats', ['stats.html', 'text/html; charset=utf-8']],
  ['/stats.js', ['stats.js', 'text/javascript; charset=utf-8']],
]);

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

function stream(req, res, path, type) {
  const { size } = statSync(path);
  const headers = { 'Content-Type': type, 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' };
  let start = 0, end = size - 1;
  if (req.headers.range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (match) {
      if (match[1]) {
        start = Number(match[1]);
        if (match[2]) end = Math.min(end, Number(match[2]));
      } else if (Number(match[2]) > 0) start = Math.max(0, size - Number(match[2]));
      else start = size;
    }
    if (!match || start > end) {
      res.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` }).end();
      return;
    }
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  res.writeHead(req.headers.range ? 206 : 200, { ...headers, 'Content-Length': end - start + 1 });
  if (req.method === 'HEAD') return res.end();
  const file = createReadStream(path, { start, end });
  file.on('error', () => res.destroy());
  res.on('close', () => file.destroy());
  file.pipe(res);
}

export function createHall({ dbPath, now = Date.now, demo = false, lessons = {}, preview, adminKey, secure = false }) {
  const duration = demo ? 40_000 : 10 * minute;
  const window = duration + (demo ? 30_000 : 10 * minute);
  const early = demo ? 12_000 : 5 * minute;
  let demoStart = 0;
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS visits (
      starts INTEGER NOT NULL, person TEXT NOT NULL, until INTEGER, joined INTEGER NOT NULL,
      played INTEGER, reached INTEGER, mood TEXT, seat_no INTEGER, PRIMARY KEY (starts, person)
    );`);
  const columns = db.prepare('PRAGMA table_info(visits)').all();
  for (const [name, type] of [['seat_no', 'INTEGER'], ['progress', 'INTEGER NOT NULL DEFAULT 0'], ['progress_at', 'INTEGER']]) {
    if (!columns.some((column) => column.name === name)) db.exec(`ALTER TABLE visits ADD COLUMN ${name} ${type}`);
  }
  const visit = db.prepare('SELECT * FROM visits WHERE starts=? AND person=?');
  const occupancy = db.prepare('SELECT seat_no FROM visits WHERE starts=? AND until>? AND seat_no IS NOT NULL ORDER BY seat_no');
  const seat = db.prepare(`INSERT INTO visits (starts, person, until, joined, seat_no) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(starts, person) DO UPDATE SET until=excluded.until, seat_no=excluded.seat_no,
      played=NULL, progress=0, progress_at=NULL`);
  const refresh = db.prepare('UPDATE visits SET until=? WHERE starts=? AND person=?');
  const play = db.prepare('UPDATE visits SET played=COALESCE(played, ?) WHERE starts=? AND person=?');
  const progress = db.prepare('UPDATE visits SET progress=?, progress_at=? WHERE starts=? AND person=?');
  const finish = db.prepare('UPDATE visits SET reached=COALESCE(reached, ?), until=NULL WHERE starts=? AND person=?');
  const checkin = db.prepare('UPDATE visits SET mood=COALESCE(mood, ?) WHERE starts=? AND person=? AND reached IS NOT NULL');

  function scheduled(time) {
    const current = Math.floor(time / hour) * hour;
    return time < current + window ? current : current + hour;
  }

  function course(starts) {
    const weekday = new Date(starts + 8 * hour).getUTCDay();
    return [0, 1, 3, 5].includes(weekday) ? 'A' : 'B';
  }

  function lessonFor(starts, seatNo = 1) {
    const plan = lessons[course(starts)];
    const zone = 1 + (Math.floor((seatNo - 1) / 10) >= 5 ? 2 : 0) + ((seatNo - 1) % 10 >= 5 ? 1 : 0);
    return typeof plan === 'string' ? plan : plan?.[zone] || plan?.default;
  }

  function state(time, person) {
    const starts = demo ? demoStart : scheduled(time);
    const idleDemo = demo && (time >= starts + window || (time >= starts + duration && !occupancy.get(starts, time)));
    const entry = !idleDemo && time >= starts - early && time < starts;
    const live = !idleDemo && time >= starts && time < starts + window;
    const occupied = entry || live ? occupancy.all(starts, time).map((row) => row.seat_no) : [];
    const row = entry || live ? visit.get(starts, person) : undefined;
    const mySeat = row?.until > time ? row.seat_no : null;
    const plan = course(idleDemo ? time + early : starts);
    return {
      time, demo, starts, ends: starts + window, duration, opens: starts - early, next: starts + hour, capacity,
      occupied, count: occupied.length, mySeat, hasSeat: Boolean(mySeat), course: plan,
      ...(mySeat && { chapters: lessonChapters[plan], progress: row.progress }),
      phase: idleDemo ? 'demo' : entry ? (occupied.length >= capacity ? 'full' : 'entry') : live ? 'live' : 'closed',
      lesson: [1, 6, 51, 56].some((n) => {
        const file = lessonFor(idleDemo ? time + early : starts, n);
        return file && existsSync(file);
      }),
      preview: Boolean(preview && existsSync(preview)),
    };
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      const reading = req.method === 'GET' || req.method === 'HEAD';
      const time = now();
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
      let person = /(?:^|;\s*)taichi=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1] ?? '';
      if (path === '/api/state' && req.method === 'GET') {
        if (!person) {
          person = randomBytes(32).toString('hex');
          res.setHeader('Set-Cookie', `taichi=${person}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000${secure ? '; Secure' : ''}`);
        }
        return send(res, 200, state(time, person));
      }
      if (path === '/api/stats' && req.method === 'GET') {
        const provided = Buffer.from(req.headers.authorization ?? '');
        const expected = Buffer.from(`Bearer ${adminKey}`);
        if (!adminKey || provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
          return send(res, 401, { error: '馆主口令不正确，或尚未开启统计。' });
        }
        const sessions = db.prepare(`SELECT starts, count(*) AS joined, count(reached) AS reached, count(mood) AS stamped
          FROM visits GROUP BY starts ORDER BY starts DESC LIMIT 14`).all();
        const returning = db.prepare(`WITH first AS (SELECT person, min(starts) AS start FROM visits GROUP BY person),
          observed AS (SELECT * FROM first WHERE start<=?)
          SELECT count(*) AS eligible, count(CASE WHEN EXISTS (
            SELECT 1 FROM visits WHERE visits.person=observed.person AND starts>start AND starts<=start+?
          ) THEN 1 END) AS returned FROM observed`).get(time - 7 * day, 7 * day);
        return send(res, 200, { sessions, returning, demo });
      }
      if (reading && path === '/media/preview' && preview && existsSync(preview)) return stream(req, res, preview, 'video/mp4');
      const media = /^\/media\/lesson\/(\d+)$/.exec(path);
      if (reading && media) {
        const starts = Number(media[1]);
        const row = visit.get(starts, person);
        if (time < starts || time >= starts + window || !(row?.until > time) || !row.seat_no) {
          return send(res, 403, { error: '进馆后才能看完整跟练。' });
        }
        const lesson = lessonFor(starts, row.seat_no);
        if (lesson && existsSync(lesson)) {
          if (req.method === 'GET') play.run(time, starts, person);
          return stream(req, res, lesson, 'video/mp4');
        }
        return send(res, 404, { error: '课程还没准备好。' });
      }
      if (req.method === 'POST' && path.startsWith('/api/')) {
        if (!person || !['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site'])) {
          return send(res, 403, { error: '请从场馆首页进入。' });
        }
        if (path === '/api/join') {
          const number = Number(url.searchParams.get('seat'));
          if (!Number.isInteger(number) || number < 1 || number > capacity) return send(res, 400, { error: '请选择 1 至 100 号坐席。' });
          const starts = demo ? (state(time, person).phase === 'demo' ? time + early : demoStart) : scheduled(time);
          if (url.searchParams.has('start') && Number(url.searchParams.get('start')) !== starts) {
            return send(res, 409, { ...state(time, person), error: '场次已经变了，请重新选席。' });
          }
          const lesson = lessonFor(starts, number);
          if (!lesson || !existsSync(lesson)) return send(res, 409, { error: '这个区域的课程还没准备好，试试其他坐席。' });
          if (demo) demoStart = starts;
          db.exec('BEGIN IMMEDIATE');
          try {
            const current = state(time, person);
            if (!current.hasSeat && current.phase !== 'entry') {
              db.exec('ROLLBACK');
              return send(res, 409, { ...current, error: current.phase === 'full' ? '这场坐满了，可以等有人离开，或下次再来。' : '这场已经关门，下次再一起练。' });
            }
            if (current.hasSeat ? current.mySeat !== number : current.occupied.includes(number)) {
              db.exec('ROLLBACK');
              return send(res, 409, { ...current, error: current.hasSeat ? '你已经有座位了，离座后才能换位置。' : '这个坐席刚被选走，换一席吧。' });
            }
            if (current.hasSeat) refresh.run(time + lease, starts, person);
            else seat.run(starts, person, time + lease, time, number);
            db.exec('COMMIT');
            return send(res, 200, state(time, person));
          } catch (error) {
            if (db.isTransaction) db.exec('ROLLBACK');
            throw error;
          }
        }
        const starts = Number(url.searchParams.get('start'));
        const row = visit.get(starts, person);
        if (!row) return send(res, 403, { error: '没有找到这场的座位。' });
        if (path === '/api/leave') {
          refresh.run(null, starts, person);
          return send(res, 200, { ok: true });
        }
        if (path === '/api/finish') {
          if (row.reached !== null) return send(res, 200, { eligible: true });
          if (row.until > time && time < starts + window && time >= starts + duration && row.progress >= duration - 250) {
            finish.run(time, starts, person);
            return send(res, 200, { eligible: true });
          }
          return send(res, 200, { eligible: false });
        }
        if (path === '/api/checkin') {
          const mood = url.searchParams.get('mood');
          if (row.reached === null || !moods.includes(mood)) return send(res, 409, { error: '这次打卡没有保存。' });
          checkin.run(mood, starts, person);
          return send(res, 200, { mood: visit.get(starts, person).mood });
        }
        if (!(row.until > time) || time >= starts + window) return send(res, 409, { error: '这个座位已释放。' });
        if (path === '/api/keep') {
          refresh.run(time + lease, starts, person);
          if (row.played !== null) {
            const position = Number(url.searchParams.get('position') ?? row.progress);
            const last = row.progress_at ?? row.played;
            const advance = position - row.progress;
            const accepted = Number.isInteger(position) && position <= duration && advance >= 0 &&
              advance <= Math.min(5000, time - last + 250);
            progress.run(accepted ? position : row.progress, Math.max(time, last + (accepted ? advance : 0)), starts, person);
          }
          return send(res, 200, state(time, person));
        }
      }
      if (reading && staticFiles.has(path) && (path !== '/stats' || adminKey)) {
        const [name, type] = staticFiles.get(path);
        return stream(req, res, resolve(root, 'public', name), type);
      }
      return send(res, 404, { error: '没有找到这个页面。' });
    } catch (error) {
      console.error(error);
      if (!res.headersSent) send(res, 500, { error: '场馆暂时连不上，请稍后再试。' });
      else res.destroy();
    }
  });
  server.on('close', () => db.close());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const demo = process.env.DEMO === '1';
  const dbPath = process.env.DB_FILE || resolve(root, 'data', demo ? 'demo.sqlite' : 'hall.sqlite');
  const lessons = Object.fromEntries(['A', 'B'].map((key) => [key, demo ? resolve(root, `data/demo-${key}.mp4`) : {
    default: process.env[`LESSON_${key}_FILE`],
    ...Object.fromEntries([1, 2, 3, 4].map((zone) => [zone, process.env[`LESSON_${key}_ZONE_${zone}`]])),
  }]));
  const preview = demo ? resolve(root, 'data/preview.mp4') : process.env.PREVIEW_FILE;
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 4318);
  createHall({ dbPath, lessons, preview, demo, adminKey: process.env.ADMIN_KEY, secure: process.env.SECURE_COOKIE === '1' })
    .listen(port, host, () => console.log(`慢慢练 · ${demo ? '演示场' : '正式场馆'} · http://${host}:${port}`));
}
