import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline';
import { config } from 'dotenv';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../apps/api/dist/generated/prisma/client.js';
import { hashPassword } from '../apps/api/dist/modules/auth/password.js';

config({ quiet: true });
const url = new URL(process.env.DATABASE_URL ?? 'mysql://invalid/invalid');
if (url.hostname !== '127.0.0.1' || url.pathname !== '/zcvc_quiz_dev' || decodeURIComponent(url.username) !== 'zcvc_quiz_dev') throw new Error('只允许在本机专用开发库初始化');
if (!stdin.isTTY || !stdout.isTTY) throw new Error('请在本机交互式终端运行此脚本');

function ask(label) {
  const rl = createInterface({ input: stdin, output: stdout });
  return new Promise(resolve => rl.question(label, value => { rl.close(); resolve(value.trim()); }));
}
function passwordPrompt(label) {
  return new Promise((resolve, reject) => {
    let value = '';
    stdout.write(label); stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
    const end = () => { stdin.removeListener('data', onData); stdin.setRawMode(false); stdin.pause(); stdout.write('\n'); };
    const onData = chunk => {
      for (const c of chunk) {
        if (c === '\u0003') { end(); reject(new Error('已取消')); return; }
        if (c === '\r' || c === '\n') { end(); resolve(value); return; }
        if (c === '\u007f' || c === '\b') value = [...value].slice(0, -1).join('');
        else if (c >= ' ' && value.length < 128) value += c;
      }
    };
    stdin.on('data', onData);
  });
}

let username = '';
while (!/^[A-Za-z0-9_]{3,64}$/.test(username)) {
  username = await ask('设置管理员账号（例如 admin，3–64 位字母、数字或下划线）：');
  if (!/^[A-Za-z0-9_]{3,64}$/.test(username)) console.log('账号不能为空，且只能使用 3–64 位字母、数字或下划线，请重新输入。');
}
const password = await passwordPrompt('设置管理员密码（至少 8 位，不会显示）：');
const confirm = await passwordPrompt('再次输入密码：');
if (password !== confirm) throw new Error('两次密码不一致，未创建账号');
const passwordHash = await hashPassword(password);
const prisma = new PrismaClient({ adapter: new PrismaMariaDb(process.env.DATABASE_URL) });
try {
  await prisma.$transaction(async tx => {
    const rows = await tx.$queryRaw`SELECT id FROM roles WHERE code = 'SUPER_ADMIN' FOR UPDATE`;
    if (rows.length !== 1) throw new Error('缺少超级管理员角色，请先运行角色初始化');
    if (await tx.adminUser.count()) throw new Error('管理员账号已存在，禁止重复初始化');
    const role = await tx.role.findUniqueOrThrow({ where: { code: 'SUPER_ADMIN' } });
    await tx.adminUser.create({ data: { username, nickname: username, passwordHash, roles: { create: { roleId: role.id } } } });
  });
  console.log('超级管理员已创建。');
} catch (error) {
  console.error('未能创建管理员：', error instanceof Error ? error.message : '未知错误');
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
