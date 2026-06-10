// src/routes/auction.routes.ts
// ============================================================
// 路由定义
// 职责：将 HTTP 路径 + 方法映射到对应的 Controller 函数
// ============================================================

import { Router } from 'express';
import {
  placeBidController,
  getAuctionStateController,
  testInitController,
  getAuctionListController,
  getAuctionInfoController,
} from '../controllers/auction.controller';

const router = Router();

// ——————————————————————————————————————————
// 竞拍场次相关路由
// ⚠️ 顺序关键：精确路径必须在 /:id/* 通配路由之前注册
// ——————————————————————————————————————————

/**
 * GET /api/auctions
 * 大厅竞拍列表（active + pending 场次，MySQL + Redis 并行合并）
 * ⚠️ 必须在 /:id/* 之前注册，否则 Express 会将空路径当作 :id 匹配
 */
router.get('/', getAuctionListController);

/**
 * POST /api/auctions/test-init
 * 测试用：一键初始化测试竞拍数据（MySQL + Redis）
 * ⚠️ 必须在 /:id/* 之前注册，防止 "test-init" 被当作 :id 匹配
 */
router.post('/test-init', testInitController);

/**
 * GET /api/auctions/:id/info
 * 竞拍静态信息（商品名、图片、起拍价等），供 AuctionRoom 在 WS 连接前预拉取
 * ⚠️ 必须在 /:id/state 之前注册以保持路由清晰（实际上 Express 按请求方法区分，顺序影响不大，但保持一致）
 */
router.get('/:id/info', getAuctionInfoController);

/**
 * GET /api/auctions/:id/state
 * 获取竞拍实时状态（从 Redis HGETALL，毫秒级响应）
 */
router.get('/:id/state', getAuctionStateController);

/**
 * POST /api/auctions/:id/bid
 * 提交出价（核心高频接口，走 Redis Lua 原子脚本）
 * Body: { user_id: string, bid_amount: string }
 */
router.post('/:id/bid', placeBidController);

export { router as auctionRouter };
