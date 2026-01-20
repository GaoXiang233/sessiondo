## Task: 初始化浏览器扩展工程骨架（MV3）
Task ID: d7f20b0b

**Goal**
- 建立可开发/可构建/可加载的 Chrome/Edge（MV3）扩展工程骨架，为后续功能迭代提供稳定基础。

**Scope**
- In：MV3 `manifest.json`、background service worker、content scripts、扩展 UI（独立页面或 popup/sidepanel 其一）与基础路由/导航、开发与构建脚本。
- Out：任何业务功能（采集/搜索/导出等）。

**Acceptance Criteria**
- 提供可运行的开发与构建命令（例如 `npm run dev` / `npm run build`）。
- 构建产物可在 Chrome/Edge 以“加载已解压的扩展程序”方式正常加载，无明显报错。

**Verification Steps**
- `npm install`
- `npm run build`
- 打开 `chrome://extensions` → 打开开发者模式 → 加载构建产物目录 → 确认扩展可启用且无报错。

**Notes/Risks**
- 需尽早确定 UI 载体（popup / sidepanel / 独立扩展页）以减少后续返工。

## Task: 定义数据模型与 IndexedDB 存储层
Task ID: a61b05bb

**Goal**
- 定义对话/消息/标签/收藏/备注的数据模型，并实现 IndexedDB 存储层（含基础 CRUD）。

**Scope**
- In：DB schema、数据访问层（可选封装为 repository/service）、必要的迁移策略。
- Out：搜索索引与 UI 展示。

**Acceptance Criteria**
- 能写入与读取：对话列表（按更新时间倒序）、单对话详情（消息流）、标签集合、收藏状态、备注。
- 数据结构支持保存：`platform`、`source_url`、`title`、`created_at`、`updated_at`、消息 `role/content/created_at` 等。

**Verification Steps**
- 手动：在扩展后台（service worker）或扩展页中执行一组插入/查询操作，确认 IndexedDB 中数据正确可读。
- 手动：插入 1 个对话（含多条消息）后，在 DevTools Application → IndexedDB 中可见记录。

**Notes/Risks**
- 预留后续搜索索引字段（例如扁平化全文字段、token/片段缓存），避免二次迁移成本过高。

## Task: 实现增量采集与去重写入管道
Task ID: c21d5411

**Goal**
- 建立“content script 采集 → 消息传递 → 后台去重 → 批量写入”的通用管道，支持节流与增量更新。

**Scope**
- In：采集触发（MutationObserver + 节流）、消息规范化、去重策略（避免 DOM 重渲染造成重复保存）、批量写入队列。
- Out：具体平台 DOM 选择器与解析规则（由各平台适配任务完成）。

**Acceptance Criteria**
- 在任一已接入平台上，连续对话产生的新增消息能被增量保存，且不会重复保存。
- 采集频率可配置（默认 2–3 秒节流）。

**Verification Steps**
- 手动：打开支持站点并进行 5 轮对话，刷新页面/滚动触发重渲染后，存储中消息条数不应倍增。
- 手动：在扩展日志中观察“新增写入/重复跳过”的计数符合预期。

**Notes/Risks**
- Preflight 指定“标题+时间”为对话唯一键较脆弱，建议同时持久化 `source_url` 并在去重中优先使用（不改变对外展示即可）。

## Task: 实现悬浮提示与采集状态反馈
Task ID: e4a2a00e

**Goal**
- 在被采集页面提供轻量“悬浮提示”，反馈采集开始/进行中/异常状态。

**Scope**
- In：悬浮 UI（可关闭）、样式隔离（避免污染页面）、多站点兼容。
- Out：复杂通知中心或历史日志 UI。

**Acceptance Criteria**
- 首次检测到可采集页面时展示“已开始记录”（或同等含义）提示；可在设置中关闭。
- 采集失败（解析异常/权限不足）时可提示一次，不频繁打扰。

**Verification Steps**
- 手动：在 1 个支持站点打开对话页，确认提示出现；在设置中关闭后不再出现。
- 手动：模拟异常（例如禁用权限/人为抛错）时提示出现且不刷屏。

**Notes/Risks**
- 注意 Shadow DOM / CSS 命名空间隔离，避免与站点样式冲突。

## Task: 平台适配：ChatGPT 对话解析
Task ID: 20b5e279

**Goal**
- 支持在 ChatGPT 网页端解析对话标题与消息流，并接入通用采集管道。

**Scope**
- In：站点匹配与选择器、消息角色识别、文本与代码块提取、source_url 记录。
- Out：跨标签页同步、批量抓取历史全部对话。

**Acceptance Criteria**
- 在 `https://chatgpt.com/*` 的对话页可稳定采集 user/assistant 消息与代码块。
- 能产出可展示的 `title`（允许为空时使用“未命名对话”）。

