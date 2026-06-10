// src/socket/index.ts
// ============================================================
// Socket.io 单例初始化与全局导出
// 职责：仅负责 io 实例的创建、配置和导出，不写任何业务逻辑
// ============================================================
//
// 循环依赖防护说明：
//   auction.service.ts → getIo()（单向依赖）
//   auction.handler.ts → auction.service（单向依赖）
//   auction.handler.ts ← registerAuctionHandlers ← initSocket（内部调用）
//   ✅ 无循环：service 只 import getIo，不 import handler
// ============================================================

import { Server } from 'socket.io';
import type { Server as HttpServer } from 'http';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData,
} from '../types';
import { registerAuctionHandlers } from './handlers/auction.handler';

// ——————————————————————————————————————————
// io 单例（模块作用域私有，通过 getIo() 暴露）
// ——————————————————————————————————————————
type AuctionIo = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

let io: AuctionIo | null = null;

// ——————————————————————————————————————————
// 初始化函数（由 app.ts bootstrap 调用）
// ——————————————————————————————————————————

/**
 * 初始化 Socket.io 服务，挂载到已有的 HTTP Server 上
 * 必须在 httpServer.listen() 之前调用，确保 WS 升级握手正常
 *
 * @param httpServer - 由 http.createServer(expressApp) 创建的原生 HTTP Server
 */
export function initSocket(httpServer: HttpServer): AuctionIo {
  io = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    SocketData
  >(httpServer, {
    cors: {
      // 开发环境允许所有来源；生产环境替换为具体域名
      origin: '*',
      methods: ['GET', 'POST'],
    },
    // 连接超时：60 秒无活动则断开（长连接场景适当放大）
    pingTimeout: 60000,
    // 心跳间隔：25 秒（标准值，确保 NAT 不会断开空闲连接）
    pingInterval: 25000,
    // 允许的传输方式：优先 WebSocket，降级到轮询
    transports: ['websocket', 'polling'],
  });

  // 将所有竞拍相关事件处理逻辑委托给 handler 文件（职责分离）
  registerAuctionHandlers(io);

  console.log('[Socket] Socket.io 初始化完成');
  return io;
}

/**
 * 获取 io 单例（供 service 层调用广播）
 * 若在 initSocket() 之前调用，抛出明确错误而非返回 undefined
 */
export function getIo(): AuctionIo {
  if (!io) {
    throw new Error(
      '[Socket] io 实例尚未初始化！请确保在 initSocket() 之后再调用 getIo()',
    );
  }
  return io;
}
