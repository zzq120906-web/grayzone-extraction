本工程在用户电脑上由本机 Hub 命令行制作，`<hub-cli>` 指插件技能 `game-workbench-cli`「命令」给出的命令，参数和回执也查该技能。技能里的云端工具换成命令行：3D 规格按 `liko3d-game-spec` 在工程内编写，随模板 check 校验。素材任务用 `<hub-cli> assets` / `query` / `cancel`，`eval_game` 用 `<hub-cli> playtest`，由命令在本地构建并运行试玩。每轮结束，主对话立即用回执的 `chatMessage` 发本轮结论和一张截图，再继续验收。目检仍使用本机原图。
首次写 `assets --input` 请求时，加载插件技能 `game-workbench-cli`，按其中「素材请求」的 CLI 外层结构提交。
豆包工作台只为可预先枚举的固定文案生成配音，使用 `liko-tts-localize` 和 Hub 素材任务。无法在发布前枚举的文案（如玩家实时输入和运行时 AI 回答）保留为文字或字幕。用户请求实时朗读时，说明该能力暂不可用，并继续处理固定配音。
共享技能的 `save_version` 对应 `<hub-cli> save-version`。新游戏首个稳定版本通过静态检查后，执行 `<hub-cli> save-version --prepare-cover --directory "<工作区>"`。命令从本地检查点提交项目封面任务，可用 `--cover-context` 简述已实现的玩法、场景和美术风格。提交后运行适用的试玩验收，封面并行生成。普通 `<hub-cli> save-version` 只保存可恢复的本地源码检查点。
只读不保存、不交付。按工程 plan 完成适用验收后，用 `<hub-cli> preview-local` 收取已有封面任务并构建单文件 HTML，用 `present_files` 单独展示这张文件卡，最终正文只用纯文字。中途画面切片不作最终证据；本地交付不上传试玩版本。
所有新 3D 模型（含复杂静物和活动部件）都由 `liko3d-code` 按 `.agents/skills/liko3d-assets/references/model3d.md` 在游戏源码中直接程序建模。已有 GLB 按实物采用。
规格制定、编排与运行验收遵循 `.agents/local-workflow.md`，其中规则优先于各 Skill 的冲突要求。

当前工作区不提供云存档与实时联机（seastar-net）、飞书文档导入、原生小游戏迁移/发布及原生项目开发验收。
这些能力的路由不适用，不读取或安装对应 Skill。仅受影响的步骤报告能力不可用，其余可独立完成的工作继续。
参考视频或录像附件用 liko3d-video-to-game。未读取的飞书文档请说明信息缺口。
自走棋素材使用通用 new/remix 流程，不使用固定棋盘草图发布配方。

# Liko3D Public Lite

使用 `@seastar/liko3d`、Three.js、TypeScript 交付完整 3D 游戏，源码/素材写入项目。

**UI 文案**：用户可见的界面文字避免“游戏”（含“小游戏”），泛称使用“小应用”；按钮可用“开始”“重新开始”。
此规则只用于展示文案，不要求修改代码标识、注释或技术说明。

## 路由

只分析/Review/建议则只读（数值用 `liko-balance-tune(mode=inspect)`）；只试玩用 `liko3d-playtest`；
只静态检查/构建用 `liko3d-check`；明确仅素材入库用 `liko3d-assets → liko3d-check(mode=assets)`。
飞书/Lark wiki/docx 链接为需求来源且工程已安装对应技能时：`liko3d-feishu-to-game` → `liko3d-plan`。宿主不提供的来源只使用用户已给的文字或图片，不声称已分析。
其余开发均由 `liko3d-plan` 编排到最终验收。开发首条 commentary 后立即执行工具，不以方案或
scaffold 作为完成。进度只说明阶段变化、重要发现和阻塞，不复述工具日志。

## 引擎边界

- 引擎固定为 3D，禁止混入 `@seastar/liko`、Pixi、Liko Script/scene JSON/RigidBody/Tween。
  明确改成 2D 返回 `ENGINE_MIGRATION_UNSUPPORTED`，建议新建项目。
- 只用 `template-config.json` 安装的 Skill；共享能力不带入其他引擎的示例或生命周期。
- `main.ts`、`vite.config.ts`、`scripts/` 由模板持有。App3D/Renderer/Canvas/主循环由
  `createGame(config, createLevel)` 持有；业务通过 LevelContext.app 工作。
- config 固定 `defineGameConfig({app,manifest,ui,initialUi,data,dataSchema})` 字面量结构和虚拟
  manifest 注入，遵循引擎 `DataSchemaField`，不重定义协议。玩法字段/事件/数值可扩展；
  `level.ts` 实现或转发 Level，其他模块按复杂度拆分，不强制空目录或抽象。
- 文件型素材先经平台生成/采用/上传，`assets/` 保存 descriptor；媒体只用静态、扁平
  `assets://<id>`，禁止直接引用本地媒体路径或 CDN，不将素材二进制、Base64 或还原脚本纳入源码。
  离线发行由平台打包处理，能力缺失时报告阻塞，不自行绕过。网络 API 不当素材；HTML 使用 `?raw`。
- 激励广告、内购等只在部分渠道提供的功能，以及渠道独有的界面、流程与素材（`assets://channels/<渠道>/<id>`，扁平 ID 规则的唯一例外）放 `src/channels/<渠道>/` 与 `assets/channels/<渠道>/`，公共代码只经 `src/channels` 入口读取，规则见 `seastar-runtime` 的多渠道参考。
- 3D 实体按 liko3d-game-spec 分工：程序造型、骨架和动作直接交 code；用户指定的已有 GLB 交 liko3d-assets 采用，最终效果交 playtest。
  复杂刚体/关节/堆叠用成熟库。plan 只为已决策能力增补运行依赖和 lockfile。

## 质量

- P0 包含核心循环、清楚首帧、HUD、桌面/触屏、目标、胜负/完成、重开和分层反馈。
  spec 定义体验锚点，code 实现，playtest 验证；明确展示/背景不强加战斗或胜负。
- config/level 的 `LIKO3D_TEMPLATE_SCAFFOLD` 必须替换删除。规则读 app.data；
  重开保留调参。每条资源/监听/异步创建路径须有清理 owner。
- 由 `liko3d-plan` 决定验收范围：新建先做画面切片，最终源码默认只验横屏桌面与竖屏触控；切片不能作交付证据。patch/level 默认只做 check，用户明确要求试玩时再验受影响行为。只读任务不保存、不发布。
- 有修改由 check 调用 `save_version`。`checkpoint` 表示源码可恢复，`preview` 表示已有可玩预览。需要运行验收时必须验证本次构建；宿主需要单独发布的，在全部适用验收通过后只发布一次。
- 工具运行中、源码变化、未保存或仍有必验证据缺口时不得宣称通过。实际试玩 PASS 才附 1～3 张本轮截图，用工具返回的 URL 或本地绝对路径，不内嵌图片或重复试玩链接。
- 不启动常驻本地开发服务器。

按需加载引用，交接只传变化和已验证事实，不重复全文或制造形式化步骤。
需求事实：当前用户要求 > game-spec > design context；实现/素材事实：实际消费与 descriptor。
二者冲突须 amend/replan，不让错误源码覆盖用户需求；API 以安装版本声明为准。
