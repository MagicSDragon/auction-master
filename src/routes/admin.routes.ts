// src/routes/admin.routes.ts
// ============================================================
// 管理后台路由
// 职责：将管理接口路径映射到 Controller，统一挂载 adminAuth 中间件
//
// 完整路径（挂载在 /api/admin 下）：
//   GET  /api/admin/auctions/latest        — 获取最新竞拍概览
//   GET  /api/admin/auctions/:id           — 按 ID 获取竞拍概览
//   POST /api/admin/auctions/init          — 新建竞拍
//   POST /api/admin/auctions/:id/cancel    — 取消竞拍
//   POST /api/admin/auctions/:id/end       — 提前结束竞拍
//
// 鉴权：adminAuth 中间件前置挂载到路由器级别，
//       所有子路由自动继承，无需在每个 Controller 中重复鉴权
// ============================================================

import { Router } from 'express';
import { adminAuth } from '../middleware/adminAuth';
import {
  getLatestAuctionController,
  getAuctionOverviewController,
  createAuctionController,
  initAuctionController,
  cancelAuctionController,
  endAuctionController,
} from '../controllers/admin.controller';

const router = Router();

// ── 路由器级鉴权（所有 /api/admin/* 接口均需通过此中间件）──
router.use(adminAuth);

// ────────────────────────────────────────────────────────────
// ⚠️  路由注册顺序关键：
//   /auctions/latest 和 /auctions/init 必须在 /auctions/:id 之前注册
//   否则 Express 会将 "latest" / "init" 当作 :id 参数匹配
// ────────────────────────────────────────────────────────────

/**
 * GET /api/admin/auctions/latest
 * 获取 MySQL 中最新竞拍的实时概览（管理后台首屏快速定位）
 */
router.get('/auctions/latest', getLatestAuctionController);

/**
 * POST /api/admin/auctions
 * 发布真实竞拍（接收表单参数：name, imageUrl, startingPrice, minIncrement, durationSeconds）
 * ⚠️ 必须在 /auctions/init 和 /auctions/:id 之前注册
 */
router.post('/auctions', createAuctionController);

/**
 * POST /api/admin/auctions/init
 * 一键初始化测试竞拍（兼容旧接口，复用 TEST_AUCTION_CONFIG）
 */
router.post('/auctions/init', initAuctionController);

/**
 * GET /api/admin/auctions/:id
 * 按 auctionId 查询竞拍实时概览
 */
router.get('/auctions/:id', getAuctionOverviewController);

/**
 * POST /api/admin/auctions/:id/cancel
 * 主动取消指定竞拍（广播 auction_cancelled）
 * Body: { reason?: string }
 */
router.post('/auctions/:id/cancel', cancelAuctionController);

/**
 * POST /api/admin/auctions/:id/end
 * 提前结束指定竞拍（广播 auction_ended）
 */
router.post('/auctions/:id/end', endAuctionController);

export { router as adminRouter };
