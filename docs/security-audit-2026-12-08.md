# 安全与代码质量审计报告

- 审计对象：福建文旅展示与知识竞赛平台（`D:/Zcvc-project`）
- 审计日期：2026-12-08
- 审计范围：`apps/api`（业务与鉴权）、`apps/admin`、`apps/web`、`packages/contracts`、`prisma/schema.prisma`、`scripts/`、依赖清单
- 方法：全量通读源码 + 依赖漏洞扫描（`npm audit`）+ 数据模型约束核对 + 攻击面梳理
- 结论：**未发现可直接利用的远程代码执行 / SQL 注入 / 认证绕过。整体安全基线明显高于同类项目。存在 2 个高危逻辑缺陷、5 个中危问题，主要集中在“反向代理部署假设”和“竞赛防刷”两处。**

---

## 一、高危问题（建议上线前必须修复）

### H-1 反向代理部署下限流失效，且可被用来全站锁定

**位置**：`apps/api/src/server.ts:15-20,30`；`apps/api/src/modules/auth/router.ts:59-62`；`apps/api/src/modules/quiz/participant.ts:52`

**问题**：全站限流键均取自 `req.ip`，但项目从未设置 `app.set('trust proxy', ...)`，也没有对应环境变量。`docs/progress.md:129` 已写明“反向代理部署须正确配置可信代理”，但代码没有提供任何配置入口。

按部署文档（Nginx + systemd，`docs/planning/*.md`）上线后，Express 看到的 `req.ip` 恒为 `127.0.0.1`：

**影响**：
1. 管理员登录限流（`ip:` 桶，10 次/15 分钟）退化为**全局共享桶**。任意匿名者对任意账号提交 10 次错误密码，即可让**所有管理员**在 15 分钟内无法登录 —— 一个无需任何凭据的持久化拒绝服务。
2. 参与者限流（240 次/分钟）同样全站共享，正常用户稍多就会集体收到 `429 RATE_LIMITED`。
3. 失败登录审计缺失（见 M-5），该攻击在日志中几乎不可追溯。
4. `secureCookie` 依赖 HTTPS 判定，缺少代理信任时同样可能判断失真。

**修复**：
```ts
// server.ts，在 createApp 之前
const trustProxy = process.env.TRUST_PROXY; // 如 "loopback" 或 "127.0.0.1"
if (production && !trustProxy) throw new Error('TRUST_PROXY is required in production');
if (trustProxy) app.set('trust proxy', trustProxy);
```
并在 Nginx 侧透传 `X-Forwarded-For`，同时用 `limit_req` 做网关层限流（进程内计数重启即失效，不能作为唯一防线）。

---

### H-2 同一参与者可无限次重复参赛，排行榜可刷分

**位置**：`apps/api/src/modules/quiz/participant.ts:102-123`；`apps/api/src/modules/quiz/participant.ts:94-101`；`prisma/schema.prisma`（`Attempt` 模型）

**问题**：创建答卷时只按 `(participantSessionId, competitionId, keyHash)` 做幂等去重（`participant.ts:109`）。`idempotencyKey` 由前端 `crypto.randomUUID()` 生成（`apps/web/src/Quiz.tsx:26`），攻击者自行换一个 key 就能对同一活动无限次新建答卷。`Attempt` 表也没有 `@@unique([competitionId, participantSessionId])` 或按手机号限次的约束。

**影响**：
1. 单 IP 每分钟可创建 30 份答卷，重复提交取最高分，排行榜失去公信力。
2. 排行榜 `take: 50` 按 `totalScore desc` 排序且**不按参与者去重**，一个人可以占据全部 50 个名次。
3. `phoneLookupHmac` 有索引但无唯一约束，无法做“同一手机号仅一次”的判定。

**修复**（按业务策略二选一）：
- 严格一人一次：`Attempt` 增加 `@@unique([competitionId, phoneLookupHmac])`，创建时捕获 `P2002` 返回 `ALREADY_JOINED`。
- 允许多次但只计最佳：排行榜查询改为按 `phoneLookupHmac` 分组取 `max(totalScore)`，再排序。

---

## 二、中危问题

