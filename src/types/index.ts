// src/types/index.ts
// ============================================================
// 全局 TypeScript Interface / Type 定义
// 所有跨模块共享的类型都在此声明，Prisma 生成的类型除外
// ============================================================

// ——————————————————————————————————————————
// 统一 API 响应格式
// ——————————————————————————————————————————

/** 成功响应体 */
export interface ApiSuccess<T = unknown> {
  code: 0;
  message: string;
  data: T;
}

/** 错误响应体 */
export interface ApiError {
  code: number;
  message: string;
  details?: any;
}

export type ApiResponse<T = unknown> = ApiSuccess<T> | ApiError;

// ——————————————————————————————————————————
// Lua 脚本返回值类型
// Redis Lua 脚本 place_bid 的原始返回格式：
//   成功: [1, "OK", new_price_fen, winner_id, new_end_time_ms]
//   失败: [-N, "ERROR_CODE"]  或  [-5, "BID_TOO_LOW", min_price_fen]
// ——————————————————————————————————————————

/** Lua 脚本出价结果的状态码枚举 */
export const BidLuaCode = {
  SUCCESS: 1,
  DUPLICATE_BID: -1,
  RATE_LIMIT_EXCEEDED: -2,
  AUCTION_NOT_ACTIVE: -3,
  AUCTION_ENDED: -4,
  BID_TOO_LOW: -5,
} as const;

export type BidLuaCodeValue = (typeof BidLuaCode)[keyof typeof BidLuaCode];

/** Lua 返回的原始数组（ioredis 解析后为 (string | null)[]）*/
export type RawLuaResult = (string | null)[];

/** 解析后的出价成功结果 */
export interface BidSuccessResult {
  newPriceFen: number;
  winnerId: string;
  newEndTimeMs: number;
}

// ——————————————————————————————————————————
// Redis auction:state Hash 字段类型
// ——————————————————————————————————————————

/** Redis auction:state:{auction_id} 的完整字段（全为字符串，从 Redis 读取） */
export interface AuctionStateHash {
  current_price: string;   // 单位：分（整数字符串）
  winner_id: string;       // 用户 ID 字符串，无出价时为空字符串 ""
  end_time_ms: string;     // Unix 毫秒时间戳字符串
  status: string;          // "active" | "finished" | "cancelled"
  product_id: string;      // 商品 ID 字符串
  min_increment: string;   // 单位：分（整数字符串）
  extend_seconds: string;  // 延长秒数字符串
  extend_threshold_ms: string; // 延时触发阈值（毫秒字符串）
  // 商品展示信息（新增）——前端断线重连时通过 HGETALL 获取，无需单独商品 API
  product_name: string;    // 商品名称
  product_image: string;   // 商品图片 URL（无图时为空字符串）
}

// ——————————————————————————————————————————
// API 响应的竞拍状态（对外，单位为元）
// ——————————————————————————————————————————

/** GET /api/auctions/:id/state 的响应 data 字段 */
export interface AuctionStateResponse {
  auction_id: string;
  current_price: string;   // 元，如 "100.00"
  winner_id: string;
  end_time_ms: number;     // Unix 毫秒时间戳（number，方便前端计算倒计时）
  status: string;
  product_id: string;
  min_increment: string;   // 元，如 "10.00"
}

/** POST /api/auctions/:id/bid 的响应 data 字段 */
export interface BidResponseData {
  current_price: string;   // 元，如 "110.00"
  winner_id: string;
  end_time_ms: number;
}

// ——————————————————————————————————————————
// 请求体类型（Controller 层 zod 校验后的类型）
// ——————————————————————————————————————————

/** POST /api/auctions/:id/bid 请求体 */
export interface PlaceBidBody {
  user_id: string;
  bid_amount: string;  // 元，如 "110.00"
}

/** POST /api/auctions/test-init 响应 data */
export interface TestInitResponseData {
  auction_id: string;
  product_id: string;
  current_price: string;   // 元
  end_time_ms: number;
  message: string;
}

// ——————————————————————————————————————————
// Socket.io 事件名常量（阶段 3/4 共用）
// 前后端统一从此文件 import，杜绝事件名拼写错误
// ——————————————————————————————————————————

export const SOCKET_EVENTS = {
  // ── 客户端 → 服务端 ─────────────────────
  JOIN_AUCTION:    'join_auction',   // 加入竞拍房间
  LEAVE_AUCTION:   'leave_auction',  // 主动离开房间
  REQUEST_STATE:   'request_state',  // 断线重连后拉取最新状态
  // ── 服务端 → 客户端 ─────────────────────
  JOINED_SUCCESS:  'joined_success', // 加入成功确认（附带服务器时间）
  BID_UPDATE:      'bid_update',     // 出价成功后广播（房间级）
  AUCTION_STATE:   'auction_state',  // 响应 request_state（仅发给请求者）
  AUCTION_ENDED:   'auction_ended',  // 竞拍正常结束广播
  AUCTION_CANCELLED: 'auction_cancelled', // 主播取消竞拍广播
  ERROR_EVENT:     'error_event',    // 服务端异常推送给当前 socket
} as const;

