# 文旅展示与知识竞赛平台详细开发文档

版本：V1.1｜日期：2026-12-07｜状态：首期需求确认及开发设计稿

本版根据需求确认：只有后台管理员登录；参赛者无需注册或登录，填写姓名和手机号后直接答题。其余事项由本方案确定为首期实施默认值；地区和地图使用原有福建文旅方向作为项目假设，具体素材、服务器资源与并发规模需在实施前核实。

## 1. 项目目标和交付范围

面向公众建设文旅网站，首页放置知识竞赛入口；同一后台负责文旅内容、竞赛题库、活动、成绩和账户。PC、手机均可使用。

**首期闭环：** 管理员维护首页及发布文旅内容 → 游客浏览内容并进入竞赛 → 填写姓名和手机号 → 直接参加个人异步答题 → 服务端保存并判分 → 用户查看成绩 → 管理员查询、导出数据。

**P0 必做：** 管理员登录与权限、免登录答题、首页配置、图文内容与媒体、单选/多选/判断题、手工组卷、活动发布、个人答题及恢复、计时、服务端判分、成绩管理及 CSV、操作日志、基础部署与备份。

**P1 后续：** 地图和城市下钻、批量导入题库、随机组卷、复杂统计、证书、错题本。首期采用福建文旅图文首页及城市分类，地图作为后续单独功能包。实时对战、主持人、问卷、支付、自由拖拽页面设计器均不在本期范围。

**首期业务决定：**

| 事项 | 首期执行规则 |
|---|---|
| 主题 | 以福建文旅为默认主题；首页展示城市、景区、非遗和文化内容；先图文展示，地图与城市地图下钻列入后续 |
| 报名 | 仅管理员登录；参赛者填写姓名、手机号后直接进入活动；不注册、不发短信、不收学号 |
| 模式 | 个人异步答题，题型为单选、多选、判断；活动支持开始/结束时间及答题时长 |
| 次数 | 同一手机号允许多次参与，后台保留每次记录；不验证手机号归属，不宣称一人一次 |
| 公布 | 默认交卷后显示分数，解析和公开排名默认关闭；活动可配置解析公开策略 |
| 管理 | 统一后台管理内容、题库、活动和成绩，超管可分配内容管理与竞赛管理权限 |
| 环境 | 以 4 核 4GB 为预算约束，实际剩余资源和并发能力上线前测量；图片及文案采用授权素材 |

为避免手机号未验证造成他人冒填并占用参与资格，首期不按手机号阻止重复参与。无短信验证意味着姓名与手机号不构成真实身份凭据，不能据此防作弊或作为严肃获奖资格依据。

## 2. 技术与开源组件

| 层 | 选型 | 具体职责 |
|---|---|---|
| 公众前台 | React + TypeScript + Vite + React Router | 首页、图文、活动、免登录答题与本浏览器答卷记录 |
| 管理端 | React + TypeScript + Vite + Ant Design | 固定菜单、表格、表单、上传、发布 |
| API | Node.js 维护中的 LTS + Express + TypeScript | 单体分模块，REST API、认证、权限、判分 |
| 数据库 | MySQL 8 + Prisma | 数据、索引、事务和迁移；同一实例可使用独立数据库 |
| 会话 | 服务端 session，存 MySQL | 不额外引入 Redis；实施时验证 session 存储依赖的 MySQL 兼容与维护情况 |
| 富文本 | Tiptap 社区功能 | 保存为经过校验与净化的内容；不做页面编辑器 |
| 文件 | 本地持久化 + Nginx | 图片上传与读取，后续可抽象对象存储 |
| 部署 | Nginx + systemd + MySQL | 两套静态构建、一套 API；不需要常驻 Vite |
| API 定义 | OpenAPI 3 | 前后端以接口文档为准 |

开发前锁定 Node LTS 版本、包管理器版本、所有依赖和 lock 文件。Windows/WSL 开发环境可使用本地或 WSL 中的 MySQL；生产 Debian 12 只作为参考环境，不改变已有服务，先检查冲突。

### 2.1 开源项目如何使用