### M-1 缺少安全响应头

**位置**：`apps/api/src/app.ts`（全文件）

未引入 `helmet`，也没有手工设置 `Content-Security-Policy`、`X-Frame-Options`、`Strict-Transport-Security`、`Referrer-Policy`。`X-Content-Type-Options` 只在 `media.ts:34` 和 `public.ts:46` 的图片响应上设置。

危害被现有设计部分抵消：写操作同时要求 `Origin` 白名单 + `x-csrf-token`（`auth/router.ts:114-115`），攻击者拿不到 token，所以点击劫持难以直接完成越权写。但缺少 CSP 会让任何一处未来的 XSS 变成无阻碍利用，属于必要的纵深防御。

**修复**：接入 `helmet`，至少开启 `contentSecurityPolicy`（`default-src 'self'`）、`frameguard`、`hsts`、`referrerPolicy`。

### M-2 纯文本正文绕过节点上限，导致正文静默丢失且无法发布

**位置**：`apps/api/src/modules/content/contents.ts:22`；`apps/api/src/modules/content/document.ts:8`

```ts
// contents.ts:22
const bodyDoc = x.bodyDoc !== undefined
  ? normalizeDocument(x.bodyDoc)
  : typeof x.body === 'string' && [...x.body].length <= 20000
    ? plainTextDocument(x.body)   // ← 未经过 normalizeDocument 校验
    : null;
```

`plainTextDocument` 把每行转成一个 `paragraph` 节点，直接入库。而 `normalizeDocument` 有 `nodes > 2000` 的上限（`document.ts:8`）。

**影响**：提交约 1000 行以上的纯文本（每行很短时总字符数仍可 < 20000）后：
- `documentText()` 内部重新 normalize 失败 → 返回 `''` → `GET /contents/:id` 的 `body` 为空；
- `bodyDoc` 返回 `null`，前端回退渲染空内容；
- 发布校验 `!documentText(version.bodyJson).trim()` 恒真 → **该内容永远无法发布**。

数据已入库但不可恢复，属于静默数据损坏。

**修复**：`plainTextDocument` 的返回值再过一次 `normalizeDocument`，为 `null` 时直接返回 `400 INVALID_INPUT`；或限制行数（如 ≤ 500 行）。

### M-3 停用分类不影响其下已发布内容

**位置**：`apps/api/src/modules/content/categories.ts:51-66`；`apps/api/src/modules/content/public.ts:22`

`PUT /admin/categories/:id` 允许把 `status` 从 `ACTIVE` 改为 `DISABLED`，但 `public.ts` 的公开查询只过滤 `content.status === 'PUBLISHED'`，不校验 `category.status`。

**影响**：管理员停用分类（通常意图是“下架该类目”）后，其下内容仍在公众前台正常展示，与预期不符。

**修复**：公开查询加 `category: { status: 'ACTIVE' }`；或在停用分类时提示/联动下线其下已发布内容。

### M-4 上传图片权限 0600，Nginx 无法读取

**位置**：`apps/api/src/modules/content/media.ts:65`

```ts
const handle = await open(temporary, 'wx', 0o600);
```

部署文档要求“图片经 Nginx 只读服务”。若 Nginx 与 Node 不同用户运行，`0600` 会让所有封面图返回 403/404，前台大面积破图。

**修复**：权限可配置（默认 `0o640` 并配合同组用户），或由 Nginx 直接服务 `storage/uploads/` 并统一属主。上线前需实测一次图片访问。

### M-5 依赖漏洞

`npm audit` 结果：critical 0 / high 6 / moderate 9。

| 级别 | 包 | 说明 | 实际可利用性 |
|---|---|---|---|
| high | `exceljs@4.4.0`（经 `unzipper`/`archiver`） | Zip Slip 任意文件写入、ReDoS | **生产依赖且解析用户上传的 xlsx**。读取路径实际走 `jszip`，且只在内存解压、不落盘，当前代码下不可直接利用；但链路含已知高危包，建议升级 |
| high | `vite@5.4.21` | 优化依赖 `.map` 路径穿越；Windows 下 `launch-editor` NTLMv2 哈希泄露 | 仅开发服务器，生产构建产物不受影响 |
| high | `prisma@7.10.1` / `@prisma/config` | `effect` ReDoS | 仅 CLI/开发期 |
| moderate | `esbuild` / `tsx` | 开发服务器可被任意站点请求并读取响应 | 仅开发期 |
| moderate | `uuid@<11.1.1` | 传入 `buf` 时越界 | 本项目未传入 `buf`，不可利用 |

