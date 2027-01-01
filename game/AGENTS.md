本工程在用户电脑上由本机 Hub 命令行制作，`<hub-cli>` 的实际命令名、本地保存封面、试玩回执进度、交付与读结果规则见插件技能 `game-workbench-cli`；工程内 `<hub-cli>` 命令参数与素材请求结构以本工程 `.agents/skills/` 为准。每轮 `<hub-cli> playtest` 结束，主对话立即用回执的 `chatMessage` 发本轮结论和一张截图，再继续验收；目检使用本机原图。
豆包工作台只为可预先枚举的固定文案生成配音，使用 `liko-assets`（`references/tts.md`）和 Hub 素材任务。无法在发布前枚举的文案（如玩家实时输入和运行时 AI 回答）保留为文字或字幕。用户请求实时朗读时，说明该能力暂不可用，并继续处理固定配音。
新游戏首个稳定版本通过 `pnpm run check` 和 `pnpm exec tsc --noEmit` 后，执行 `<hub-cli> save-version --prepare-cover --directory "<工作区>"`。命令从本地检查点提交项目封面任务，可用 `--cover-context` 简述已实现的玩法、场景和美术风格；提交后运行适用的试玩验收，封面并行生成。后续普通保存用 `<hub-cli> save-version` 保存可恢复的本地源码检查点。
只读诊断交付结论，纯试画交付候选图。正式修改游戏后，按工程 AGENTS.md 的路由完成适用验收，用 `<hub-cli> preview-local` 收取已有封面任务并构建单文件 HTML，用 `present_files` 单独展示这张文件卡，最终正文只用纯文字；本地交付不上传试玩版本。
规格制定、编排与运行验收遵循 `.agents/local-workflow.md`，其中规则优先于各 Skill 的冲突要求。

当前工作区不提供云存档与实时联机（seastar-net）、飞书文档导入、原生小游戏迁移/发布及原生项目开发验收。
这些能力的路由不适用，不读取或安装对应 Skill。仅受影响的步骤报告能力不可用，其余可独立完成的工作继续。
参考视频或录像附件用 liko-video-to-game。未读取的飞书文档请说明信息缺口。

# Liko 2D 游戏项目

本项目基于 `@seastar/liko`（PixiJS v8 扩展）+ TypeScript + Vite。技能位于 `.agents/skills/`，按改动类型就近直达对应入口，不走多余交接：

## 路由

| 改动类型 | 入口技能 | 职责边界 |
| :--- | :--- | :--- |
| **T0 新建 / 改向 / 新大场景或大模块 / 断点续做 / 阻断升级** | `liko-plan`（空骨架 + 已确认 `--brief` 且无外源/歧义时可直进 `liko-design`；断点直切缺口技能） | 锁定长期作者硬边界与范围后交 `liko-design` 产出或局部修订唯一 `docs/game-spec.md`（不改源码；新大场景文末追加独立段）；核对后零等待并行推进 `liko-assets` ∥ `liko-dev`（具体分批、协议字段与 Subagent 派发遵循 `liko-assets`）。 |
| **T1 玩法增量**（沿原规则加怪/加关/加构筑/改谜题） | `liko-design` → `liko-dev` | 把关增量规则、尺度与素材意图（通常不改 `docs/game-spec.md`，仅新增 `sceneId` 时补 `scenePerspectives`），按需并行 `liko-assets`；机制、数值与外观全说死且无新规则决策时可跳过 `liko-design`。 |
| **T2 素材替换 / 直述新增 / 纯试画** | `liko-assets`（→ `liko-dev`）；已有落盘 `assets://<id>` 直接换绑直入 `liko-dev` | 由 `liko-assets` 按显式范围生成、直采、标注并质检落盘（纯试画止步 `liko-assets` 且隔离线上 ID；正式入游后交 `liko-dev` 一次性校准绑定，不回写 `docs/game-spec.md`）。 |
| **T3 工程微调**（修判定/输入/布局/手感/调参） | `liko-dev` | 简单修改按 `liko-dev` 判断，静检通过直接交付，其余修改定向试玩。仅当明确改动 `docs/game-spec.md` 首节 `## 作者硬边界` 的锁定条目时，切入 `liko-design` 局部修订该条。 |
| **飞书文档 / 参考视频输入** | `liko-feishu-to-game` / `liko-video-to-game` | 归档正文或拆解视频并目检关键帧至 `docs/sources/`（100% 纯文本 + CDN URL，禁留本地二进制原件），CLI 不可用时按缺口降级推进。 |
| **实机验收与现象不明排障** | `liko-playtest` | 需试玩的改动通过 `pnpm run check && pnpm exec tsc --noEmit` 后实机验收。现象不明时先实机复现目检再归因分流。 |

## 核心底线

- **三层事实与跨轮优先级**：`docs/sources/` 只读存原始输入（100% 纯文本 + CDN URL，禁放二进制图片/视频）；`docs/game-spec.md` 定位为首建蓝图与长期宪法（唯一归 `liko-design` 维护，首版 `#assets` 进入可运行成品态后自动降格为历史基线）；成品期存量素材与绑定以源码 `assets://` 实际引用 + 磁盘 `assets/*.json` 为唯一真源；跨轮冲突一律按「同一作用范围内，最新明确决定覆盖旧决定」裁决。
- **作者硬边界最高优先**：作者明确要求的题材、规则、关数、静音等约束（写在 `docs/game-spec.md` 首节 `## 作者硬边界`）为一票否决项，不可被通用建议覆盖。
- **工程与文件边界**：严禁修改 `src/main.ts`、`vite.config.ts` 与 `src/channels/`；业务 `src/` 全归 `liko-dev`——`src/config.ts` 为引擎唯一视口真源（`app.width/height`），HTML UI 主题色板与字体归 `src/ui/base.css` 的 `:root` CSS 变量，`src/data/style.ts` 仅作 `liko-dev` 按需维护的内部视听常量模块（零死字段），玩法数值放 `src/data/balance.ts`，`config.data` 仅放扁平薄响应式状态。
- **素材生产边界**：`liko-assets` 仅按上游本次显式指派范围生产（不盲扫整份规格历史素材表），**彻底不写 `docs/game-spec.md`**，全部交付结果与降级/恢复记录统一收口到 `docs/assets-summary.md`；业务引用一律用静态 `assets://<id>`（不硬编码 CDN 或 Base64）；纯程序化作品跳过 `liko-assets`。
- **薄工具优先与界面文案**：直接消费 `@seastar/liko` 原生节点（`Sprite`/`PosterAnimation`/`Graphics`/`ParticleContainer`/`UiScript`）并按需复用 `src/lib/` 薄微模块，不叠黑盒代理；面向玩家的展示文案尽量避免“游戏/小游戏”，按钮使用“开始”“重新开始”等自然表达。
- **诚实交付**：区分实测通过、发现问题与未测路径；不把未实测的手感、听感或未走到的波次写成已验证。

## 已有游戏续改

沿用本作实际入口、配置、已加载的样式表和检查脚本。缺少新版示例文件不代表要重新首建。
规格按原章节增量维护，不调用首建命令。保留现有资源引用和旧检查器使用的字段。
修改已有视觉反馈和手感直接交给 `liko-dev`。
