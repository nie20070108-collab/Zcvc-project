# 福建文旅展示与知识竞赛平台

项目正在推进 T02 数据库与 T03 统一后台。管理员认证首步已实现；内容和竞赛业务尚未完成。

## 目录

- `apps/web`：公众前台骨架。
- `apps/admin`：管理后台骨架。
- `apps/api`：API 骨架。
- `docs/planning/`：需求方案、详细开发文档与任务顺序。
- `docs/opensource-assessment.md`：T01 核验记录及后续操作。
- `docs/progress.md`：项目进度。

## 开发顺序

按 [开源模块与任务计划](docs/planning/opensource-module-task-plan.md) 执行；需求以 [详细开发文档](docs/planning/cultural-tourism-quiz-development.md) 为准。先完成 T01 源码与运行验证，再推进 T02。依赖已安装，三个工作区已通过构建；API 可运行 `npm run test -w @zcvc/api` 验证。数据库及业务功能尚未完成。

Prisma 管理员、内容和竞赛基础模型已迁移到独立开发库。可运行 `npm run db:check` 检查连接，`npm run test:db -w @zcvc/api` 在专用开发库验证幂等键约束并回滚测试数据；业务接口和管理员登录尚未完成。

本机运行：在项目目录分别运行 `npm run dev:api` 和 `npm run dev:admin`，访问 `http://127.0.0.1:5174/admin/`。首次管理员已初始化；重新初始化命令只允许操作尚无管理员的专用开发库。工作台接口已按角色过滤统计并记录成功登录和退出，其他业务授权、账号管理与失败登录审计仍未完成。生产环境必须配置 HTTPS 和 `ADMIN_ORIGINS`。

管理员密码长度要求为 8–128 位；首次设置时由本人在本机输入。

已实现内容分类、图片素材、内容草稿与发布、首页配置和公众内容展示；基础富文本已支持；素材删除、首页推荐排序和竞赛功能仍待完成。
