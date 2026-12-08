const message = document.querySelector('#message');
const table = document.querySelector('#sessions');
const dates = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'short' });

document.querySelector('#login').addEventListener('submit', async (event) => {
  event.preventDefault();
  table.hidden = true;
  message.textContent = '正在查看统计。';
  try {
    const response = await fetch('/api/stats', { headers: { Authorization: `Bearer ${document.querySelector('#key').value}` } });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    const { eligible, returned } = data.returning;
    message.textContent = data.demo ? '演示场数据，与正式场馆分开。'
      : eligible ? `首访满 7 天的 ${eligible} 个浏览器中，有 ${returned} 个在首访后 7 天内再次进馆。`
      : '还没有首访满 7 天的访客，暂时无法统计 7 天回访。';
    const rows = data.sessions.map((session) => {
      const row = document.createElement('tr');
      for (const value of [dates.format(session.starts), session.joined, session.reached, session.stamped]) {
        const cell = row.insertCell();
        cell.textContent = value;
      }
      return row;
    });
    table.tBodies[0].replaceChildren(...rows);
    table.hidden = !rows.length;
  } catch (error) { message.textContent = error.message || '暂时无法读取统计。'; }
});
