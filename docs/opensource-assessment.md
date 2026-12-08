# T01 开源项目核验记录

更新时间：2026-12-07。状态：**源码初步检查已进行；运行 POC 未通过**。以下网页信息与下方对用户提供压缩包的静态核查分开记录。

## 项目对比

| 项目 | 已核查资料和初步结论 | 待验证 |
| --- | --- | --- |
| [React Admin Dashboard](https://github.com/itsyujay/react-admin-dashboard) | [LICENSE](https://github.com/itsyujay/react-admin-dashboard/blob/main/LICENSE) 页面是 MIT；[package.json](https://github.com/itsyujay/react-admin-dashboard/blob/main/package.json) 页面列 React 19、Ant Design 6、Vite 8，与仓库 About 描述的 React 18/Ant Design 5 不一致。README 提及 mock API；可考虑评估布局与菜单。 | 确认固定 commit 的 LICENSE 文件；真实运行、文件依赖、授权和与本项目 React 18/Ant Design 5 的兼容性；不能直接使用示例认证。 |
| [Examium](https://github.com/MDBossss/examium) | [LICENSE](https://github.com/MDBossss/examium/blob/main/LICENSE) 页面是 MIT；README 说明 React、Express、Prisma、MySQL，同时列 Clerk、Supabase、OpenAI 配置。 | commit、各外部依赖在源码中的实际使用、能否移除、题型、后台功能、答案泄露、打分与恢复；尚未运行。 |
| [Quizz](https://github.com/Lawndlwd/quizz) | [LICENSE](https://github.com/Lawndlwd/quizz/blob/main/LICENSE) 页面是 MIT；README 描述其为 Socket.IO 实时多人、SQLite 项目，列有单选、多选、判断题。内置题库含 CC BY-SA 4.0 数据，地图坐标来源标为 CC0；不能把全部内容视为 MIT。 | commit、实际代码和许可、与 MySQL 及个人异步答题的改造成本、答案和计分安全；尚未运行。 |

许可证页面核查并非第三方依赖、图片和题库的完整授权审核。若将来实际复制代码，记录精确 commit 和文件，保留对应版权与许可，另行审核素材。

## 本次重试

对三个仓库分别执行只读 `git ls-remote ... HEAD`；全部失败，Git 返回 `schannel: AcquireCredentialsHandle failed: SEC_E_NO_CREDENTIALS`。本环境仅允许指定域名联网，因此目前不能假定电脑已具备 GitHub 下载条件。没有获得 SHA、克隆仓库、安装依赖、运行任何第三方代码或访问生产数据库。无法判断上述具体 TLS 错误的唯一原因。

## POC 必做清单

1. 取得 GitHub 和 npm 访问条件后，将仓库分别克隆到 `research/admin-template`、`research/examium-candidate`、`research/quizz-candidate`；先确认目标目录不存在。使用 `git rev-parse HEAD` 记录完整 SHA、日期与仓库地址。
2. 阅读各仓库 LICENSE、依赖清单、安装脚本、schema、认证和上传实现；记录精确文件路径。不可直接运行未知脚本。
3. 使用独立 MySQL 测试数据库和空闲端口；先检查端口及配置，再运行候选项目。不能将其迁移、seed 指向现有业务库。
4. 验证后台创建题目和活动、题型、匿名答题、答案是否泄露、服务端评分、自动保存和会话恢复；逐项标注“运行通过 / 源码确认未运行 / 未验证 / 不适用”，留存命令和结果。
5. 核对 Clerk/Supabase 等外部依赖拆除位置、迁移工作量、拟复用文件和许可证。根据结果决定复用或自行实现；通过后才结束 T01。

仅作定位时可执行，**不可在不可信的工作目录覆盖已有文件**：

```powershell
New-Item -ItemType Directory -Force research | Out-Null
# 确认各目标目录不存在后分别执行：
git clone https://github.com/itsyujay/react-admin-dashboard.git research/admin-template
git clone https://github.com/MDBossss/examium.git research/examium-candidate
git clone https://github.com/Lawndlwd/quizz.git research/quizz-candidate
```

## 收到压缩包后的静态核查（2026-12-07）

三个压缩包均通过 ZIP 路径与软链接检查并解压至 `research/sources/`，未运行其安装脚本。压缩包 ZIP 注释中包含以下 40 位提交标识；这是压缩包自带元数据，未通过远程 Git 独立核实。SHA-256 用于区分收到的本地文件。

| 压缩包 | ZIP 注释中的提交标识 | ZIP SHA-256 |
| --- | --- | --- |
| examium-main.zip | `6264adf310bae2efffc5dd7af3d44944bef84307` | `e7aa9e1f3b97b515619a72da83d2052720872c7a22e73557f6b2a38ebff2e4b7` |
| quizz-main.zip | `c3e013ece450e07d6e69e0fca217432fdf2fa20c` | `c791b2e9e69065fa8ba8bbd12cae3c6c8740e0aeed9569f0aa75409c4047ffc1` |
| react-admin-dashboard-main.zip | `20957b8435cb31bc05ba62a73f908837c48567ab` | `2a665860ab30dd20b752bcbe6dc40036520595234f8afd9a36b63e05d888dd63` |

### 具体发现

- **后台模板：源码确认，未运行。** `src/components/layout/` 包含侧栏、顶部栏等组件，是后续可评估的复用范围；`src/utils/api.ts`、`src/utils/mock.ts` 和 `src/views/auth/login/index.tsx` 含 mock 登录及 localStorage token，不能作为目标项目的真实权限控制。`package.json` 为 React 19、Ant Design 6，与当前骨架 React 18 不同，移植前必须处理版本和依赖。
- **Examium：源码确认，未运行。** `server/prisma/schema.prisma` 使用 MySQL，题型枚举为 MULTIPLE_CHOICE 和 CODE；`server/src/controllers/TestController.ts` 的 `getTestById` 返回选项数据，选项包含数据库的 `isCorrect` 字段，且可返回代码题答案；`server/src/routes/testRoutes.ts` 将其映射到 `/:id`，`server/src/app.ts` 挂载 `/api/tests` 时未见身份校验中间件。将此接口用于公开答题会暴露答案，不能照搬。服务端 Supabase 引用见 `src/utils/supabase.ts`、`src/controllers/GroupController.ts` 和 `MessageController.ts`；前端依赖 Clerk、Supabase。并不说明所有外部依赖都已识别完毕。
- **Quizz：源码确认，未运行。** `server/package.json` 使用 SQLite 与 Socket.IO；`server/src/socket/index.ts` 包含基于实时状态的判分，含速度等加分逻辑，不等于本项目所需固定分值的异步评分。题目编辑和交互仍可继续做选择性评估。
- 三份包的根目录均包含 MIT LICENSE；复用时仍需保留原文和版权，其他素材、题库及依赖各自核实。

### 安装和运行

后台模板执行 `npm ci --offline --ignore-scripts`，因缓存缺少 `zustand-5.0.14.tgz` 失败；普通安装另遇本机 npm 缓存目录写入权限错误。改用项目内缓存后安装未在测试窗口内完成，已停止；存在不完整的 `node_modules`，不能算已安装或已运行。数据库、三类题目、评分、保存恢复和权限仍未运行验证。

建议下一步在用户可正常联网的 Windows PowerShell 中，在 `research/sources/react-admin-dashboard-main/react-admin-dashboard-main` 运行 `npm ci`，随后反馈安装结果；该命令会替换此研究副本的 node_modules，并可能执行依赖安装脚本。接着再做隔离启动与页面核验，不连接现有业务数据库。

## 后台模板运行验证补充

用户在研究副本中执行 `npm ci` 成功，安装 252 个包，npm 报告 21 项漏洞（9 moderate、11 high、1 critical），并提示 `@swc/core` postinstall 审批状态。随后执行 `npm run build` 成功；使用 `@swc/core` 的 `transformSync` 测试成功；Vite 在 `127.0.0.1:5175` 启动，首页 HTTP 200，HTML 含 root 节点。未进行浏览器交互或登录验证。

离线 `npm audit` 给出 0 项但并未核实在线漏洞数据库，因此不能据此推翻用户看到的在线结果。在线获取 audit 明细未成功，未执行 `npm audit fix`，未更改依赖或 lock 文件；需取得在线 JSON 审计报告，逐项评估关联依赖、影响和升级方案。

T01 的 Examium、Quizz 尚未运行；数据库、公开答题安全与整体 POC 均未验收。

## 后台模板审计报告分析

读取 `research/admin-audit.json`：总计 21 个受影响依赖条目，9 moderate、11 high、1 critical；统计是包条目，不是独立漏洞数量。依据模板 lockfile 的依赖标记初步区分：

- 开发链中的 `cross-spawn@7.0.6` 通过 `eslint@10.6.0` 引入，为 critical；警报涉及 Windows 命令/参数注入条件。是否可被特定构建流程触发仍需逐条核对。
- 生产依赖树中的 `axios@1.18.1`（high）及其 `follow-redirects@1.16.0`（high）、`react-router-dom@7.18.0` 与 `react-router@7.18.0`（high）均在报告中；某些 advisory 专门针对 Node 适配器、SSR 或特定模式，不能仅凭包存在就认定浏览器场景可利用，也不能仅凭此排除风险。
- 其他受报告影响的包包括 ESLint、Vite、PostCSS 等开发工具及传递依赖；详细 advisory、受影响范围和 npm 提议以 JSON 原始报告为准。
- 目前尚未在主工程引入这些模板依赖，未修改候选项目 lockfile、未运行 `npm audit fix`；正式确定复用方案时需按实际运行环境与调用路径逐条核验，升级或替换依赖后重跑在线审计、构建及功能测试。

此项只完成模板审计报告的初步分类，不代表 21 项漏洞已经消除。

## Quizz 本地验证进度

用户使用 pnpm 10.29.2 执行 `pnpm install --frozen-lockfile`，依赖安装完成；安装器提示忽略 bcrypt、esbuild、sqlite3 的构建脚本。本机直接加载 bcrypt 成功，sqlite3 报缺少原生 bindings。使用项目安装的 TypeScript 分别对 client、server 运行 `tsc --noEmit` 均成功；运行 Vite 客户端构建成功，但有字体资源未在构建时解析的警告，运行时显示仍待验证。当前隔离环境的 pnpm 运行失败，报告用户目录 store 操作锁无权限；用项目内 Node 工具直接执行上述验证。

服务端尚未启动，需在用户环境中允许 sqlite3 构建脚本并完成原生 binding 安装，再检查隔离数据目录、端口与运行流程；不能把静态构建通过当作答题功能验收。

## Quizz 服务端隔离启动补充

`sqlite3` 在 `server` 工作区，根目录直接执行 `pnpm rebuild sqlite3` 未覆盖该依赖；改用 pnpm 10.29.2 的 `--filter server rebuild sqlite3`，并将临时目录、npm 缓存和 node-gyp 缓存指向研究目录后，构建成功。实际 `require('sqlite3')` 成功。

在 `research/quizz-poc-data` 使用单独 SQLite、随机以外的仅测试密钥及测试账号，预编译 server 后通过临时绑定辅助文件限制服务监听 127.0.0.1:3311。实测匿名查询管理题库 401、管理员登录 200、创建一份测试题组 201、查询列表 200 且包含测试题组、公共配置 200；完成后测试进程已停止。此验证未覆盖页面交互、完整实时答题、三种题型判分和自动保存，也不能证明项目适合直接用于目标业务。

`tsx` 直接启动在当前受限环境触发系统用户信息错误，因此使用 `tsc` 生成的服务端 JS 执行。测试数据仅在上述独立目录，不连接生产数据库。

## Quizz 实时答题验证与复用决定

在独立测试库和 localhost 上使用项目自带 `server/scripts/load-test.mjs` 验证：2 名模拟玩家加入成功。默认 5 秒阅读期时脚本在阅读阶段立即发送答案，收到答题确认 0 次；源码 `server/src/socket/index.ts` 的阅读期检查会忽略提交，因此即使脚本报告 errors=0 也不能算答题通过。将隔离测试配置 `questionReadSec` 设为 0 后，一题两人的测试收到 2 次确认；SQLite 中两条正确答案的实际得分为 700 和 510，题目基础分是 500，体现了速度加分。测试只覆盖实时单选、一个活动和两名模拟用户，不是容量测试，未覆盖多选、判断、错答和断线恢复。

暂定方案：后台模板只作为布局候选并先处理依赖漏洞与主项目版本适配；Examium 正确答案会出现在题目接口且与外部身份服务耦合，不直接移植答题接口；Quizz 实时主持、SQLite、速度加分与目标异步固定分值规则不一致，不直接整体移植，题目编辑交互可在进一步核验许可和依赖后单独评估。正式判断仍以未完成的 T01 测试及许可证复核为准。

## 三种题型的补充验证

在相同隔离环境内运行 `research/quizz-poc-modes.cjs`：一名模拟参赛者依次完成单选、多选及判断题，三次均返回 isCorrect=true；三次题目消息未直接包含 correctIndex、correctIndices、correctAnswer 顶层字段。实测分数依次为 210、220、260，包含加分，与题目基本分 10、20、10 不同。该测试没有覆盖答错、多选漏选、浏览器恢复、越权或其他嵌套字段泄露，因此不能视为安全验收。测试结束后服务已关闭。
