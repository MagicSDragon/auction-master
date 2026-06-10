// src/types/index.ts
// ============================================================
// 前端共享类型定义
// 与后端 src/types/index.ts 中的 Socket Payload 类型保持同步
//
// ⚠️ 重构追加：LeaderboardItem、AuctionViewStatus、StepperState
// ============================================================

// ——————————————————————————————————————————
// 后端 Socket Payload 类型（从后端复制，保持一致）
// ——————————————————————————————————————————

/**
 * bid_update 事件 Payload
 * 任意一次出价成功后，服务端广播给竞拍房间内所有人
 */
export interface BidUpdatePayload {
  auctionId: string;
  /** 当前最高出价，元，保留两位小数（如 "110.00"） */
  currentPrice: string;
  /** 当前最高出价者用户 ID */
  winnerId: string;
  /** 竞拍结束时间戳（毫秒），延时触发后会更新 */
  endTimeMs: number;
  /** 本场竞拍累计出价次数 */
  bidCount: number;
  /** 本次出价是否触发了延时机制（前端用于特效展示） */
  isExtended: boolean;
  /**
   * ⚠️ 文档缺陷 1：bid_update 缺少 leaderboard 字段
   * 后端已实现但文档未同步，前端做可选处理
   */
  leaderboard?: LeaderboardItem[];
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
   * 前端用 endTimeMs - serverTime 计算剩余时间，再结合本地 Date.now() 校准
   */
  serverTime: number;
  /** 商品名称 */
  productName: string;
  /** 商品图片 URL，无图时为空字符串 */
  productImage: string;
  /**
   * ⚠️ 文档缺陷 4：auction_state 的 leaderboard 字段做可选处理
   */
  leaderboard?: LeaderboardItem[];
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
// 前端状态机类型
// ——————————————————————————————————————————

/**
 * 竞拍连接状态机（显式枚举所有可能状态）
 * 用于控制 UI 展示和 Socket 行为
 */
export type AuctionConnectionStatus =
  | 'idle'          // 初始状态，尚未连接
  | 'connecting'    // Socket 连接中
  | 'joining'       // 已连接，正在加入房间（emit join_auction）
  | 'active'        // 竞拍进行中，已成功加入房间
  | 'reconnecting'  // 断线，socket.io 自动重连中
  | 'ended'         // 竞拍已正常结束
  | 'cancelled'     // 竞拍被主播取消
  | 'error';        // 不可恢复的错误（如网络彻底断开）

/**
 * 前端竞拍业务状态（覆盖原有 AuctionConnectionStatus 的展示层）
 * 用于 AuctionBottomSheet 状态路由
 */
export type AuctionViewStatus =
  | 'BIDDING'              // 竞拍进行中（active + 本地未超时）
  | 'ENDING_TRANSITION'    // 过渡态：竞拍刚结束，等待 5s 后跳转
  | 'WON'                  // 当前用户中标
  | 'LOST';                // 竞拍结束，当前用户未中标（含流拍）

/**
 * 步进器本地状态（不上传后端，只在确认出价时使用）
 */
export interface StepperState {
  /** 用户调节的目标出价金额（元） */
  targetPrice: number;
}

/**
 * 排行榜条目
 */
export interface LeaderboardItem {
  userId: string;
  price: string; // 元
}

/**
 * 出价流水单条记录（用于 BidFeed 展示）
 */
export interface BidFeedItem {
  /** 本地唯一 ID（时间戳+随机数，避免 key 冲突） */
  id: string;
  winnerId: string;
  /** 出价金额，元 */
  price: string;
  timestamp: number;
  /** 是否高额出价（新价格 ≥ 上一价格 × 1.5，用于触发高额特效）*/
  isHighValue: boolean;
}

/**
 * useAuction Hook 的完整返回值类型
 * 组件只需解构这个接口，不直接操作 Socket
 */
export interface UseAuctionReturn {
  /** 当前连接状态 */
  connectionStatus: AuctionConnectionStatus;
  /** 当前最高出价，元，展示用 */
  currentPrice: string;
  /** 当前最高出价者用户 ID */
  winnerId: string;
  /** 竞拍结束时间戳（毫秒） */
  endTimeMs: number;
  /** 本场累计出价次数 */
  bidCount: number;
  /** 最低加价幅度（元字符串，如 "10.00"） */
  minIncrement: string;
  /** 最低加价幅度（数字，元），从 /info 预拉取，供步进器使用 */
  minIncrementNum: number;
  /** 出价流水（最近 20 条） */
  bidFeed: BidFeedItem[];
  /** 当前用户是否正在领先 */
  isLeading: boolean;
  /**
   * 服务端与本地的时差（毫秒）
   * correctedNow = Date.now() - serverTimeDelta
   * 用于 Countdown 组件计算精确剩余时间
   */
  serverTimeDelta: number;
  /** 提交出价（金额单位：元，number） */
  placeBid: (amountYuan: number) => Promise<void>;
  /** 出价请求进行中（用于按钮 disabled + loading 状态） */
  isBidding: boolean;
  /** 商品名称 */
  productName: string;
  /** 商品图片 URL，无图时为空字符串 */
  productImage: string;
  // ── 落锤成交庆典 Modal（auction_ended WS 事件驱动）──
  /** 竞拍结束时的最终得标者 ID */
  finalWinnerId: string;
  /** 最终成交价（元字符串，如 "120.00"） */
  finalPrice: string;
  /** 是否展示庆典 Modal */
  showWinnerModal: boolean;
  /** 关闭庆典 Modal（将 showWinnerModal 置 false） */
  closeWinnerModal: () => void;
  // ── 排行榜（追加）──
  /** 出价排行榜，最多 5 条 */
  leaderboard: LeaderboardItem[];
}

// ——————————————————————————————————————————
// Toast 通知类型
// ——————————————————————————————————————————

export type ToastType = 'success' | 'error' | 'info';

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
}
