import { createStudio } from '/studio.js';
import { ambience } from '/ambience.js';

const $ = (id) => document.getElementById(id);
const timeFormat = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const days = { A: '周一、三、五、日', B: '周二、四、六' };
const titles = { A: '起势与重心', B: '云手与连贯' };
const video = $('lesson');
const dialog = $('map');
const moods = [...document.querySelectorAll('[data-mood]')];
const canvas = $('world');
let data, anchor = 0, room, picked = 0, walking = false, doneStart, screen = 'studio';
let entered = false, busy = false, polling = false;
let position = 0;
const chapterStarts = [0, 120, 240, 360, 540];
const change = (id, value) => { if ($(id).textContent !== value) $(id).textContent = value; };
const visible = (id, show) => { $(id).hidden = !show; };
const now = () => performance.now() + anchor;
const count = (delta) => {
  const seconds = Math.max(0, Math.ceil(delta / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
};
const zone = (seat) => (seat > 50 ? 2 : 0) + ((seat - 1) % 10 >= 5 ? 2 : 1);
const mediaUrl = (start) => `/media/lesson/${start}`;

const studio = createStudio({ canvas, onSelect: select, onReserve: reserve, onError() {
  $('studio').classList.add('no-3d');
  change('controls-hint', '这个浏览器无法显示 3D，也可以用座位图占座。');
} });

async function api(action, args = {}) {
  const result = await fetch(`/api/${action}?${new URLSearchParams(args)}`, {
    method: action === 'state' ? 'GET' : 'POST', signal: AbortSignal.timeout(8000),
  });
  const body = await result.json();
  if (!result.ok) throw Object.assign(new Error(body.error), { status: result.status, body });
  return body;
}

function select(seat, moving = walking) {
  picked = seat; walking = moving;
  const bad = data?.occupied.includes(seat);
  change('seat-label', seat ? `${String(seat).padStart(2, '0')} 号 · ${zone(seat)} 区 · ${bad ? '已有人' : moving ? '正在走过去' : '空席'}` : '走到蒲团旁，或直接点击蒲团');
  $('reserve').disabled = busy || moving || !seat || bad || !data?.lesson || !['entry', 'demo'].includes(data.phase);
}

const buttons = Array.from({ length: 100 }, (_, i) => {
  const seat = i + 1;
  const button = document.createElement('button');
  button.type = 'button'; button.textContent = String(seat); button.setAttribute('aria-label', `${seat} 号坐席`);
  button.addEventListener('click', () => {
    dialog.close();
    if (studio) { canvas.focus(); studio.focusSeat(seat); }
    else select(seat);
  });
  $('seat-grid').append(button);
  return button;
});

function update(next) {
  data = next;
  anchor = next.time - performance.now();
  const { demo, starts, opens, course, occupied, mySeat, phase, lesson } = next;
  change('session-label', demo ? '体验场 · 无需等到整点' : '北京时间 · 每小时一场');
  change('class-time', demo ? (phase === 'demo' ? '随时体验' : '演示场') : timeFormat.format(starts));
  change('occupancy', `${occupied.length} / 100 席`);
  change('course', `${course} 套 · ${days[course]} · ${titles[course]}`);
  change('schedule-note', !lesson ? '本场课程筹备中，可以先逛馆。' : ({
    demo: '选席可体验，不含正式教程。',
    closed: `${timeFormat.format(opens)} 开放占座，整点开练。`,
    entry: demo ? '可以选席，稍后开练。' : '已经开放占座，整点开练。',
    full: '这一场坐满了，开练前退座会空出位置。',
    live: demo ? '演示已开始；本场结束后可重开。' : `本场已开练；下一场 ${timeFormat.format(next.next)}。`,
  })[phase]);
  visible('preview-open', next.preview && !entered);
  studio?.updateSeats(occupied, mySeat);
  buttons.forEach((button, i) => { button.disabled = occupied.includes(i + 1); });
  visible('welcome', !entered && !mySeat);
  visible('seat-ui', entered && !mySeat);
  visible('seated-ui', Boolean(mySeat));
  visible('dpad', entered && !mySeat && studio !== null);
  if (mySeat) change('seated-label', `已占 ${String(mySeat).padStart(2, '0')} 号席 · ${zone(mySeat)} 区`);
  select(picked);
}

function show(next) {
  screen = next;
  studio?.active(next === 'studio' && !document.hidden);
  for (const id of ['studio', 'lesson-room', 'done']) visible(id, next === id);
  ambience.quiet(next === 'lesson-room');
  if (next !== 'lesson-room') {
    video.pause(); video.removeAttribute('src'); video.load();
    position = 0;
    $('chapters').replaceChildren();
  }
  if (next === 'lesson-room') $('lesson-title').focus();
  if (next === 'done') $('done').querySelector('h1').focus();
  if (next === 'studio' && entered && studio) canvas.focus({ preventScroll: true });
}

function save(next, inLesson = false) {
  room = { start: next.starts, end: next.ends, inLesson };
  sessionStorage.setItem('taichi-3d', JSON.stringify(room));
}

function forget() {
  room = undefined;
  sessionStorage.removeItem('taichi-3d');
}

function enter() {
  entered = true;
  studio?.enter();
  visible('welcome', false);
  visible('preview-open', false);
  visible('seat-ui', !data?.mySeat);
  visible('dpad', !data?.mySeat && Boolean(studio));
  if (studio) canvas.focus({ preventScroll: true });
  else $('seat-map').focus();
}

async function reserve(seat) {
  if (!entered || busy || !seat || data?.mySeat || $('reserve').disabled) return;
  busy = true;
  select(seat);
  try {
    const next = await api('join', { seat, ...(data.phase !== 'demo' && { start: data.starts }) });
    save(next);
    update(next);
    tick();
    $('open-lesson').focus();
  } catch (error) {
    if (error.body?.phase) update(error.body);
    change('schedule-note', error.status ? error.message : '没有连上场馆，请再试一次。');
  } finally { busy = false; select(picked); }
}

function openLesson() {
  if (!data?.mySeat || !room || now() >= room.end) return;
  save(data, true);
  position = data.progress / 1000;
  change('lesson-kicker', `${data.demo ? '播放测试 · 非教学视频' : '视频跟练'} / ${zone(data.mySeat)} 区`);
  change('lesson-title', `${data.course} 套 · ${titles[data.course]}`);
  change('lesson-note', '安静坐一会儿，到点一起开始。');
  change('lesson-progress', '从头按顺序跟练，可以暂停，播完才算打卡成功。');
  $('chapters').replaceChildren(...(data.demo ? ['测试播放', '测试后半段'] : data.chapters).map((title, index) => {
    const item = document.createElement('li');
    item.textContent = `${count((data.demo ? [0, 20] : chapterStarts)[index] * 1000)}　${title}`;
    return item;
  }));
  visible('video-cover', true); visible('toggle-play', false);
  show('lesson-room');
  tick();
}

async function leave() {
  if (!room || busy) return;
  busy = true;
  try {
    await api('leave', { start: room.start });
    forget();
    show('studio');
    update(await api('state'));
    change('schedule-note', '已经离座。');
  } catch { change(screen === 'studio' ? 'schedule-note' : 'lesson-note', '暂时没连上，稍后再试。'); }
  finally { busy = false; }
}

async function finish() {
  if (!room || busy) return;
  busy = true;
  video.pause();
  try {
    doneStart = room.start;
    const { eligible } = await api('finish', { start: doneStart });
    if (!eligible && now() < room.end && data?.mySeat) {
      position = data.progress / 1000;
      video.currentTime = position;
      change('toggle-play', '继续跟练');
      return;
    }
    forget();
    change('done-intro', eligible ? (data?.demo ? '播放测试已完成，可以试试感受反馈。' : '已完整跟练，打卡成功。') : '这场没有完整播完，未计入打卡。');
    visible('moods', eligible);
    moods.forEach((item) => { item.disabled = false; item.setAttribute('aria-pressed', 'false'); });
    change('stamp-note', '');
    show('done');
  } catch (error) {
    if (error.status === 403) { forget(); show('studio'); }
    else change('lesson-progress', '确认打卡时没连上，会自动重试。');
  } finally { busy = false; }
}

async function poll() {
  if (busy || polling) return;
  polling = true;
  const previous = room;
  try {
    if (room && now() >= room.end) { await finish(); return; }
    const reporting = screen === 'lesson-room' && video.readyState > 0;
    const ended = reporting && video.ended;
    const next = await (room ? api('keep', { start: room.start,
      ...(reporting && { position: Math.min(data.duration, Math.round(position * 1000)) }),
    }) : api('state'));
    if (busy || room !== previous) return;
    if (next.mySeat && !room) { enter(); save(next); }
    update(next);
    if (room && reporting && screen === 'lesson-room' && video.ended) {
      if (ended && now() >= room.start + data.duration) await finish();
    } else if (room && reporting && screen === 'lesson-room' && position - next.progress / 1000 > 5) {
      position = next.progress / 1000;
      video.currentTime = position;
    }
  } catch (error) {
    if (previous && previous === room && [403, 409].includes(error.status)) {
      if (now() >= previous.end - 1000) await finish();
      else { forget(); show('studio'); change('schedule-note', '座位已释放，可以重新选席。'); }
    } else if (!data) change('schedule-note', '场馆暂时连不上，会自动重试。');
  } finally { polling = false; }
}

function tick() {
  if (!room) return;
  const time = now();
  if (time >= room.end) return;
  const live = time >= room.start;
  change('seated-time', live ? '已经开练，可以进入跟练画面。' : `安静坐一会儿 · ${count(room.start - time)} 后开练`);
  if (screen !== 'lesson-room') return;
  change('lesson-phase', live ? '场次关闭倒计时' : '距离开练');
  change('clock', count((live ? room.end : room.start) - time));
  visible('play', live);
  if (video.readyState > 0) change('lesson-progress', `${count(position * 1000)} / ${count(data.duration)} · 按顺序跟练，不能快进`);
  const chapter = !live ? -1 : (data.demo ? [0, 20] : chapterStarts).findLastIndex((start) => position >= start);
  [...$('chapters').children].forEach((item, index) => {
    if (index === chapter) item.setAttribute('aria-current', 'step');
    else if (item.hasAttribute('aria-current')) item.removeAttribute('aria-current');
  });
}

function play() {
  if (!room || now() < room.start || now() >= room.end) return;
  if (!video.hasAttribute('src') || video.error) {
    position = data.progress / 1000;
    video.src = mediaUrl(room.start);
  }
  video.play().then(() => {
    if (screen !== 'lesson-room') return;
    visible('video-cover', false); visible('toggle-play', true); change('toggle-play', '暂停一下');
  }).catch(() => change('lesson-note', '播放没连上，点一下重试。'));
}

$('enter').onclick = enter;
$('seat-map').onclick = () => dialog.showModal();
$('reserve').onclick = () => studio ? studio.reserve() : reserve(picked);
$('open-lesson').onclick = openLesson;
$('return-seat').onclick = async () => { video.pause(); await poll(); if (room) { save(data); show('studio'); } };
$('release').onclick = leave;
$('leave').onclick = leave;
$('back').onclick = () => { show('studio'); poll(); };
$('play').onclick = play;
$('toggle-play').onclick = () => {
  if (video.paused) play();
  else { video.pause(); change('toggle-play', '继续跟练'); }
};
video.addEventListener('loadedmetadata', () => {
  if (Math.abs(video.duration * 1000 - data.duration) > 250) {
    video.pause(); video.removeAttribute('src'); video.load();
    visible('video-cover', true); visible('toggle-play', false);
    change('lesson-note', '视频时长和课程不符，请联系馆主。');
    return;
  }
  if (position > 0) video.currentTime = position = Math.min(position, video.duration - .05);
});
video.addEventListener('seeking', () => {
  if (screen === 'lesson-room' && Math.abs(video.currentTime - position) > .03) video.currentTime = position;
});
video.addEventListener('ratechange', () => { if (video.playbackRate !== 1) video.playbackRate = 1; });
video.addEventListener('timeupdate', () => { if (!video.seeking) position = video.currentTime; });
video.addEventListener('ended', poll);
video.addEventListener('pause', () => change('toggle-play', '继续跟练'));
video.addEventListener('contextmenu', (event) => event.preventDefault());
video.addEventListener('error', () => {
  if (screen !== 'lesson-room') return;
  visible('video-cover', true); visible('toggle-play', false); change('lesson-note', '视频暂时没连上，可以再试一次。');
});
$('soundscape').onchange = async (event) => {
  try { await ambience.set(event.target.value); }
  catch { event.target.value = 'off'; }
};
$('preview-open').onclick = () => { $('preview-dialog').showModal(); $('preview-video').play().catch(() => {}); };
$('preview-dialog').onclose = () => $('preview-video').pause();
for (const button of document.querySelectorAll('[data-key]')) {
  button.onpointerdown = (event) => { button.setPointerCapture(event.pointerId); studio?.press(button.dataset.key, true); };
  button.onlostpointercapture = () => studio?.press(button.dataset.key, false);
}
for (const button of moods) button.onclick = async () => {
  moods.forEach((item) => { item.disabled = true; });
  try {
    const { mood } = await api('checkin', { start: doneStart, mood: button.dataset.mood });
    moods.forEach((item) => item.setAttribute('aria-pressed', String(item.dataset.mood === mood)));
    change('stamp-note', `记下了：${mood}。`);
  } catch { moods.forEach((item) => { item.disabled = false; }); change('stamp-note', '没存上，可以重试或直接回场馆。'); }
};

try {
  const saved = JSON.parse(sessionStorage.getItem('taichi-3d') ?? 'null');
  const next = await api('state');
  update(next);
  if (next.mySeat) {
    enter(); save(next);
    if (saved?.inLesson && saved.start === next.starts) openLesson();
  } else if (saved && now() >= saved.end) { room = saved; await finish(); }
} catch { change('schedule-note', '场馆暂时连不上，会自动重试。'); }
setInterval(poll, 2500);
setInterval(tick, 300);
document.addEventListener('visibilitychange', () => {
  studio?.active(screen === 'studio' && !document.hidden);
  if (document.hidden) video.pause();
  else poll();
});