**Verification Steps**
- 手动：在 ChatGPT 连续对话 3 轮，检查本地存储与 UI 详情页中消息顺序与角色正确。
- 手动：包含代码块的回复在导出/详情页中保持 ``` 结构或等价结构。

**Notes/Risks**
- DOM 结构可能变化，需做选择器冗余与容错（例如多版本选择器）。

## Task: 平台适配：Claude 对话解析
Task ID: 06fbcb68

**Goal**
- 支持在 Claude 网页端解析对话标题与消息流，并接入通用采集管道。

**Scope**
- In：站点匹配与选择器、消息角色识别、文本与代码块提取、source_url 记录。
- Out：跨 workspace/项目空间的高级语义结构解析。

**Acceptance Criteria**
- 在 `https://claude.ai/*` 的对话页可稳定采集消息流，且去重逻辑生效。

**Verification Steps**
- 手动：在 Claude 连续对话 3 轮，刷新页面后不应重复写入历史消息。

**Notes/Risks**
- 注意站点可能使用虚拟列表/延迟渲染，解析需考虑滚动或分段加载。

## Task: 平台适配：Gemini 对话解析
Task ID: 4902808d

**Goal**
- 支持在 Gemini 网页端解析对话标题与消息流，并接入通用采集管道。

**Scope**
- In：站点匹配与选择器、消息角色识别、文本与代码块提取、source_url 记录。
- Out：账号切换、多语言 UI 的全覆盖适配。

**Acceptance Criteria**
- 在 `https://gemini.google.com/*` 的对话页可稳定采集消息流并正确区分 user/assistant。

**Verification Steps**
- 手动：在 Gemini 连续对话 3 轮，确认消息被采集并可在本地 UI 中查看。

**Notes/Risks**
- Google 站点可能有严格 CSP/隔离策略，避免注入非必要脚本，优先纯 DOM 观察。

## Task: 平台适配：DeepSeek 对话解析
Task ID: 00a95a51

**Goal**
- 支持在 DeepSeek 网页端解析对话标题与消息流，并接入通用采集管道。

**Scope**
- In：站点匹配与选择器、消息角色识别、文本与代码块提取、source_url 记录。
- Out：与 DeepSeek 账号系统/会话列表的深度集成。

**Acceptance Criteria**
- 在 `https://chat.deepseek.com/*` 的对话页可稳定采集消息流并进行增量保存。

**Verification Steps**
- 手动：在 DeepSeek 连续对话 3 轮并刷新页面，确认无重复写入且详情页可正确渲染。

**Notes/Risks**
- 站点 DOM 变更风险高，需快速热修复路径（选择器版本化/开关）。

## Task: UI：对话列表与详情页（基础渲染）
Task ID: 22d880ec

**Goal**
- 提供基础可用的 UI：对话列表（倒序）与对话详情（消息流），并支持跳转回原对话。

**Scope**
- In：列表/详情布局、平台与更新时间展示、消息角色样式区分、代码块等宽展示与复制按钮、source_url 跳转。
- Out：高级主题/动效、复杂信息架构优化。

**Acceptance Criteria**
- 列表按 `updated_at` 倒序展示，显示平台与更新时间。
- 详情页展示消息流，User/Assistant 样式区分明显；代码块可复制。
- 支持“打开原对话”（打开 `source_url`）。

**Verification Steps**
- 手动：采集至少 2 个平台对话后，打开扩展 UI 验证列表与详情展示正确。
- 手动：在详情页复制代码块，粘贴后格式可用。

**Notes/Risks**
- UI 需能处理长对话（后续可在搜索/性能任务中引入虚拟列表）。

## Task: UI：搜索与过滤（平台/时间/收藏/标签）
Task ID: 72e16bb9

**Goal**
- 实现全文搜索（标题+消息内容）与基础过滤（平台/时间范围/收藏/标签），并在结果中展示命中片段。

**Scope**
- In：搜索输入、结果聚合（按对话聚合）、命中高亮、过滤器 UI 与查询逻辑。
- Out：v0.2 的 AND/OR、分词、代码块优先等高级检索（可作为可选实现）。

**Acceptance Criteria**
- 支持关键词搜索，结果按对话聚合展示，并显示命中片段。
- 支持平台/时间范围/收藏/标签过滤的组合查询。
- 在 10k 消息量级下常用查询可在可接受时间内完成（优先本地索引命中；若不做索引需说明限制）。

**Verification Steps**
- 手动：构造包含关键词的多对话数据，搜索可命中并高亮。
- 手动：启用过滤器后结果数量应变化且符合预期。

**Notes/Risks**
- 若 MVP 仅用 contains 扫描，性能可能不达标；可评估引入本地全文索引库并增量更新索引。

## Task: UI：标签管理、收藏与备注
Task ID: 66681c40

