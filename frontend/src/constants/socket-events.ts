// src/constants/socket-events.ts
// ============================================================
// Socket.io 事件名常量
// 与后端 src/types/index.ts 中的 SOCKET_EVENTS 完全一致
// 前后端从各自的此文件 import，保持同步，杜绝拼写错误
// ============================================================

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

export type SocketEventName = (typeof SOCKET_EVENTS)[keyof typeof SOCKET_EVENTS];