| 来源 | 计划使用 | 明确不假设 |
|---|---|---|
| [Quizz](https://github.com/Lawndlwd/quizz) | 验证题目、答题交互及计分代码能否在 MIT 授权条件下选择性移植 | 其实时多人房间、SQLite 和目标的个人答题、MySQL 一致；不假设可直接接入。其内置题库另有许可 |
| [React 管理后台模板](https://github.com/itsyujay/react-admin-dashboard) | 验证模板的布局、侧栏、基础页面能否复用 | 模板不提供本项目的题库、权限、活动等业务 |
| [在线考试系统](https://github.com/lsgwr/spring-boot-online-exam) | 备选技术路线，参考完整考试流程；如选择整套 Java/Vue，则单独重做本项目选型 | 不与 Node 后端同时拼接，也不把 Java/Vue 代码直接作为 React/Node 模块 |

以上依据已确认规划书；尚未安装、运行或审计。实施第 0 阶段固定仓库 commit，检查 README、LICENSE、第三方素材许可、依赖版本和安全性；保留 MIT 版权及许可文件。评估竞赛代码迁移工作量，若改造成本高，则使用相同技术栈自行实现以下接口与规则，不引入不明授权代码。

## 3. 系统架构

```mermaid
flowchart TB
    U["游客与参赛者"] --> W["文旅与竞赛前台"]
    M["管理员"] --> A["统一管理后台"]
    W --> N["Nginx"]
    A --> N
    N --> S["Express API"]
    S --> D[("MySQL")]
    S --> F["图片存储"]
```

生产使用同域：`/` 前台、`/admin/` 后台、`/api/v1/` API、`/media/` 图片。两个前端构建为静态文件；1 个 API 进程访问 1 个数据库。模块边界为业务目录与接口，不是多个微服务。

建议仓库结构：

```text
project/
  apps/
    web/src/                 # 页面、路由、功能组件、API
    admin/src/               # 后台页面、菜单、表单、API
    api/src/
      modules/               # 按 auth、content、quiz 等划分
      middleware/            # 认证、授权、校验、错误处理
      infrastructure/        # 数据库、日志、文件存储
      jobs/                  # 到期结算任务
      app.ts
      server.ts
  packages/contracts/         # 不含答案和密钥的公开 DTO
  prisma/                    # schema、migrations、seed
  deploy/                    # nginx、systemd 模板、运维说明
  docs/                      # OpenAPI、授权记录、决策
  storage/uploads/           # 本地开发图片，不提交仓库
  package.json
  pnpm-workspace.yaml
  .env.example
```

模块内统一按 route/controller → service → repository 分层；校验和权限放在服务端；请求 DTO、数据库实体、公开响应 DTO 分离。导入的模板放到对应应用，清理演示登录和模拟数据；不要把单独的 SQLite 或外部项目用户表直接接入。

## 4. 角色、权限和访问规则

| 操作 | 公众/参赛者 | 内容管理员 | 竞赛管理员 | 超级管理员 |
|---|---|---|---|---|
| 浏览公开首页、内容和活动 | ✓ | ✓ | ✓ | ✓ |
| 填写姓名和手机号后参与 | ✓ | ✓ | ✓ | ✓ |
| 查看/继续本浏览器凭据授权的答卷 | ✓ | ✓ | ✓ | ✓ |
| 首页、文旅、素材管理 | - | ✓ | - | ✓ |
| 题库、活动、成绩导出 | - | - | ✓ | ✓ |
| 管理管理员和查看审计 | - | - | - | ✓ |

管理员账户可同时具有多个后台角色；所有管理接口在服务端验证 session 与权限。参赛者无用户账户；服务端签发浏览器答卷凭据，答卷接口仅对持有凭据且绑定该答卷的浏览器开放。答卷 ID、姓名和手机号均不是访问凭证。不存在和无权限统一返回 404，防止枚举。

## 5. 页面与路由

### 5.1 公众前台

| 路由 | 页面 | 接口/交互 | 异常与空状态 |
|---|---|---|---|
| `/` | 首页 | 请求首页配置、精选内容与推荐活动；导航、首屏、分类、精选、竞赛区、页脚 | 无活动显示“活动筹备中”；图片失败用占位图 |
| `/contents` | 内容列表 | 分类、地域关键词、分页；卡片展示封面、标题、简介 | 无结果提示调整条件；服务异常可重试 |
| `/contents/:slug` | 详情 | 标题、图集、正文、来源、位置、相关内容 | 草稿和下线内容返回 404；图片懒加载 |
| `/competitions` | 活动列表 | 筛选未开始、进行中、已结束 | 无数据展示空态 |
| `/competitions/:id` | 活动详情 | 显示规则及填写姓名、手机号入口 | 未开始/已结束按钮禁用 |
| `/competitions/:id/join` | 参与信息 | 姓名、手机号、隐私说明、开始答题 | 校验姓名与手机号格式，免注册免登录 |
| `/attempts/:id` | 答题 | 倒计时、题干、选项、答题卡、自动保存、手动交卷 | 保存失败可重试；到期停止编辑；刷新恢复 |
| `/attempts/:id/result` | 成绩 | 只显示符合发布策略的分数和解析 | 未公布提示公布规则 |
| `/my-attempts` | 本浏览器答题记录 | 列出当前浏览器凭据关联的记录 | 不支持换设备或清除浏览器数据后找回；不通过姓名和手机号查询 |

首页固定顺序：导航 → 首屏主视觉 → 文旅栏目 → 推荐内容 → 知识竞赛区 → 页脚；后台可更改内容、素材、排序、模块启用状态，不可任意拖拽。具体主题视觉等设计阶段确定。详情布局采用封面/图集、标题摘要、正文分段与侧栏信息；移动端侧栏降到正文后。

### 5.2 管理端

所有路由以前缀 `/admin/` 开始；后台必须做无权限页、操作确认和表单校验。排序默认 `updatedAt DESC, id DESC`；分页默认 20，上限 100。

| 路由 | 页面 | 主要操作 |
|---|---|---|
| `/admin/login` | 后台登录 | 管理员登录和登录失败提示 |
| `/admin/dashboard` | 工作台 | 公开内容数、活动数、参与数；根据权限显示 |
| `/admin/home` | 首页配置 | 修改主视觉、竞赛入口、推荐内容；保存草稿、预览、发布 |
| `/admin/contents` | 内容列表 | 分类、状态、关键词筛选，新建/编辑/发布/下线 |
| `/admin/contents/new`、`/:id/edit` | 内容编辑 | 标题、slug、分类、摘要、封面、正文、位置；预览 |
| `/admin/categories` | 内容分类 | 新增、重命名、排序、停用 |
| `/admin/media` | 图片素材 | 上传、列表、预览；引用中的文件禁止删除 |
| `/admin/questions` | 题库 | 筛选题型、分类、状态；新建、编辑、停用 |
| `/admin/competitions` | 活动列表 | 草稿编辑、预览、发布、结束、筛选 |
| `/admin/competitions/:id/edit` | 活动编辑 | 规则设置、选题、排序、分值、保存 |
| `/admin/competitions/:id/results` | 成绩 | 查看、筛选、详情、CSV 导出 |
| `/admin/users` | 管理员管理 | 新建/停用管理员、分配角色、重置密码 |
| `/admin/audit-logs` | 操作记录 | 时间、操作者、操作和对象过滤 |

## 6. 内容管理详细设计

### 6.1 内容字段与校验

| 字段 | 约束 | 说明 |
|---|---|---|
| title | 1–120 字符，必填 | 列表和详情标题 |
| slug | 1–120，小写字母、数字、连字符，唯一 | 首次保存后建议锁定；修改需考虑旧链接 |
| categoryId | 必填且分类启用 | 分类包含景区、文化、非遗等，由后台维护 |
| summary | 0–300 字符 | 列表摘要 |
| coverMediaId | 发布必填 | 已存在且为允许的图片 |
| body | 发布必填 | 允许白名单富文本，禁止脚本与危险 URL |
| status | DRAFT/PUBLISHED/OFFLINE | 下线不删除正文和媒体 |
| location | 可空；地图功能启用后录入 | 坐标系、经纬度、城市等，见第 8 节 |
| publishedAt | 服务端生成 UTC | 首次发布写入；下线再发布策略以需求为准 |

状态：DRAFT → PUBLISHED → OFFLINE → PUBLISHED；草稿允许保存不完整内容，发布时执行完整校验。已发布内容编辑采用**新草稿版本**，公开接口继续返回已发布版本，保存不会直接改变公开内容，点击发布后原子替换；预览必须验证管理员权限，不可暴露草稿给匿名用户。

首页设置也采用发布版本机制。竞赛入口的目标类型仅允许活动列表或有效的公开活动，使用内部路由，防止开放重定向。被推荐的内容下线后从公开响应剔除，后台显示引用已失效。

### 6.2 图片上传

允许 JPEG、PNG、WebP；默认单文件 5 MB、最多 20 张/次，是否调整由部署环境决定。服务端验证字节签名和 MIME，限制像素与解码内存；按随机名称保存，不使用原文件名作路径。首期不接受 SVG。上传成功先落临时文件，验证通过后原子移动并写媒体记录；失败清理临时文件。多媒体引用通过 `media_references` 维护，删除前检查公开版本和草稿版本；被引用则返回冲突。文件目录不执行脚本且不列目录。

## 7. 知识竞赛业务设计

### 7.1 题库

题目字段：分类、题型 `SINGLE`/`MULTIPLE`/`TRUE_FALSE`、题干、选项、正确选项、解析、状态 `ACTIVE`/`DISABLED`。选项至少 2 个，最多 10 个，每项非空、内容不重复；单选和判断恰好 1 个正确，多选至少 2 个正确，判断固定“正确/错误”两项。每题最多 2000 字、每选项最多 500 字，解析最多 5000 字；长度以服务端校验为准。题库题目允许编辑，但已发布活动的快照不变；存在引用的题目只可停用，不能硬删除。

### 7.2 活动规则与状态

创建草稿需填写名称、介绍、封面、时间、时长、公布策略和至少一道题；开始小于结束，时长为正整数秒，每题分值为非负整数，初版总分不超过 10000。支持手动选题和排序，发布前后台显示题数与总分。

持久状态：`DRAFT`（草稿）、`PUBLISHED`（已发布）、`ENDED`（人工结束）。公开显示状态根据服务端当前时间与持久状态派生：未开始、进行中、已结束。发布将题干、选项、正确答案、解析及分值保存为活动题目快照；发布后锁定时间、题目、计分及公布策略，避免参与前后内容改变。标题、介绍、封面可改并审计。如需修改规则，创建新活动；历史活动保持可追溯。人工提前结束时，事务记录 `effective_end_at`；所有未完成答卷到期以 `min(original_expires_at, effective_end_at)` 为准，不允许后续改答案，等待结算。

### 7.3 开始、保存与恢复

1. 页面向参赛者展示姓名、手机号用途、保存期限、活动规则及隐私说明；填写并确认后开始。姓名去除首尾空格，长度 1–50 字符；手机号按大陆手机号首期进行格式校验，例如 `^1[3-9]\d{9}$`，格式校验不验证归属和真实性。姓名、手机缺失或格式错误不得创建答卷。
2. 同一手机号可多次参加，**每一次主动点击开始是一次新答卷**；不得按手机号找回、覆盖或返回他人答卷。双击或网络重试只创建一次：前端每次开始生成新的随机 `Idempotency-Key`，同一次重试使用原 key，新一次主动参与使用新 key。服务端以 `UNIQUE(browser_session_id, competition_id, idempotency_key)` 去重；同一 key 配不同请求体返回 409，原请求仍在处理则返回 409 可重试；成功记录保留至少至答卷凭据过期。
3. 开始前通过 `POST /participant/session` 获取非登录浏览器凭据：服务端生成至少 256 位随机秘密，Set-Cookie `PARTICIPANT_SESSION`，HttpOnly、Secure、SameSite=Lax、Path=/api/v1、明确 Max-Age 为 90 天（从最后一次使用滑动续期）；数据库仅存哈希、过期时间和撤销状态。该凭据只管理本浏览器主动创建的答卷，无后台权限；重新初始化时已有有效 Cookie 原样沿用，不能覆盖导致记录丢失。状态变更接口校验 CSRF token 和 Origin；全站 HTTPS。用户看到“本浏览器可继续答题及查看结果，清除数据或更换设备无法找回”。
4. 服务端检查活动公开且在有效时间，在一个数据库事务中创建答卷和关联浏览器会话，并从发布时的活动快照复制题目、生成答卷题目 ID、持久化幂等记录；并发相同 key 最终只能有一个答卷，返回同一结果，且仅向相同有效浏览器凭据返回。答卷名单记录姓名与手机号，严禁把它们用作会话验证。创建和 session 初始化接口进行 IP 与会话限速，避免恶意批量提交。
5. `expires_at = min(started_at + duration_seconds, effective_end_at)`，时间由服务端生成并返回 `serverNow`；浏览器时间不决定判定。响应只包含题目、选项和已保存答案，不含正确答案、解析或判分标记。
6. 每次读取/保存/提交/结果接口验证浏览器会话与答卷关系以及状态、期限；Cookie 失效、换设备或清除浏览器数据时无自助找回，不能仅凭姓名手机号补发凭据。需要跨设备恢复时未来单独设计手机号验证码并明确费用。
7. 用户每次选择后自动保存。前端每题维护 revision，同题请求串行并显示保存中/成功/失败；服务端 compare-and-set，旧 revision 返回 409；多标签页冲突提示用户拉取最新答案。
8. 保存事务锁定答卷后检查归属、状态和截止，再检查选项属于该题。单选/判断最多一个选项，多选允许多个，空数组代表清空。刷新可恢复已成功保存答案；未保存的浏览器本地暂存只用于提示和重试，不能覆盖较新的 revision。

### 7.4 交卷、超时和判分

- 状态：`IN_PROGRESS` → `SUBMITTED` 或 `EXPIRED`；终态不可回退。
- 一套 `finalizeAttempt` 实现用于用户交卷与后台超时任务。事务先按 attempt 主键 `SELECT ... FOR UPDATE`，已终态时直接返回原结果；进行中时以事务内数据库时间与截止时间判定，截止前状态 SUBMITTED，截止及之后状态 EXPIRED。使用当时已确认保存的答案，忽略提交请求内的分数。
- 所有需要修改答案和交卷的请求获得相同答卷行锁，严格以锁内数据库时间判断。截止后禁止保存；交卷可以触发超时结算；后台定时任务扫描到期记录，按批次获取并调用同一事务。即使定时任务暂时故障，下一次用户访问或交卷也可触发结算；运维告警和重试补偿。
- 每题比较选项 ID 集合：单选/判断完全匹配得满分；多选集合完全相等得满分，否则 0；未答得 0。总分使用整数累加。将得分、答题记录、最终时间写入一个事务；`finalized_at` 是系统完成结算时间，`submitted_at` 是有效主动交卷时间，超时为 null。
- 重复交卷不会再次计算或累加；提交时返回与结果发布策略匹配的响应。到期时 `effective_finish_at = expires_at`，有效主动交卷时为 `submitted_at`。人工提前结束以第 7.2 节计算后的截止为准。

**榜单口径**：分数降序、`effective_finish_at` 升序、attempt id 升序；只包含已结算答卷；公开前检查活动排名开关与发布时间。若开放榜单，仅展示脱敏姓名和分数，不公开手机号；本浏览器结果不依赖榜单。

### 7.5 成绩公开

首期默认分数交卷或超时结算后可见；解析与正确答案默认不公开。设置可选 `NEVER`、`AFTER_SUBMIT`、`AFTER_END`。`AFTER_END` 以活动实际结束时间为准；结果查询先校验浏览器凭据绑定再检查策略。管理员查询和导出使用专门管理接口，不能复用公开 DTO。

## 8. 地图与位置扩展设计（后续功能，非 P0）

如确定采用福建地图：主页省级地图 → 点击城市平滑缩放到该行政区 → 显示该区域景区、非遗标记 → 点击标记显示摘要 → 进入详情。列表始终可用作为地图加载失败的兜底。底图、边界数据和 SDK 待选择，不能把具体供应商或地图数据的准确性视为已经验证。

后台新增位置：搜索地址/地图点击选点 → 显示地址与经纬度 → 管理员确认 → 保存原始经纬度、明确 `coordinate_system`、行政区代码、供应商、更新时间；坐标转换由服务端或地图适配层集中处理，避免混用。服务端校验经度 -180～180、纬度 -90～90；当限制福建时校验所选行政区并提示，不单凭矩形坐标判断地理归属。分类与地图图标映射由后台管理或配置，图标与内容绑定；不允许上传后按图片文件名猜位置。

切换供应商前验证坐标系、国内地图服务条款、配额、费用、行政边界与展示范围；对外发布采用合规地图数据。地图功能验收包括已知地点选点、转换精度、不同缩放层级、失败降级和移动端触屏。

## 9. 数据库设计

字符集 `utf8mb4`，时间使用 `DATETIME(3)` 并统一存 UTC，API 用带 `Z` 的 ISO 8601；业务页面转换为 Asia/Shanghai。ID 使用 `BIGINT UNSIGNED`，API 以字符串序列化，防 JS 精度丢失。下表是开发表结构契约，不是已执行的 SQL；列名以迁移文件为准。

| 表 | 关键字段（* 必填） | 索引、外键与规则 |
|---|---|---|
| users | id*, username*, password_hash*, nickname*, status*, created_at*, updated_at* | 仅后台管理员；UNIQUE username；密码哈希不可返回 |
| roles | id*, code*, name* | UNIQUE code；仅预置角色 |
| user_roles | user_id*, role_id* | 联合主键，外键到 users/roles |
| sessions | id_hash*, user_id*, data*, expires_at* | session ID 只保存哈希或按选用的安全实现；到期索引，定时清理 |
| site_config_versions | id*, config_json*, status*, created_by*, published_at | 唯一保证仅一条当前发布版本；JSON 使用固定 schema |
| content_categories | id*, name*, slug*, status*, sort_order* | slug 唯一；已有内容时停用而非删除 |
| contents | id*, slug*, category_id*, status*, published_version_id, created_by*, updated_at* | UNIQUE slug；索引 category_id/status；发布版本 FK |
| content_versions | id*, content_id*, title*, summary, body_json, cover_media_id, version*, created_by*, created_at* | UNIQUE(content_id,version)；已发布版本不可原地改写 |
| media | id*, storage_key*, mime_type*, size_bytes*, width*, height*, created_by*, created_at* | UNIQUE storage_key |
| media_references | media_id*, entity_type*, entity_id*, version_id* | 组合唯一、索引 media_id；写版本与引用同事务 |
| question_categories | id*, name*, status* | 题目分类 |
| questions | id*, category_id*, type*, title*, analysis, status*, created_by*, updated_at* | 类型/状态索引；被引用后停用 |
| question_options | id*, question_id*, content*, is_correct*, sort_order* | FK question；UNIQUE(question_id,sort_order) |
| competitions | id*, title*, status*, start_at*, end_at*, effective_end_at, duration_seconds*, result_policy*, ranking_enabled*, published_at | 索引 status/start/end；规则发布后锁定 |
| competition_questions | id*, competition_id*, source_question_id, ordinal*, score*, question_json*, answer_key_json*, analysis_json | UNIQUE(competition_id,ordinal)；发布快照，不公开答案字段 |
| participant_sessions | id*, token_hash*, expires_at*, revoked_at | 浏览器答卷访问凭据；token 哈希唯一；不记录明文 token；索引 expires_at |
| attempts | id*, competition_id*, participant_session_id*, participant_name*, phone_ciphertext*, phone_lookup_hmac*, status*, started_at*, expires_at*, submitted_at, finalized_at, effective_finish_at, total_score | FK participant_session_id；允许相同手机号多次；索引(status,expires_at)、(competition_id,total_score)、(competition_id,phone_lookup_hmac) |
| start_idempotency | id*, participant_session_id*, competition_id*, key_hash*, request_hash*, attempt_id*, expires_at* | UNIQUE(participant_session_id,competition_id,key_hash)；事务创建和记录绑定，过期清理 |
| attempt_questions | id*, attempt_id*, competition_question_id*, ordinal*, question_json*, answer_key_json*, analysis_json*, max_score* | UNIQUE(attempt_id,ordinal)；快照只读 |
| attempt_answers | attempt_question_id*, selected_option_ids*, revision*, saved_at*, awarded_score | 题目 ID 唯一；`revision` CAS；结果服务端生成 |
| audit_logs | id*, actor_id*, action*, target_type*, target_id*, metadata_json, created_at* | 索引(actor_id,created_at)、(target_type,target_id)；不记密码和 token |

表关系：分类 1:N 内容；内容 1:N 版本；题目 1:N 选项；活动 1:N 活动题快照；浏览器答卷会话 1:N 答卷；答卷 1:N 题目快照；题目快照 0:1 答案。外键删除策略显式指定；历史答卷及快照不随题库删除。时间相关查询一律参数化并使用索引；敏感答案 JSON 不返回到公开 DTO。

## 10. API 契约

### 10.1 通用规则

- 前缀 `/api/v1`；JSON UTF-8；ID 字符串，所有请求时间 ISO 8601 UTC。
- 成功 `{"code":"OK","message":"ok","data":{...},"requestId":"..."}`；错误 `{"code":"...","message":"...","requestId":"..."}`。
- 列表 `data={items:[],page:1,pageSize:20,total:0}`；`pageSize` 最大 100。错误采用 400 参数错误、401 未登录、403 权限不足、404 不存在或不可访问、409 状态/版本冲突、429 限流、500 内部错误。
- `SESSION` 为 HttpOnly、Secure、SameSite=Lax Cookie；部署 HTTPS。服务端 session 登录后轮换，退出和禁用账户撤销；状态变更请求要求 CSRF token，验证 Origin/Referer。若更换实现，保持相同安全属性。
- 管理端保存版本需带 `version`；冲突时返回 409，提示刷新，不静默覆盖。权限缩写：`P` 公开，`B` 有效浏览器答卷凭据，`A` 后台管理员登录，`C` 内容管理员，`Q` 竞赛管理员，`S` 超管。

### 10.2 端点清单

| 方法 | 路径 | 权限 | 输入/输出重点 |
|---|---|---|---|
| POST | `/auth/login` | P | username/password；创建 session 和 CSRF token；失败限流 |
| POST | `/auth/logout` | A | 撤销管理员 session |
| GET | `/auth/me` | A | 管理员 id、昵称、角色、权限；不得含密码 |
| GET | `/public/home` | P | 已发布首页配置与有效推荐 |
| GET | `/public/contents` | P | category、keyword、page；只返回已发布 |
| GET | `/public/contents/:slug` | P | 已发布正文，未公开为 404 |
| GET | `/public/competitions` | P | status、page；返回动态时间状态 |
| GET | `/public/competitions/:id` | P | 介绍、规则、题数；不返回题目答案 |
| POST | `/participant/session` | P | 初始化或复用浏览器凭据，设置 Cookie，返回 CSRF token |
| POST | `/competitions/:id/attempts` | B | 姓名、手机号、Idempotency-Key；相同 key 幂等，不按手机号找回 |
| GET | `/attempts/:id` | B（答卷绑定） | 仅可见题目快照和当前保存答案 |
| PUT | `/attempts/:id/answers/:attemptQuestionId` | B（答卷绑定） | selectedOptionIds、expectedRevision |
| POST | `/attempts/:id/submit` | B（答卷绑定） | 幂等结算；不接收前端分数 |
| GET | `/attempts/:id/result` | B（答卷绑定） | 依发布策略返回成绩/解析 |
| GET | `/participant/attempts` | B | 仅列出当前浏览器凭据关联的答卷 |
| GET/PUT | `/admin/home` | C | 草稿和版本；发布为专用接口 |
| POST | `/admin/home/publish` | C | 校验引用，原子发布 |
| GET/POST | `/admin/contents` | C | 后台筛选/创建草稿 |
| GET/PUT | `/admin/contents/:id` | C | 读取/编辑草稿及版本 |
| POST | `/admin/contents/:id/publish`、`/unpublish` | C | 状态切换，审计 |
| GET/POST/PUT | `/admin/categories` | C | 分类增查改；引用时停用 |
| POST | `/admin/media` | C | multipart 上传并校验 |
| GET/DELETE | `/admin/media/:id` | C | 查询/删除；被引用时 409 |
| GET/POST | `/admin/questions` | Q | 列表、新建题目与选项 |
| GET/PUT | `/admin/questions/:id` | Q | 后台详情/更新；变更不影响快照 |
| POST | `/admin/questions/:id/disable` | Q | 停用，历史引用不变 |
| GET/POST | `/admin/competitions` | Q | 列表/创建草稿 |
| GET/PUT | `/admin/competitions/:id` | Q | 详情/编辑草稿，已发布规则锁定 |
| PUT | `/admin/competitions/:id/questions` | Q | 批量选题、排序和分值，仅草稿 |
| POST | `/admin/competitions/:id/publish`、`/end` | Q | 发布题目快照/人工提前结束 |
| GET | `/admin/competitions/:id/results` | Q | 分页成绩 |
| GET | `/admin/competitions/:id/results.csv` | Q | 授权、审计、CSV 注入处理 |
| GET/POST/PUT | `/admin/users` | S | 列表/创建/编辑与角色管理 |
| GET | `/admin/audit-logs` | S | 分页查询 |

REST 中表格缩写的分类及用户 PUT 实际须使用 `/:id`；实现时对每项输出完整 OpenAPI 与字段 schema。

### 10.3 核心接口示例

**开始答题** `POST /api/v1/competitions/7/attempts`，须携带已有浏览器 Cookie、CSRF token 与 `Idempotency-Key`，请求体示例：`{"name":"张三","phone":"13800138000"}`。同一浏览器、活动与 key 的重复调用返回相同答卷；另一次主动答题使用新 key。成功响应示例：

```json
{"code":"OK","message":"ok","data":{"attemptId":"55","status":"IN_PROGRESS","serverNow":"2026-12-07T14:00:00.000Z","expiresAt":"2026-12-07T14:30:00.000Z","questions":[{"id":"101","type":"SINGLE","title":"示例题目","score":10,"options":[{"id":"1001","content":"选项 A"},{"id":"1002","content":"选项 B"}],"selectedOptionIds":[],"revision":0}]},"requestId":"r1"}
```

**保存** `PUT /api/v1/attempts/55/answers/101`：

```json
{"selectedOptionIds":["1001"],"expectedRevision":0}
```

成功返回 `{ "attemptQuestionId":"101", "selectedOptionIds":["1001"], "revision":1, "savedAt":"2026-12-07T14:01:00.000Z" }`。当 revision 过期返回 409 `ANSWER_VERSION_CONFLICT`；到期返回 409 `ATTEMPT_EXPIRED`；不属于答卷的选项返回 400 `INVALID_OPTION`。

**交卷** `POST /api/v1/attempts/55/submit` 请求体 `{}`；响应 `status`、`finalizedAt` 与按策略允许返回的分数。重复请求返回相同的终态和结果。若成绩未公开，返回已交卷状态和公布说明，不返回分数、答案、解析或任何可推断答案的字段。

**发布活动** `POST /api/v1/admin/competitions/7/publish`：事务锁定活动和选题，校验草稿状态、题目启用且合法、时间和分值，生成所有快照并切换状态；任一步失败则整事务回滚，返回字段错误。

## 11. 安全与隐私

1. 仅后台管理员使用账号密码；登录限速按 IP 和账号组合，避免固定默认密码。初始管理员通过一次性初始化命令建立，生产环境启动时检查是否仍为默认凭据。
2. Argon2id 或可靠 bcrypt 实现存储密码；限制密码长度，安全比较，错误统一。session 使用密码学随机 ID，Cookie 不被 JS 读取；注销、角色变更、停用后立即撤销相应会话。
3. 参数经服务端 schema 验证；ORM 参数化；客户端不能传入角色、正确答案、分数、活动状态覆盖受保护字段。题干和选项 DTO 通过显式 allowlist 生成。
4. 富文本白名单净化并限制图片 URL；设置 CSP、X-Content-Type-Options 等响应头。上传验证内容和权限；不允许用户控制文件系统路径。
5. 日志采用 requestId；不记录密码、会话 ID、完整答案密钥和无必要个人信息。成绩导出记录管理员、活动与时间；CSV 的危险公式前缀需转义。
6. 仅收姓名和手机号；默认活动结束后保留 180 天并公示，期满自动删除或不可逆匿名化姓名与手机号，匿名化可保留统计分数；保留期变更须事先更新告知。手机号以受控密钥加密存储，手机号索引用单独服务端密钥 HMAC，不用无盐哈希；密钥分离、轮换与备份。后台默认显示脱敏手机号，仅竞赛管理员及超管可按权限导出明文，导出记录审计。日志、公开 API、榜单不显示完整手机号。

## 12. 前端交互细节

- 移动端基线 375px 和桌面 1440px，界面不得横向溢出；键盘能操作选项、弹窗和表单，图片提供替代文字。
- loading、空列表、403、404、网络失败均有明确提示和重试入口；避免首页某栏目请求失败导致整页空白。
- 答题页顶部显示时间及服务端同步状态，底部显示上一题/下一题；标记已答与未答。点击交卷时明确未答数量，确认后等待保存完成再调用；失败保持原页可重试。
- 浏览器凭据有效时返回页面先拉服务端状态与 revision；失效或清除数据后不能仅靠姓名和手机号恢复。未成功保存的本地输入仅供用户重试，不作为最终答案。
- 后台操作完成显示结果，发布/下线、结束活动、停用用户、导出成绩有权限和确认提示；表单离开前提示未保存内容。

## 13. 部署与运行

### 13.1 环境与变量

开发：Node LTS、pnpm、MySQL 8；使用 `.env.example` 描述变量而不提交真实密钥。生产可用 Debian 12 + systemd + Nginx，需先确认机器现有网站和端口，禁止覆盖既有配置。

| 变量 | 作用 | 示例/要求 |
|---|---|---|
| NODE_ENV | 环境 | production |
| PORT | API 内部端口 | 例如 127.0.0.1:3100；以实际空闲端口为准 |
| DATABASE_URL | MySQL 连接 | 独立数据库和最小权限账号，禁止提交真实密码 |
| SESSION_SECRET | 会话签名 | 随机高强度密钥，生产妥善保存 |
| APP_ORIGIN | 站点地址 | `https://example.com` |
| UPLOAD_DIR | 图片目录 | 持久化路径，非代码目录 |
| TZ | 运行时 | UTC；展示按 Asia/Shanghai |
| MAX_UPLOAD_BYTES | 上传限制 | 5242880，须与 Nginx 请求体限制一致 |

### 13.2 发布流程

1. 确认域名、证书、空闲端口、磁盘、数据库连接与现有服务；创建独立数据库、用户、服务用户、上传和备份目录。
2. 在隔离环境安装锁定依赖，执行静态检查与测试，构建 web/admin/API；避免在 4GB 生产服务器高峰期构建。
3. 备份数据库与上传文件，验证备份；在预发布环境执行数据库迁移。迁移兼容旧版；明确回滚路径。生产执行迁移前检查窗口和存储空间。
4. 部署版本目录与 systemd 服务，设置环境变量权限；Nginx 配置同域路径，管理员 SPA `base=/admin/` 并正确刷新回退；上传路径仅读取。
5. 启动 API，检查健康探针、数据库连接、图片访问和实际功能；切换流量后观察错误率、内存与数据库连接。健康接口不得泄露内部信息。
6. 故障先切回上一应用版本；若迁移不兼容旧版，不直接回滚程序，按预案处理数据库；不未经核实覆盖现有数据库。

### 13.3 容量、监控和备份

先测现有机器空闲内存和 CPU，再制定预计同时答题人数、同时交卷率、RT、错误率与磁盘增长目标；现阶段没有压测数据，不承诺具体容量。部署后观察 Node RSS、MySQL 内存与连接数、CPU、磁盘、请求延迟、API 5xx、结算队列积压；设告警。日志轮转；静态图片压缩和缓存，带版本哈希的资源长期缓存，HTML 短缓存。

每日备份 MySQL 和图片，备份文件加密并有异地副本，定期恢复演练。数据库与图片应满足同一备份时间点的引用一致性；备份完成核对文件清单与数据库记录，删除清理前确认保留周期。定时任务记录成功时间与失败告警。

## 14. 测试计划与验收标准

| 类型 | 必测案例 | 预期 |
|---|---|---|
| 功能 | 后台编辑首页并发布 | 公开首页只显示发布版本；草稿不泄露 |
| 内容 | 创建内容、发布、下线、再发布 | 内容可检索；下线返回 404；新版本不污染旧版本 |
| 题库 | 单选多答案、多选仅一答案、空选项 | 服务端拒绝 |
| 活动 | 无题目、非法时间、禁用题目发布 | 拒绝发布并说明字段 |
| 计分 | 单选 10 + 多选 20 + 判断 10；答对单选和判断，多选漏选 | 总分 20 |
| 幂等 | 连续点击或并发交卷 10 次 | 一个终态、一个结果、分数不累加 |
| 并发 | 同浏览器、同活动、同幂等 key 并发开始 10 次 | 仅一张答卷，重试返回相同答卷；新 key 可开始新答卷 |
| 保存 | 两标签页基于相同 revision 修改 | 一个成功，另一个 409，不发生静默覆盖 |
| 截止 | 截止前后同时保存/交卷/后台结算 | 按锁内数据库时间决定结果；截止后不能保存 |
| 恢复 | 同浏览器断网刷新；换浏览器或清除 Cookie | 有效凭据恢复已确认答案；无凭据无法通过姓名手机号找回 |
| 公开 | 作答接口、成绩未公开接口 | 不返回答案、解析、得分等受限字段 |
| 越权 | 用户读取他人答卷、内容管理员调题库 API | 服务端拒绝；敏感数据不暴露 |
| 素材 | 修改扩展名的可执行文件、过大图片、SVG | 拒绝上传；引用图片不能删除 |
| 导出 | 昵称以 `=`, `+`, `-`, `@` 开头 | CSV 使用安全转义；导出被审计 |
| 部署 | SPA 子路由刷新、服务重启、备份恢复 | 页面可打开；session 及数据按预期保留；恢复可验证 |
| 性能 | 按确认的并发人数、同时交卷比例压测 | 测试环境与资源说明、延迟/错误率及容量结论形成报告 |

单元测试覆盖判分、规则、状态；接口集成测试使用隔离测试库覆盖事务和权限；浏览器端覆盖首页到交卷的主流程。测试数据不得连接生产库。

## 15. 任务拆分和交付顺序

| 阶段 | 任务 | 依赖与输出 |
|---|---|---|
| 0 验证 | 仓库授权、固定 commit、运行原型、确定地图与规则 | 输出复用清单、许可证记录、技术版本、产品确认表 |
| 1 基础设施 | 初始化仓库和构建、数据库迁移、API 框架、认证、权限、后台模板 | 登录、角色和健康检查可运行 |
| 2 内容管理 | 媒体、分类、版本化内容、首页配置、公开接口、前台展示 | 管理员发布内容，公众访问闭环 |
| 3 竞赛管理 | 题库、题型校验、活动草稿、选题快照、发布 | 管理员能够发布活动并预览规则 |
| 4 用户答题 | 填写姓名手机号、浏览器凭据、幂等开始、恢复、CAS 保存、锁、交卷、超时结算、结果 | 独立答题闭环及异常恢复 |
| 5 运营功能 | 成绩、导出、日志、基础看板、账户管理 | 管理端完整运营；严格服务端授权 |
| 6 联调上线 | 安全测试、浏览器测试、备份恢复、压测、部署 | 验收记录、运维文档与回滚预案 |

**完成定义：** 每项任务包含代码、数据库迁移、接口契约、必要测试和相关文档；经过代码复查及验收，不能仅以页面可见认定完成。阶段顺序可调整，但活动发布依赖题库与快照，答题依赖活动发布和浏览器凭据，不需要参赛者登录。

## 16. 已确定范围和落地前核实事项

已确定：只有后台登录；参赛者填写姓名和手机号后直接答题；福建文旅图文首页；单人异步竞赛；允许同手机号重复参与；提交后显示分数、默认关闭解析与公开排名；地图和城市下钻安排后续。

落地前需核实：具体福建城市、图文素材及授权；现有服务器可用资源、域名与数据库；预计同时答题人数及活动时间；隐私说明与数据保留责任人。这些是实施所需的实际信息，不改变本版已定功能。