**修复**：优先升级 `exceljs`（或改用更轻的 xlsx 读取库）；`vite`/`tsx` 升到最新；`uuid` 随 `exceljs` 一并解决。

### M-6 密码策略偏弱、失败登录无审计

**位置**：`apps/api/src/modules/auth/password.ts:7`；`auth/router.ts:65-75`

- 密码只校验长度 8–128，无复杂度、无常见弱密码黑名单、无历史密码限制。
- 失败登录只写内存计数，**不写 `audit_logs`**（成功登录/退出有记录，`router.ts:81,103`）。结合 H-1，暴力破解尝试在数据库层完全不可见。
- 无改密接口、无 MFA、无“登录后使其他会话失效”。

**修复**：失败登录落审计（含用户名、IP、时间，注意不要记录密码）；提高最小长度至 12 或接入弱密码字典；补充改密接口（改密后清除该用户全部 `AdminSession`）。

---

## 三、低危与加固建议

1. **进程内限流**（`auth/router.ts:38`、`participant.ts:47`）：单实例、重启清空、多实例不共享。文档已承认，但应明确“网关限流为主、进程内为辅”。
2. **健康检查失真**：`app.ts:17` 硬编码 `database: "not_configured"`，无法用于探活。建议实际执行 `SELECT 1`。
3. **错误日志可能含敏感数据**：`app.ts:34` 的 `console.error(..., { error: err })` 会打印完整 Prisma 错误对象（可能含 SQL 与参数）。建议只记录 `code`、`message` 和 `requestId`。
4. **深分页无上限**：`excel.ts:185` 等处的 `page` 允许到 999999，`skip` 极大时数据库全表扫描。建议加最大页数限制或改用游标分页。
5. **`media_references` 表只增不减**：`contents.ts:61,87` 每次保存都新增一行，无清理逻辑，长期膨胀。
6. **xlsx 导出未做公式注入前缀防护**：`results.ts:56` 的 CSV 导出有 `^[=+\-@]` 前缀防护，`excel.ts` 的 xlsx 导出没有。ExcelJS 将字符串存为 `inlineStr`/`sharedStrings`，Excel 打开不会执行公式，**当前不可利用**，但建议统一防护以防库行为变化。
7. **契约与实现漂移**：`packages/contracts/src/index.ts` 中 `PublicOption.text` 实际是 `content`，`AttemptView.deadlineAt` 实际是 `expiresAt`，`SaveAnswerRequest.revision` 实际是 `expectedRevision`。契约文件当前未被任何代码引用，属于过期文档，建议同步或删除。
8. **外键缺失**：`Content.createdBy`、`ContentVersion.createdBy`、`Media.createdBy`、`Question.createdBy`、`OfflineResult.importedBy`、`SiteConfigVersion.createdBy` 均为裸 `BigInt`，无 `AdminUser` 外键。数据完整性弱，审计可能指向不存在的用户。
9. **功能缺口**：内容删除、素材删除、竞赛重开（`ENDED` 后不可再编辑）均未实现，README 已注明。
10. **`res.sendFile` 全量 `no-store`**：图片每次请求都读磁盘且不缓存，高并发下 IO 压力偏大。建议对已发布封面设置 `Cache-Control: public, max-age=...`。

---

## 四、做得好的地方（建议保持）

**认证与会话**
- 密码用 `scrypt` + 16 字节随机盐 + `timingSafeEqual`；用户不存在时用固定 `dummyHash` 走完整计算，**有效防止用户名枚举与时序侧信道**（`password.ts:13-19`、`router.ts:21,64`）。
- 会话 token 为 32 字节随机值，DB 只存 SHA-256，8 小时过期，`HttpOnly` + `Secure` + `SameSite=Lax` + `path=/api/v1`（`router.ts:40,77-84`）。
- CSRF 采用双提交 + `Origin` 白名单，读操作不强制（合理）。
- 密钥启动校验：必须两把不同的 32 字节 hex，否则拒绝启动（`server.ts:18-19`）。

