// src/socket/handlers/auction.handler.ts
// ============================================================
// 竞拍相关 Socket 事件处理器
// 职责：监听客户端事件、读取 Redis、向客户端推送状态
// ============================================================
//
// 事件契约（与 src/types/index.ts 中 SOCKET_EVENTS 严格对应）：
//
//   客户端 → 服务端:
//     join_auction    { auctionId }   加入房间
//     leave_auction   { auctionId }   离开房间
//     request_state   { auctionId }   断线重连后拉取最新状态
//
//   服务端 → 客户端:
//     joined_success  { auctionId, serverTime }
//     auction_state   AuctionStatePayload
//     error_event     { code, message }
// ============================================================

import type { Server, Socket } from 'socket.io';
import { redis } from '../../db/redis';
import { getAuctionState, buildLeaderboardKey, parseLeaderboard } from '../../services/auction.service';
import {
  SOCKET_EVENTS,
  type ClientToServerEvents,
  type ServerToClientEvents,
  type InterServerEvents,
  type SocketData,
  type AuctionStatePayload,
  type SocketErrorPayload,
} from '../../types';

// 类型别名，简化后续签名
type AuctionIo = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

type AuctionSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

// ——————————————————————————————————————————
// 工具函数
// ——————————————————————————————————————————

/** 向当前 socket 推送标准化错误事件 */
function emitError(socket: AuctionSocket, code: number, message: string): void {
  const payload: SocketErrorPayload = { code, message };
  socket.emit(SOCKET_EVENTS.ERROR_EVENT, payload);
}

/** 校验 auctionId 是否合法（非空字符串） */
function isValidAuctionId(id: unknown): id is string {
  return typeof id === 'string' && id.trim().length > 0;
}

// ——————————————————————————————————————————
// 事件处理函数（每个事件独立函数，便于单元测试）
// ——————————————————————————————————————————

/**
 * 处理 join_auction 事件
 * 加入竞拍房间，确保一个 socket 同时只在一个竞拍房间
 */