/** SOCKET_EVENTS 值的联合类型（用于泛型约束） */
export type SocketEventName = (typeof SOCKET_EVENTS)[keyof typeof SOCKET_EVENTS];

// ——————————————————————————————————————————
// Socket.io Server → Client 事件 Payload 类型
// ——————————————————————————————————————————

/**
 * 排行榜单条记录
 */
export interface LeaderboardItem {
  userId: string;
  price: string;   // 元，如 "250.00"
  rank: number;    // 1-5
}

/**
 * bid_update 事件 Payload
 * 任意一次出价成功后，广播给竞拍房间内所有人
 */
export interface BidUpdatePayload {
  auctionId: string;
  /** 当前最高出价，元，保留两位小数（如 "110.00"） */
  currentPrice: string;
  /** 当前最高出价者用户 ID */
  winnerId: string;
  /** 竞拍结束时间戳（毫秒），延时触发后会更新 */
  endTimeMs: number;
  /** 本场竞拍累计出价次数（从 Redis ZSet ZCARD 获取） */
  bidCount: number;
  /** 本次出价是否触发了延时机制（前端用于特效展示） */
  isExtended: boolean;
  /** 排行榜数据 */
  leaderboard: LeaderboardItem[];
}

/**
 * auction_state 事件 Payload
 * 响应 request_state，仅发给请求者（断线重连场景）
 */
export interface AuctionStatePayload {
  auctionId: string;
  /** 当前最高出价，元 */
  currentPrice: string;
  winnerId: string;
  endTimeMs: number;
  /** 竞拍状态："active" | "finished" | "cancelled" */
  status: string;
  /** 最低加价幅度，元（前端用于动态计算出价按钮） */
  minIncrement: string;
  /** 累计出价次数 */
  bidCount: number;
  /**
   * 服务端当前时间戳（毫秒）
   * 前端用 endTimeMs - serverTime 计算剩余时间，再结合本地 Date.now() 校准，
   * 彻底消除客户端时钟偏差导致的倒计时误差
   */
  serverTime: number;
  /** 商品名称（新增） */
  productName: string;
  /** 商品图片 URL，无图时为空字符串（新增） */
  productImage: string;
  /** 排行榜数据 */
  leaderboard: LeaderboardItem[];
}

/**
 * joined_success 事件 Payload
 */
export interface JoinedSuccessPayload {
  auctionId: string;
  /** 服务器时间戳（毫秒），前端用于校时 */
  serverTime: number;
}

/**
 * auction_ended 事件 Payload
 */
export interface AuctionEndedPayload {
  auctionId: string;
  winnerId: string;
  /** 最终成交价，元 */
  finalPrice: string;
}

/**
 * auction_cancelled 事件 Payload
 */
export interface AuctionCancelledPayload {
  auctionId: string;
  reason: string;
}

/**
 * error_event 事件 Payload
 */
export interface SocketErrorPayload {
  code: number;
  message: string;
}

// ——————————————————————————————————————————
// Socket.io 服务端事件映射（泛型类型安全）
// 用于 Server<ClientEvents, ServerEvents> 泛型参数
// ——————————————————————————————————————————

/** 客户端发送给服务端的事件映射 */
export interface ClientToServerEvents {
  [SOCKET_EVENTS.JOIN_AUCTION]:  (payload: { auctionId: string }) => void;
  [SOCKET_EVENTS.LEAVE_AUCTION]: (payload: { auctionId: string }) => void;
  [SOCKET_EVENTS.REQUEST_STATE]: (payload: { auctionId: string }) => void;
}

/** 服务端发送给客户端的事件映射 */
export interface ServerToClientEvents {
  [SOCKET_EVENTS.JOINED_SUCCESS]:    (payload: JoinedSuccessPayload)    => void;
  [SOCKET_EVENTS.BID_UPDATE]:        (payload: BidUpdatePayload)        => void;
  [SOCKET_EVENTS.AUCTION_STATE]:     (payload: AuctionStatePayload)     => void;
  [SOCKET_EVENTS.AUCTION_ENDED]:     (payload: AuctionEndedPayload)     => void;
  [SOCKET_EVENTS.AUCTION_CANCELLED]: (payload: AuctionCancelledPayload) => void;
  [SOCKET_EVENTS.ERROR_EVENT]:       (payload: SocketErrorPayload)      => void;
}

/** Socket 服务端间数据（暂无跨服务器通信，预留空接口） */
export interface InterServerEvents {}

/** 每个 Socket 的附加数据（可扩展，如用户身份） */
export interface SocketData {
  userId?: string;
}