**Goal**
- 实现轻量整理能力：标签（≤20）、收藏、备注，并可在详情页操作。

**Scope**
- In：标签 CRUD（新建/重命名/删除）、对话多标签绑定、收藏切换、备注编辑与保存。
- Out：层级标签、批量操作（v0.2）。

**Acceptance Criteria**
- 可创建/管理标签，且可给对话打多个标签（上限与校验生效）。
- 可对对话设置收藏与备注；列表与过滤可按收藏/标签工作。

**Verification Steps**
- 手动：创建 2 个标签并分别绑定到不同对话；通过标签过滤可命中对应对话。
- 手动：对某对话加收藏与备注，刷新 UI 后仍存在。

**Notes/Risks**
- 需要与搜索/过滤共享查询条件与状态，注意状态管理避免耦合过高。

## Task: 导出：Markdown/JSON（单对话）
Task ID: e816a904

**Goal**
- 支持将单个对话导出为 Markdown 与 JSON，满足 PRD 示例结构。

**Scope**
- In：导出文件生成、文件名规则、Markdown 格式（含平台/URL/时间范围/按角色分段/代码块）、JSON 完整数据结构。
- Out：多对话批量导出（v0.2）、PDF/HTML（后续）。

**Acceptance Criteria**
- Markdown 导出结构与 PRD 附录一致（允许细节微调但需稳定、可读）。
- JSON 导出包含可复用的完整数据（对话元信息 + 消息流 + 标签/收藏/备注）。

**Verification Steps**
- 手动：在详情页导出 Markdown 与 JSON，打开文件检查内容完整、顺序正确。
- 手动：包含代码块的对话导出后代码块能被正确渲染（Markdown fence 完整）。

**Notes/Risks**
- 文件名需做安全处理（去除非法字符），并建议包含平台与日期以便管理。

## Task: 设置页：站点启用与权限管理
Task ID: 31929df6

**Goal**
- 提供设置页：启用/禁用自动采集与提示，并对各站点启用进行权限管理（可选 host permissions）。

**Scope**
- In：设置项持久化、可选站点权限申请/撤销、站点启用开关。
- Out：云同步设置（v1.0）。

**Acceptance Criteria**
- 支持开关：自动采集（默认开）、悬浮提示（默认开）、导出默认格式等（按 PRD）。
- 站点权限采用 `optional_host_permissions` + 运行时申请，初始建议包含：
  - `https://chatgpt.com/*`
  - `https://claude.ai/*`
  - `https://gemini.google.com/*`
  - `https://chat.deepseek.com/*`
- 未授权站点不进行采集，且 UI 给出明确提示。

**Verification Steps**
- 手动：在设置页关闭自动采集后，页面对话不再新增写入。
- 手动：撤销某站点权限后进入该站点，不应采集且提示权限不足。

**Notes/Risks**
- 需要处理权限变更后的运行态（例如已注入 content script 的页面如何提示/停止）。

## Task: 隐私与权限声明文档（MVP）
Task ID: 28cbf9f7

**Goal**
- 补齐 MVP 所需的隐私与权限说明，降低合规与上架风险。

**Scope**
- In：隐私政策草案、权限说明（为什么需要 host permissions）、不上传声明、可选匿名统计默认关闭说明。
- Out：商业化条款与团队版协议（v1.0）。

**Acceptance Criteria**
- 仓库内提供可阅读的文档（例如 `PRIVACY.md` / `docs/privacy.md`），明确：
  - 默认不上传对话内容
  - 收集/存储的数据类型（对话/标签/备注等）
  - 权限用途与最小化策略
  - 用户如何清空数据与撤销权限

**Verification Steps**
- 手动：检查文档覆盖上述要点且与实现一致（尤其是“默认不上传”与可选统计默认关闭）。

**Notes/Risks**
- 文档必须与实际行为一致；若后续引入任何联网能力需同步更新并弹窗征得同意。

## Task: 单元测试：存储/搜索/导出核心逻辑
Task ID: 183229e8

**Goal**
- 为核心纯逻辑（存储层、去重、搜索、导出）补齐可重复的单元测试，作为并行开发护栏。

**Scope**
- In：测试框架接入（例如 Vitest）、核心模块测试用例、CI 友好的 `npm test`。
- Out：端到端自动化（浏览器驱动）测试（可后续扩展）。

**Acceptance Criteria**
- 至少覆盖：
  - 去重：同一消息重复输入不产生重复记录
  - 导出：Markdown 结构、顺序、代码块 fence 正确
  - 搜索：关键词命中与过滤组合逻辑正确
- 本地可运行：`npm test` 通过。

**Verification Steps**
- `npm test`

**Notes/Risks**
- IndexedDB 在测试环境可用性需处理（可用 mock 或抽象存储接口）。

