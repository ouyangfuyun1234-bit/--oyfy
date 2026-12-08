# 给 AI 助手的项目说明

> 这份文件是给 Codex、Claude Code、WorkBuddy 等 AI 看的项目规矩。
> 动代码前先读它，按这里的约定干活。

## 这是啥

慢慢练 · 松风堂：原创 3D 云太极馆。整点开练，100 席，10 分钟跟练。
产品背景和功能决策见 `PRD.md`，用户使用说明见 `README.md`。

## 技术栈

- Node.js 24+，ESM（`"type": "module"`）
- 服务端：`server.mjs`，用 Node 原生 http，没上 Express 之类的框架
- 前端：`public/` 下的原生 JS + CSS，3D 用 `three`（0.183.2）
- 数据库：SQLite，文件放 `data/`（已 gitignore）
- 测试：Node 内置 `node --test`，测试文件 `server.test.mjs`

## 常用命令

- 装依赖：`npm ci`
- 本地演示：`npm run demo`（会生成测试视频，用 4318 端口）
- 正式启动：`npm start`
- 跑测试：`npm test`
- 改完代码必须跑 `npm test`，5 个测试全绿才算完

## 目录结构

- `server.mjs` — 服务端全部逻辑：开课排期、占座、座位回收、正片权限、打卡、统计
- `server.test.mjs` — 服务端测试
- `public/index.html` — 页面结构
- `public/app.js` — 页面状态切换、占座交互、视频播放控制、和后端通信
- `public/studio.js` — 3D 场景、程序建模的人物和动画、走动与坐姿过渡
- `public/ambience.js` — 馆内声音、进课程自动降音量
- `public/stats.js` — 统计后台页面逻辑
- `public/style.css` — 样式
- `scripts/make-demo.mjs` — 生成演示用山水测试片；SQLite 由 `server.mjs` 在启动时初始化
- `data/` — 演示视频和 SQLite 数据库，**不要提交**
- `.github/workflows/ci.yml` — 自动检查

## 规矩

1. **不要改 `data/` 里的东西**，那是运行时数据，已 gitignore
2. **不要提交视频、数据库、node_modules**，`.gitignore` 已经排除
3. **服务端时间一律按北京时间算**，跨午夜的课程分组有测试覆盖，别绕开 `server.mjs` 自己的时间函数
4. **占座和播放进度以服务端为准**，前端只是展示；不要在前端自己判定"完成了"
5. **不能加跳章、快进、连签、排行榜、聊天**，这是 PRD 明确不做的（见 `PRD.md` 的"这版明确不做的"）
6. 3D 人物是程序建模，不是真人扫描或动捕，别引入外部模型资源
7. 配置走环境变量（`LESSON_A_FILE`、`ADMIN_KEY`、`DB_FILE`、`SECURE_COOKIE`、`HOST` 等），不要把密钥写进代码或提交
8. 提交信息用中文，说清改了啥和为什么

## 改代码的流程

1. 先跑 `npm test` 确认基线是绿的
2. 改代码
3. 再跑 `npm test`，必须全绿
4. 提交前 `git status` 看一眼，确认没有误提交 `data/` 或视频
