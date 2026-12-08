import 'dotenv/config';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../apps/api/dist/generated/prisma/client.js';

const raw = process.env.DATABASE_URL;
if (!raw) throw new Error('DATABASE_URL 未配置');
const url = new URL(raw);
if (url.hostname !== '127.0.0.1' || url.pathname !== '/zcvc_quiz_dev' || decodeURIComponent(url.username) !== 'zcvc_quiz_dev') {
  throw new Error('当前脚本只允许写入本机 zcvc_quiz_dev 开发库');
}
const prisma = new PrismaClient({ adapter: new PrismaMariaDb(raw) });
const roles = [
  { code: 'SUPER_ADMIN', name: '超级管理员' },
  { code: 'CONTENT_ADMIN', name: '内容管理员' },
  { code: 'QUIZ_ADMIN', name: '竞赛管理员' },
];
try {
  await prisma.$transaction(roles.map(role => prisma.role.upsert({ where: { code: role.code }, create: role, update: {} })));
  console.log('基础角色已就绪；未创建管理员账号。');
} finally {
  await prisma.$disconnect();
}
