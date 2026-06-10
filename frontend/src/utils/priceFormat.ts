// 修复：userId生成重构（用户_XXXX格式）+ maskUserId适配新格式
// src/utils/priceFormat.ts
// ============================================================
// 价格格式化 + 用户身份工具集
// 所有金额展示统一经过此模块，杜绝分散的 parseFloat / toFixed
// ============================================================

/**
 * 将元字符串解析为数字（保留两位小数精度）
 * @param yuanStr - 后端返回的元字符串（如 "110.00"）
 * @returns 数字类型的元金额，解析失败返回 0
 */
export function parseYuan(yuanStr: string): number {
  const n = parseFloat(yuanStr);
  return isNaN(n) ? 0 : Math.round(n * 100) / 100;
}

/**
 * 将数字金额格式化为两位小数字符串
 * @param amount - 数字金额（元）
 * @returns 两位小数字符串（如 "110.00"）
 */
export function formatYuan(amount: number): string {
  return amount.toFixed(2);
}

/**
 * 格式化价格用于步进器展示
 * 整数部分正常显示，小数部分略小
 * @param amount - 数字金额（元）
 * @returns { integer: string, decimal: string }
 */
export function splitPriceYuan(amount: number): { integer: string; decimal: string } {
  const formatted = formatYuan(amount);
  const [intStr = '0', decStr = '00'] = formatted.split('.');
  return { integer: intStr, decimal: decStr.padEnd(2, '0').slice(0, 2) };
}

/**
 * 计算目标出价是否高于当前价 + 加价幅度
 * @returns 'JUMP_BID' | 'ALREADY_HIGHEST' | 'NORMAL'
 */
export type TooltipType = 'JUMP_BID' | 'ALREADY_HIGHEST' | 'NORMAL';

export function getTooltipType(
  targetPrice: number,
  currentPrice: number,
  minIncrement: number,
  isMeLeading: boolean,
): TooltipType {
  if (isMeLeading) return 'ALREADY_HIGHEST';
  if (targetPrice > currentPrice + minIncrement) return 'JUMP_BID';
  return 'NORMAL';
}

/**
 * 计算跳价差值（元）
 * @returns 差值金额（元），如 targetPrice=150, currentPrice=100 → 50
 */
export function getJumpDiff(targetPrice: number, currentPrice: number): number {
  return Math.max(0, Math.round((targetPrice - currentPrice) * 100) / 100);
}

// ——————————————————————————————————————————
// 用户身份工具
// ——————————————————————————————————————————

/**
 * 生成新的用户 ID（中文 + 4 位数字，辨识度高）
 * 格式：用户_8392
 * sessionStorage 确保同 Tab 刷新后保持不变，不同 Tab 各自独立
 */
export function generateUserId(): string {
  const num = Math.floor(1000 + Math.random() * 9000); // 1000-9999
  return `用户_${num}`;
}

/**
 * 用户 ID 展示脱敏
 * - 新格式「用户_XXXX」：辨识度已足够，直接展示
 * - 旧格式兼容（如 user_1234_xyz）：取前 8 位截断
 * @param userId - 原始用户 ID
 * @returns 展示用的用户标识
 */
export function maskUserId(userId: string): string {
  if (!userId) return '匿名用户';
  // 「用户_XXXX」格式：直接展示，无需脱敏
  if (userId.startsWith('用户_')) return userId;
  // 旧格式兼容（如 user_1234_xyz）：取前8位
  if (userId.length > 8) return userId.slice(0, 8) + '...';
  return userId;
}

/**
 * 获取用户显示名（用于排行榜和弹幕）
 * @param userId - 原始用户 ID
 * @param currentUserId - 当前登录用户 ID
 * @returns 显示名
 */
export function getDisplayName(userId: string, currentUserId: string): string {
  if (userId === currentUserId) return '我';
  return maskUserId(userId);
}