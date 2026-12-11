# Atoms Demo — AI 应用生成器

ROOT 全栈岗位笔试项目（黄平）。一个可运行的 Atoms Demo：通过智能体驱动的方式完成代码（应用）生成，并将生成的应用以可视化网页形式展示。

- **在线地址**：https://37oxnvy9beuhx756mo5.traesite.cn （public）
- **源码**：https://github.com/swaghp/atoms-demo-hp

## 功能

- **AI 团队三段式生成**：Team Leader「Mike」流式拆解 brief → 后端规划生成**数据模型**（受限 DSL）→ 工程师「Alex」按表名契约流式生成 React 组件（JSX），工作区呈现委派行与「工作进度」步骤卡
- **前后端生成 + 独立链接**：生成的应用带真实数据库（每应用独立 SQLite 库 + 通用 CRUD API），预览与分享页同源读写；每个应用拥有独立分享链接 `/apps/:id`，打开即可用
- **亮点四件套**：分享链接（复制+新窗口）、版本历史与一键回滚（每次生成自动快照）、导出代码包（zip，含 CDN 自包含页面）、生成报告与成本估算
- **Atoms 风格首页**：浅色暖白主题 + 大 composer（@Alex 高亮提及、Build/Plan 下拉、Enter 一键生成并自动开始）
- **移动端适配**：工作区「对话/预览」Tab 切换（生成完成自动切预览）、safe-area 与软键盘处理
- **Plan 模式**：只出方案不写代码（Mike 单独输出执行 brief）
- **多轮迭代**：在已有应用上继续对话修改（带当前代码与数据模型上下文）
- **生成控制**：中止生成、失败重试、超时（120s）+ 指数退避重试、JSX 校验失败自动修正
- **体验细节**：耗时与 token 统计、模型切换（deepseek-chat / deepseek-reasoner）、预览工具栏（分享/导出/历史/刷新/新窗口/全屏）、代码复制、示例 prompt、快捷键（Enter 发送）、Toast 反馈、项目重命名

## 技术栈

| 层 | 选型 |
|---|---|
| 前端 | React 18 + Vite + TypeScript + Tailwind CSS |
| 后端 | Node.js 20 + Hono（REST + SSE 流式） |
| 数据库 | sql.js（SQLite 纯 WASM，文件持久化于 TMPDIR） |
| LLM | DeepSeek（deepseek-chat，OpenAI 兼容 API，服务端调用） |
| 部署 | trae-deploy FunctionWeb（单进程 Node 20，公网访问） |

## 本地运行

```bash
npm install
cp .env.example .env   # 填入 DEEPSEEK_API_KEY
npm run dev            # 前端 5173 + 后端 8000（/api 代理）
```

生产构建与启动：

```bash
npm run build          # client → dist/public，server → dist/server.js
npm start              # node dist/server.js（默认端口 8000，PORT 可覆盖）
```

## 实现思路与关键取舍

**生成产物选择 React JSX（而非单文件 HTML / vanilla JS）**：更贴近 Atoms 的产物形态，组件化能力更强。为了控制复杂度，采用「固定模板 + 生成的 JSX + Babel standalone 浏览器转译」方案：宿主打包 React/ReactDOM/Babel 的 UMD 到 `/vendor/`（不依赖外部 CDN），生成物只是纯 JSX 代码块，iframe `srcdoc` 渲染。这样免去了 esbuild-wasm 编译管线，渲染机制与单文件 HTML 方案一样简单。

**前后端生成的「受限 DSL」设计（核心取舍）**：生产环境不能执行任意 AI 生成的服务端代码，因此后端能力收敛为**数据模型 DSL**（表/字段白名单），由服务端内置引擎解释执行——生成应用获得真实的 CRUD API 与独立数据库，同时天然安全（无 eval/无任意代码）。LLM 编排为「DSL 先行」：先规划数据模型，再把它作为**表名契约**传给工程师生成代码，保证代码与数据层一致。生成应用的分享链接 `/apps/:id` 与主站共存于同一部署实例。

**数据库选 sql.js（纯 WASM）而非 better-sqlite3**：部署平台运行时为 Node 20 Linux，better-sqlite3 原生模块在远程构建中连续遇到 ABI 版本（NODE_MODULE_VERSION 127 vs 115）与 GLIBC 版本（需 2.33）不匹配，三次部署失败后改为 sql.js，零原生依赖、跨环境稳定。代价：数据库常驻内存、每次变更全量写回文件（数据量小，可接受）。

**持久化存 TMPDIR**：trae-deploy 文件系统不持久，重启/重新部署会重置数据。这是已知取舍：正常运行期间（含页面刷新）数据完整持久；实例重启后数据清空。如需跨重启持久，可换外部托管库（如 Turso/Neon）。

**流式生成（SSE）**：生成接口用 POST + SSE 流式返回 delta/done/error 事件（EventSource 仅支持 GET，故前端用 fetch + ReadableStream 解析）。

**多轮迭代**：把「当前 JSX + 新需求」作为上下文发给模型，返回修改后的完整 JSX，而非维护复杂的多文件项目状态。

## 当前完成程度

**已完成**：
- 核心主流程：新建项目 → 输入提示词 → 流式生成 → 实时预览（端到端验证通过）
- AI 团队三段式生成（Mike brief → 数据模型规划 → Alex 编码 + 工作进度步骤卡）、Plan 模式、Atoms 风格浅色首页
- 前后端生成 + 独立分享链接、亮点四件套（分享/版本回滚/导出/生成报告）、移动端适配
- 数据持久化、多轮迭代、中止/重试、token 统计、多模型、预览工具栏、示例 prompt、快捷键、Toast、重命名
- 部署上线（public）、功能测试报告（56 项用例全过）、代码审查报告（6 项问题均已修复）

**未做**（明确排除）：
- 多用户账号体系（笔试要求免注册）
- 生成应用的后端逻辑执行（仅受限数据模型 DSL，不执行任意代码）
- 多文件项目结构 / import maps、代码版本快照 diff 视图、WebContainer 浏览器内 Node
- 生产级代码沙箱安全加固（仅 iframe sandbox 隔离 + DSL 白名单）

## 如果继续投入时间，如何扩展（按优先级）

1. **持久化升级**：接入外部托管数据库（Turso/libSQL 或 Neon），解决实例重启丢数据
2. **多智能体编排深化**：进一步还原 Atoms 的 Agent 团队体验（如新增代码审查 Agent、并行子任务、多文件项目）
3. **生成应用能力升级**：支持生成多文件 React 项目 + import maps，或用 esbuild-wasm 浏览器内编译
4. **代码编辑面板**：查看/编辑生成的 JSX 后手动重跑
5. **版本快照与回滚**：每次生成存版本，可一键回退
6. **协作分享**：生成应用独立分享链接

## AI 工具使用

- **Trae CN**（本次开发主工具，AI 编程助手）：免费
- **DeepSeek 开放平台**（Demo 生成能力，按 token 计费，人民币充值 / 微信支付）
  - 充值记录：3 笔 × ¥10 = **¥30**（2026-12-10 ~ 12-11）
  - 累计消费：**¥48.19**（966 次请求 / 121,460,937 tokens，含平台赠送额度）

充值与用量截图（原图见 `docs/assets/billing-*.png`）：

| 用量看板 | 充值订单 |
|---|---|
| ![DeepSeek 用量看板](docs/assets/billing-1.png) | ![DeepSeek 充值订单](docs/assets/billing-2.png) |
