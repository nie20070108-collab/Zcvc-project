import 'dotenv/config';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../apps/api/dist/generated/prisma/client.js';

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL 未配置，请先准备独立开发数据库。');
  process.exitCode = 1;
} else {
  const client = new PrismaClient({ adapter: new PrismaMariaDb(process.env.DATABASE_URL) });
  try {
    await client.$queryRaw`SELECT 1`;
    console.log('数据库连接检查通过。');
  } catch {
    console.error('数据库连接检查失败，请检查数据库服务、账号权限和本地配置。');
    process.exitCode = 1;
  } finally {
    await client.$disconnect();
  }
}
