// src/middleware/adminAuth.ts
// ============================================================
// 管理后台鉴权中间件
// 职责：校验请求头 x-admin-secret 是否与环境变量 ADMIN_SECRET 匹配
// 使用方式：在 admin 路由上前置挂载
//   router.use(adminAuth);
//   router.post('/auctions', createAuctionController);
// ============================================================

import { Request, Response, NextFunction } from 'express';
import { timingSafeEqual } from 'crypto';
import { ADMIN_SECRET } from '../config/env';

/**
 * 鉴权头字段名（全小写，Express 自动将请求头名称转为小写）
 */
const ADMIN_SECRET_HEADER = 'x-admin-secret';

/**
 * 管理员鉴权中间件
 *
 * 通过流程：
 *   1. 读取请求头 x-admin-secret
 *   2. 与环境变量 ADMIN_SECRET 做常量时间比较（防止时序攻击）
 *   3. 匹配 → next()，不匹配/缺失 → 401
 *
 * ⚠️ 安全说明：
 *   - 本实现适用于内网 / 低风险管理场景，密钥通过 HTTPS 传输即可
 *   - 生产高安全需求场景应替换为 JWT + RBAC 方案
 */
export function adminAuth(req: Request, res: Response, next: NextFunction): void {
  const provided = req.headers[ADMIN_SECRET_HEADER];

  // 缺失：请求头完全没有携带密钥
  if (!provided) {
    res.status(401).json({
      code: 401,
      message: '缺少管理员密钥，请在请求头 x-admin-secret 中携带',
    });
    return;
  }

  // 类型保护：Express headers 值可能是 string | string[]
  const secretStr = Array.isArray(provided) ? (provided[0] ?? '') : provided;

  // ── 常量时间比较（防止时序攻击）──────────────────────────
  // timingSafeEqual 要求两个 Buffer 长度完全相同，
  // 长度不同时直接判定为不匹配，不进入比较逻辑
  let isValid = false;
  const bufA = Buffer.from(secretStr, 'utf8');
  const bufB = Buffer.from(ADMIN_SECRET, 'utf8');
  if (bufA.length === bufB.length) {
    isValid = timingSafeEqual(bufA, bufB);
  }

  if (!isValid) {
    res.status(401).json({
      code: 401,
      message: '无效的管理员密钥',
    });
    return;
  }

  // 鉴权通过，继续处理请求
  next();
}
