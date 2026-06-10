// src/db/prisma.ts
// ============================================================
// Prisma Client 单例
// 在 Node.js 单进程中共享同一个连接池，避免连接数爆炸
// ============================================================

import { PrismaClient } from '@prisma/client';
import { appConfig } from '../config/env';

// 在开发模式下记录所有 Prisma 查询日志，生产环境只记录错误和慢查询
const logLevels: ('query' | 'info' | 'warn' | 'error')[] = appConfig.isDev
  ? ['query', 'warn', 'error']
  : ['warn', 'error'];

const prisma = new PrismaClient({
  log: logLevels,
});

// 开发环境下，防止 ts-node-dev 热重载时创建多个 Prisma 实例
// 原理：将实例挂到 global 上，热重载时复用
if (appConfig.isDev) {
  const globalWithPrisma = global as typeof globalThis & {
    _prismaClient?: PrismaClient;
  };
  if (!globalWithPrisma._prismaClient) {
    globalWithPrisma._prismaClient = prisma;
  }
}

export { prisma };