function handleJoinAuction(
  socket: AuctionSocket,
  payload: { auctionId: string },
): void {
  try {
    const { auctionId } = payload;

    // ① 参数校验
    if (!isValidAuctionId(auctionId)) {
      emitError(socket, 400, 'auctionId 参数无效');
      return;
    }

    // ② 离开所有已加入的竞拍房间（除自身 socket.id 房间外）
    // socket.rooms 是一个 Set，默认包含自身的 socket.id
    // 通过遍历清理，确保用户不会同时存在于多个竞拍房间
    socket.rooms.forEach((room) => {
      if (room !== socket.id) {
        socket.leave(room);
        console.log(`[Socket] 用户 ${socket.id} 离开旧房间: ${room}`);
      }
    });

    // ③ 加入目标竞拍房间
    // 房间名直接使用 auctionId（如 "1001"），与 Redis Key 的 auction_id 一致
    socket.join(auctionId);

    // ④ 向请求者回复加入成功，附带服务器时间用于前端校时
    socket.emit(SOCKET_EVENTS.JOINED_SUCCESS, {
      auctionId,
      serverTime: Date.now(),
    });

    console.log(`[Socket] 用户 ${socket.id} 加入房间 auction:${auctionId}`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '加入房间失败';
    console.error(`[Socket] join_auction 异常 [${socket.id}]:`, msg);
    emitError(socket, 500, '加入房间失败，请重试');
  }
}

/**
 * 处理 request_state 事件（断线重连核心）
 *
 * 触发时机：前端 WebSocket 断线重连成功后，主动发送此事件拉取最新状态。
 * 这是 PRD「断线重连后平滑过渡」功能的服务端实现。
 * 关键原则：只向请求者推送（socket.emit），绝不广播给整个房间。
 */
async function handleRequestState(
  socket: AuctionSocket,
  payload: { auctionId: string },
): Promise<void> {
  try {
    const { auctionId } = payload;

    // ① 参数校验
    if (!isValidAuctionId(auctionId)) {
      emitError(socket, 400, 'auctionId 参数无效');
      return;
    }

    // ② 从 Redis HGETALL 读取竞拍核心状态（单次网络往返，8 个字段全部获取）
    const state = await getAuctionState(auctionId);
    if (!state) {
      // 竞拍 Key 在 Redis 中不存在（已过期或未初始化）
      emitError(socket, 404, '竞拍不存在或已过期');
      return;
    }

    // ③ 从 Redis ZSet 获取总出价次数（ZCARD，O(1) 操作）
    const leaderboardKey = buildLeaderboardKey(auctionId);
    const bidCount = await redis.zcard(leaderboardKey);

    // ✅ 新增：获取 TOP 5 排行榜数据并解析
    const rawLeaderboard = await redis.zrevrange(leaderboardKey, 0, 4, 'WITHSCORES');
    const leaderboard = parseLeaderboard(rawLeaderboard);

    // ④ 单位转换：分 → 元（与 HTTP 接口保持一致）
    const currentPriceYuan = (Number(state.current_price) / 100).toFixed(2);
    const minIncrementYuan = (Number(state.min_increment) / 100).toFixed(2);

    // ⑤ 构造完整状态 Payload（含 serverTime 用于前端倒计时校准，含商品信息供前端展示）
    const statePayload: AuctionStatePayload = {
      auctionId,
      currentPrice:  currentPriceYuan,
      winnerId:      state.winner_id,
      endTimeMs:     Number(state.end_time_ms),
      status:        state.status,
      minIncrement:  minIncrementYuan,
      bidCount,
      // 服务端当前时间戳：前端用 endTimeMs - serverTime 算出剩余毫秒，
      // 再加上本地 Date.now() 做偏移补偿，彻底解决客户端时钟偏差
      serverTime:    Date.now(),
      // 商品信息（从 Redis HGETALL 中携带，前端无需单独调商品 API）
      productName:   state.product_name  ?? '',
      productImage:  state.product_image ?? '',
      leaderboard, // ✅ 新增：排行榜数据
    };

    // ⑥ 仅向请求者推送（socket.emit），不广播给房间内其他用户
    //    断线重连时，其他用户不需要收到这条消息，保持安静重连体验
    socket.emit(SOCKET_EVENTS.AUCTION_STATE, statePayload);

    console.log(
      `[Socket] request_state 已响应 → socket:${socket.id} auction:${auctionId}`,
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '获取竞拍状态失败';
    console.error(`[Socket] request_state 异常 [${socket.id}]:`, msg);
    emitError(socket, 500, '获取竞拍状态失败，请稍后重试');
  }
}

/**
 * 处理 leave_auction 事件
 * 用户主动离开竞拍页面时调用（浏览器关闭/跳转页面）
 */
function handleLeaveAuction(
  socket: AuctionSocket,
  payload: { auctionId: string },
): void {
  try {
    const { auctionId } = payload;
    if (!isValidAuctionId(auctionId)) {
      return; // 离开事件的参数错误静默处理，不需要回复客户端
    }
    socket.leave(auctionId);
    console.log(`[Socket] 用户 ${socket.id} 离开房间 auction:${auctionId}`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '未知错误';
    console.error(`[Socket] leave_auction 异常 [${socket.id}]:`, msg);
  }
}

/**
 * 处理 disconnect 事件
 * socket.io 网络断开时自动触发，框架会自动清理 socket.rooms，无需手动操作
 */
function handleDisconnect(socket: AuctionSocket, reason: string): void {
  console.log(`[Socket] 连接断开: ${socket.id} | 原因: ${reason}`);
}

// ——————————————————————————————————————————
// 注册入口（由 socket/index.ts 调用）
// ——————————————————————————————————————————

/**
 * 将所有竞拍相关 Socket 事件处理器注册到 io 实例上
 * 通过 io.on('connection') 为每个新连接绑定处理函数
 */
export function registerAuctionHandlers(io: AuctionIo): void {
  io.on('connection', (socket: AuctionSocket) => {
    console.log(`[Socket] 新连接建立: ${socket.id}`);

    // 注册竞拍房间事件
    socket.on(SOCKET_EVENTS.JOIN_AUCTION, (payload) =>
      handleJoinAuction(socket, payload),
    );

    // 注册断线重连状态拉取事件（async handler，需要包裹 Promise）
    socket.on(SOCKET_EVENTS.REQUEST_STATE, (payload) => {
      // socket.io 不原生支持 async 事件回调的错误捕获，
      // 在此显式处理 Promise rejection，防止 unhandledRejection
      handleRequestState(socket, payload).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : '未知错误';
        console.error(`[Socket] request_state unhandled rejection [${socket.id}]:`, msg);
        emitError(socket, 500, '服务器内部错误');
      });
    });

    // 注册主动离开事件
    socket.on(SOCKET_EVENTS.LEAVE_AUCTION, (payload) =>
      handleLeaveAuction(socket, payload),
    );

    // 注册断开连接事件
    socket.on('disconnect', (reason: string) =>
      handleDisconnect(socket, reason),
    );
  });

  console.log('[Socket] 竞拍事件处理器注册完成');
}