**数据访问**
- 全部查询走 Prisma 参数化；`$queryRaw` 均用模板字面量 `${id}` 传参，**未见任何字符串拼接 SQL**。
- 并发控制到位：内容/竞赛/题目/答卷的写路径普遍使用 `SELECT ... FOR UPDATE` 行锁 + `expectedVersion` 乐观锁（`contents.ts:76`、`participant.ts:125`）。

**文件上传**
- magic bytes 校验 + `sharp` 强制重编码为 WebP（天然剥离 EXIF 与潜在恶意载荷）+ `limitInputPixels` 像素上限 + `failOn:'warning'`（`media.ts:47-58`）。
- 文件名用 32 字节随机 hex，扩展名固定 `.webp`；读取时用正则 `^[a-f0-9]{64}\.webp$` 二次校验，**无路径穿越**。
- 落盘用 `open('wx')` + `link()` + `unlink()` 实现原子写入，失败时回滚清理（`media.ts:64-82`）。

**富文本**
- 服务端白名单式重建 AST：只允许 `doc/paragraph/heading(2,3)/bulletList/orderedList/listItem/text/hardBreak` 和 `bold/italic/strike` 三种 mark，带深度 8 与节点数 2000 上限（`document.ts`）。
- 前端用 React 递归渲染，**全项目无 `dangerouslySetInnerHTML`**，XSS 面基本关闭。

**Excel 导入**
- 先校验 ZIP 魔数、文件数 ≤ 100、解压总量 ≤ 16MB（zip bomb 防护）、工作表行数 ≤ 1001、表头精确匹配、拒绝合并单元格与公式/链接/富文本单元格（`excel.ts:27-48`）。
- 任何一行出错整批不导入，事务 30s 超时回滚；分类状态用 `FOR UPDATE` 复核。

**隐私**
- 手机号 AES-256-GCM 加密存储，另存 HMAC 用于检索（不可逆），展示统一脱敏（`results.ts:8-16`）。
- 排行榜姓名只显示首字 + `**`。
- CSV 导出做了公式注入防护（`results.ts:56`）。

**竞赛公平性（除 H-2 外）**
- `questionJson` 快照**不含 `isCorrect`**，答案键 `answerKeyJson` 只存在于服务端，考生无法从接口读到答案（`competitions.ts:61`、`participant.ts:138`）。
- 判分要求完全匹配（多选少选/多选均不得分，`grade.ts`）。
- 过期答卷由后台定时任务与读取时双重结算（`participant.ts:16-43,128`）。

**工程细节**
- `x-powered-by` 关闭；监听 `127.0.0.1`；JSON 体 1MB 限制；错误响应不泄漏堆栈；每个响应带 `X-Request-Id`。
- 主要写操作均有 `audit_logs` 记录。
- `.env` 已在 `.gitignore` 中，`.env.example` 只留占位符。

---

## 五、修复优先级建议

| 顺序 | 项 | 工作量 |
|---|---|---|
| 1 | H-1 增加 `TRUST_PROXY` 配置并在生产强制 | 小 |
| 2 | H-2 竞赛防刷（唯一约束或排行榜去重） | 小-中 |
| 3 | M-1 接入 helmet | 小 |
| 4 | M-2 `plainTextDocument` 补校验 | 小 |
| 5 | M-5 升级 `exceljs`、`vite` | 中 |
| 6 | M-4 上传权限实测与调整 | 小（需部署验证） |
| 7 | M-3 公开查询加分类状态过滤 | 小 |
| 8 | M-6 失败登录审计 + 密码策略 | 中 |

> 说明：本次为静态审计，未执行渗透测试与并发压测。H-1、M-4 的实际影响需在真实 Nginx 部署环境复现确认；H-2 需结合业务方对“一人一次 / 一人多次取最佳”的最终策略决定修复方式。
