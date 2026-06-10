// src/utils/haptics.ts
// ============================================================
// H5 震动反馈封装
// 用于增强沉浸感，区分三个优先级的震动模式
// ============================================================
//
// 调用时机约束（在 useAuction.ts 的 bid_update 事件中调用）：
//   收到 bid_update，非自己出价            → haptics.light()
//   收到 bid_update，winnerId === 自己      → haptics.heavy()
//   收到 bid_update，winnerId !== 自己（之前是自己领先）→ haptics.alert()
//
// 注意：navigator.vibrate 在 iOS Safari 上不支持，已做降级处理
// ============================================================

/**
 * 安全执行震动（忽略不支持的浏览器）
 */
const vibrate = (pattern: number | number[]): void => {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // 部分浏览器禁止在 iframe 内震动，静默失败
  }
};

export const haptics = {
  /**
   * 轻触反馈
   * 场景：房间内有人出价（非自己）
   * 模式：单次短震 30ms
   */
  light: (): void => vibrate(30),

  /**
   * 强力反馈
   * 场景：自己出价成功并领先
   * 模式：两次中震，节奏感强，正向强化
   */
  heavy: (): void => vibrate([60, 30, 60]),

  /**
   * 警报反馈
   * 场景：被他人超越（之前是自己领先）
   * 模式：三次急促震动，制造紧迫感，促使用户立即反应
   */
  alert: (): void => vibrate([80, 40, 80, 40, 80]),

  /**
   * 延时触发反馈
   * 场景：出价触发了倒计时延时机制
   * 模式：一长两短，区别于普通出价
   */
  extended: (): void => vibrate([100, 50, 40, 50, 40]),
} as const;

export type HapticType = keyof typeof haptics;
