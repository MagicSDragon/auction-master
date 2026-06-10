// src/app.ts
// ============================================================
// Express 应用入口
// 职责：创建 Express 实例、注册中间件、挂载路由、启动服务
// ============================================================

import express, { Request, Response, NextFunction } from 'express';
import http from 'http';
import cors from 'cors';
import { appConfig } from './config/env';
import { loadLuaScripts, redis } from './db/redis';
import { prisma } from './db/prisma';
import { auctionRouter } from './routes/auction.routes';
import { adminRouter } from './routes/admin.routes';
import { initSocket } from './socket/index';

const app = express();

// 用原生 http.Server 包装 Express app
// Socket.io 需要直接访问 http.Server 完成 WebSocket 协议升级握手
// 所有 Express 路由和中间件行为不受影响
const httpServer = http.createServer(app);

// ============================================================
// 全局中间件
// ============================================================

// CORS 配置：允许前端携带 x-admin-secret 自定义头进行请求
app.use(cors({
  origin: '*', // 开发阶段允许所有源
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-admin-secret'], // 必须明确允许 x-admin-secret
}));

// 解析 JSON 请求体（Content-Type: application/json）
app.use(express.json());

// 解析 URL-encoded 请求体（表单提交兼容）
app.use(express.urlencoded({ extended: true }));

// 开发模式下输出请求日志（简易版，生产环境替换为 morgan 或 pino）
if (appConfig.isDev) {
  app.use((req: Request, _res: Response, next: NextFunction) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
    next();
  });
}

// ============================================================
// 健康检查接口（负载均衡/容器编排探活用）
// ============================================================

app.get('/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    env: appConfig.nodeEnv,
  });
});

// ============================================================
// API 路由挂载
// ============================================================

// 竞拍相关接口：/api/auctions/*
app.use('/api/auctions', auctionRouter);

// 管理后台接口：/api/admin/*（需携带 x-admin-secret 请求头）
app.use('/api/admin', adminRouter);

// ============================================================
// 404 处理（所有未匹配路由的兜底）
// ============================================================

app.use((_req: Request, res: Response) => {
  res.status(404).json({
    code: 404,
    message: '接口不存在，请检查请求路径和方法',
  });
});

// ============================================================
// 全局错误处理中间件
// Express 识别 4 参数函数为错误处理中间件（err 参数必须存在）
// 所有 Controller 中 next(err) 传递的错误都会到这里
// ============================================================

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  // 结构化错误信息
  const message = err instanceof Error ? err.message : '服务器内部错误';
  const stack   = err instanceof Error ? err.stack : undefined;

  console.error('[GlobalErrorHandler]', message);
  if (stack && appConfig.isDev) {
    console.error(stack);
  }

  // 生产环境不暴露 stack trace，只返回通用错误信息
  res.status(500).json({
    code: 500,
    message: appConfig.isDev ? message : '服务器内部错误，请稍后重试',
    ...(appConfig.isDev && stack ? { stack } : {}),
  });
});

// ============================================================
// 启动服务
// ============================================================

async function bootstrap(): Promise<void> {
  try {
    // ① 预加载 Lua 脚本到 Redis（SCRIPT LOAD，一次性操作）
    //    必须在服务接受请求前完成，否则首批出价请求会因 SHA 未加载而降级
    console.log('[Bootstrap] 正在预加载 Lua 脚本...');
    await loadLuaScripts();

    // ② 验证 MySQL 连接（发送一次简单查询探活）
    console.log('[Bootstrap] 正在验证 MySQL 连接...');
    await prisma.$connect();
    console.log('[Bootstrap] MySQL 连接成功');

    // ③ 初始化 Socket.io（必须在 httpServer.listen 之前完成）
    //    将 io 实例挂载到 httpServer 上，共享同一端口
    console.log('[Bootstrap] 正在初始化 Socket.io...');
    initSocket(httpServer);

    // ④ 启动 HTTP + WebSocket 监听
    httpServer.listen(appConfig.port, () => {
      console.log(`\n🚀 「实时竞拍大师」后端服务已启动！`);
      console.log(`   环境: ${appConfig.nodeEnv}`);
      console.log(`   地址: http://localhost:${appConfig.port}`);
      console.log(`   健康检查: http://localhost:${appConfig.port}/health`);
      console.log(`   WebSocket:  ws://localhost:${appConfig.port}\n`);
      console.log('📋 竞拍 REST 接口:');
      console.log(`   POST http://localhost:${appConfig.port}/api/auctions/test-init`);
      console.log(`   GET  http://localhost:${appConfig.port}/api/auctions/:id/state`);
      console.log(`   POST http://localhost:${appConfig.port}/api/auctions/:id/bid`);
      console.log('\n🔑 管理后台接口（需请求头 x-admin-secret）:');
      console.log(`   GET  http://localhost:${appConfig.port}/api/admin/auctions/latest`);
      console.log(`   GET  http://localhost:${appConfig.port}/api/admin/auctions/:id`);
      console.log(`   POST http://localhost:${appConfig.port}/api/admin/auctions/init`);
      console.log(`   POST http://localhost:${appConfig.port}/api/admin/auctions/:id/cancel`);
      console.log(`   POST http://localhost:${appConfig.port}/api/admin/auctions/:id/end\n`);
      console.log('🔌 Socket 事件:');
      console.log(`   join_auction / leave_auction / request_state\n`);
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Bootstrap] 启动失败:', message);
    // 启动失败时优雅退出，避免僵尸进程
    await gracefulShutdown(1);
  }
}

// ============================================================
// 优雅退出：关闭数据库连接后再退出进程
// ============================================================

async function gracefulShutdown(exitCode = 0): Promise<void> {
  console.log('\n[Shutdown] 正在优雅关闭服务...');
  try {
    // 先关闭 Socket.io（通知所有客户端断开，停止接受新连接）
    const { getIo } = await import('./socket/index');
    try {
      getIo().close();
      console.log('[Shutdown] Socket.io 已关闭');
    } catch {
      // Socket.io 未初始化时 getIo() 会抛出，忽略即可
    }
    await prisma.$disconnect();
    console.log('[Shutdown] MySQL 连接已关闭');
    redis.disconnect();
    console.log('[Shutdown] Redis 连接已关闭');
  } catch (err) {
    console.error('[Shutdown] 关闭连接时出错:', err);
  }
  process.exit(exitCode);
}

// 捕获进程信号（Docker stop / Ctrl+C）
process.on('SIGTERM', () => gracefulShutdown(0));
process.on('SIGINT',  () => gracefulShutdown(0));

// 捕获未处理的 Promise rejection（兜底，防止进程静默崩溃）
process.on('unhandledRejection', (reason) => {
  console.error('[UnhandledRejection]', reason);
  // 生产环境可选择直接退出，让容器重启
  // gracefulShutdown(1);
});

// 启动！
bootstrap();

export { app, httpServer };
