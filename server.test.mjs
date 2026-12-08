import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createHall } from './server.mjs';

const fixture = fileURLToPath(new URL('./public/mountains.svg', import.meta.url));
const start = Date.parse('2026-12-08T21:00:00+08:00');
const day = 86_400_000;
const end = start + 600_000;
const close = end + 600_000;
const auth = { Authorization: 'Bearer test-key' };

async function open(t, options = {}) {
  let clock = start - 300_000;
  const server = createHall({ dbPath: ':memory:', now: () => clock, lessons: { A: fixture, B: fixture }, preview: fixture, adminKey: 'test-key', ...options });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  t.after(() => new Promise((done) => server.close(done)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const request = (path, headers, method) => fetch(origin + path, { headers, method });
  async function client() {
    const response = await request('/api/state');
    const Cookie = response.headers.get('set-cookie').split(';')[0];
    return {
      get: (path, headers) => request(path, { Cookie, ...headers }),
      post: (path) => request(`/api/${path}`, { Cookie }, 'POST'),
      join: (seat = 1) => request(`/api/join?seat=${seat}`, { Cookie }, 'POST'),
    };
  }
  return { request, client, time: (time) => { clock = time; } };
}

test('北京时间开馆边界准确，开练时拒绝尚无座位的人', async (t) => {
  const app = await open(t);
  const visitor = await app.client();
  app.time(start - 300_001);
  assert.equal((await visitor.join()).status, 409);
  app.time(start - 300_000);
  const seat = await (await visitor.join()).json();
  assert.equal(seat.starts, start);
  assert.equal(seat.count, 1);
  app.time(start);
  assert.equal((await visitor.join()).status, 409, '过期座位不能在开练后恢复');
  assert.equal((await (await app.client()).join()).status, 409);
  app.time(close);
  const next = await (await visitor.get('/api/state')).json();
  assert.equal(next.starts, start + 3_600_000);
  assert.equal(next.phase, 'closed');
});

test('并发请求不会超过 100 个座位，重复进馆和释放座位保持人数准确', async (t) => {
  const app = await open(t);
  const visitors = await Promise.all(Array.from({ length: 103 }, () => app.client()));
  const results = await Promise.all(visitors.map((visitor, i) => visitor.join(Math.min(100, i + 1))));
  const admitted = visitors.filter((_, i) => results[i].status === 200);
  const waiting = visitors.filter((_, i) => results[i].status === 409);
  assert.equal(admitted.length, 100);
  assert.equal(waiting.length, 3);
  assert.equal((await (await admitted[0].join()).json()).count, 100);
  assert.equal((await admitted[0].join(2)).status, 409);
  assert.equal((await admitted[0].join(101)).status, 400);
  assert.equal((await admitted[1].post(`leave?start=${start}`)).status, 200);
  const next = await Promise.all(waiting.map((visitor) => visitor.join(2)));
  assert.equal(next.filter((reply) => reply.status === 200).length, 1);
  app.time(start - 260_000);
  await admitted[0].post(`keep?start=${start}`);
  app.time(start - 249_999);
  assert.equal((await (await waiting[0].get('/api/state')).json()).count, 1);
});

test('正片受座位保护；连续播完才能打卡，挂着等到课尾不算', async (t) => {
  const app = await open(t);
  const visitor = await app.client();
  const early = await app.client();
  const viewer = `/media/lesson/${start}`;
  app.time(start - 10_000);
  assert.equal((await visitor.join()).status, 200);
  assert.equal((await early.join(2)).status, 200);
  assert.equal((await app.request('/media/preview', { Range: 'bytes=0-9' })).status, 206);
  assert.equal((await visitor.get(viewer)).status, 403);
  app.time(start + 2_000);
  assert.equal((await app.request(viewer)).status, 403);
  const video = await visitor.get(viewer, { Range: 'bytes=5-13' });
  assert.equal(video.status, 206);
  assert.equal((await video.arrayBuffer()).byteLength, 9);
  assert.match(video.headers.get('content-range'), /^bytes 5-13\//);
  assert.equal((await visitor.get(viewer, { Range: 'bytes=13-5' })).status, 416);
  assert.equal(await (await visitor.post(`finish?start=${start}`)).json().then((body) => body.eligible), false);
  await (await early.get(viewer)).arrayBuffer();
  const keep = `keep?start=${start}`;
  assert.equal((await (await visitor.post(`${keep}&position=500000`)).json()).progress, 0);
  for (let position = 5_000; position <= 600_000; position += 5_000) {
    const time = start + 2_000 + position + (position >= 120_000 ? 20_000 : 0);
    if (position === 120_000) {
      app.time(time - 5_000);
      await early.post(keep);
      assert.equal((await (await visitor.post(`${keep}&position=135000`)).json()).progress, 115_000);
    }
    app.time(time);
    if (position % 30_000 === 0) await early.post(keep);
    assert.equal((await (await visitor.post(`${keep}&position=${position}`)).json()).progress, position);
  }
  assert.deepEqual(await (await visitor.post(`finish?start=${start}`)).json(), { eligible: true });
  assert.equal((await visitor.get(viewer)).status, 403);
  assert.deepEqual(await (await visitor.post(`finish?start=${start}`)).json(), { eligible: true });
  assert.equal((await (await early.post(`${keep}&position=600000`)).json()).progress, 0);
  assert.deepEqual(await (await early.post(`finish?start=${start}`)).json(), { eligible: false });
  app.time(close);
  assert.equal((await early.get(viewer)).status, 403);
  const stamp = `checkin?start=${start}&mood=`;
  assert.equal((await early.post(stamp + encodeURIComponent('松一点了'))).status, 409);
  assert.equal((await visitor.post(stamp + encodeURIComponent('错的选项'))).status, 409);
  assert.equal((await (await visitor.post(stamp + encodeURIComponent('松一点了'))).json()).mood, '松一点了');
  assert.equal((await (await visitor.post(stamp + encodeURIComponent('有点累'))).json()).mood, '松一点了');
  assert.equal((await app.request('/api/stats')).status, 401);
  const stats = await (await app.request('/api/stats', auth)).json();
  assert.deepEqual(stats.sessions[0], { starts: start, joined: 2, reached: 1, stamped: 1 });
  assert.deepEqual(stats.returning, { eligible: 0, returned: 0 });
  app.time(start + 6 * day - 1000);
  await visitor.join();
  app.time(start + 8 * day - 1000);
  await early.join();
  app.time(start + 9 * day);
  assert.deepEqual((await (await app.request('/api/stats', auth)).json()).returning, { eligible: 2, returned: 1 });
});

test('未配置课程时不会占座或进入正式场', async (t) => {
  const app = await open(t, { lessons: {}, preview: undefined });
  const visitor = await app.client();
  const status = await (await visitor.get('/api/state')).json();
  assert.equal(status.lesson, false);
  assert.equal(status.preview, false);
  assert.equal((await visitor.join()).status, 409);
  assert.equal((await (await visitor.get('/api/state')).json()).count, 0);
});

test('按北京时间的开练日期选 A/B，座位所在分区决定实际播放文件', async (t) => {
  const alternate = fileURLToPath(new URL('./package.json', import.meta.url));
  const app = await open(t, { lessons: { A: { default: fixture, 4: alternate }, B: alternate } });
  const visitor = await app.client();
  const visitorWithoutSeat = await app.client();
  for (const [stamp, plan, number, prefix] of [
    ['2026-12-08T21:00:00+08:00', 'B', 1, '{'],
    ['2026-12-09T00:00:00+08:00', 'A', 1, '<'],
    ['2026-12-09T01:00:00+08:00', 'A', 100, '{'],
    ['2026-12-13T01:00:00+08:00', 'A', 51, '<'],
  ]) {
    const start = Date.parse(stamp);
    app.time(start - 1000);
    const joined = await (await visitor.join(number)).json();
    assert.equal(joined.mySeat, number);
    assert.equal(joined.course, plan);
    assert.equal(joined.ends - joined.starts, 1_200_000);
    assert.equal(joined.duration, 600_000);
    assert.equal(joined.chapters[1], plan === 'A' ? '慢慢起势' : '原地拆解云手');
    assert.equal((await (await visitorWithoutSeat.get('/api/state')).json()).chapters, undefined);
    app.time(start);
    const video = await visitor.get(`/media/lesson/${start}`, { Range: 'bytes=0-0' });
    assert.equal(video.status, 206);
    assert.equal(await video.text(), prefix);
  }
});
