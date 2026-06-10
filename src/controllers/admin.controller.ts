// src/controllers/admin.controller.ts
// ============================================================
// 管理后台 HTTP 接口处理层
// 职责：参数校验、调用 AdminService、格式化 HTTP 响应
// 所有接口已由 adminAuth 中间件前置鉴权，此层不再重复鉴权逻辑
// ============================================================

import { Request, Response, NextFunction } from 'express';
import {
  getLatestAuctionOverview,
  getAuctionOverviewById,
  adminInitAuction,
  createAuction,
  cancelAuction,
  endAuctionEarly,
} from '../services/admin.service';
import { z } from 'zod';

// ——————————————————————————————————————————
// 统一响应辅助（复用同样的规范，不抽到公共模块避免循环）
// ——————————————————————————————————————————

function ok<T>(res: Response, data: T, message = 'success', httpStatus = 200): void {
  res.status(httpStatus).json({ code: 0, message, data });
}

function fail(res: Response, message: string, httpStatus = 400, code = httpStatus): void {
  res.status(httpStatus).json({ code, message });
}

// ============================================================
// 接口 1：GET /api/admin/auctions/latest
// 返回 MySQL 中最新一条竞拍的实时 Redis 状态
// 用于管理后台打开时快速定位当前场次
// ============================================================

export async function getLatestAuctionController(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const overview = await getLatestAuctionOverview();

    if (!overview) {
      fail(res, '尚无竞拍记录，请先通过「新建竞拍」创建一场', 404, 404);
      return;
    }

    ok(res, overview, '获取成功');
  } catch (err) {
    next(err);
  }
}

// ============================================================
// 接口 2：GET /api/admin/auctions/:id
// 按指定 auctionId 获取竞拍概览（用于手动指定场次查询）
// ============================================================

export async function getAuctionOverviewController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auctionId = req.params['id'];
    if (!auctionId) {
      fail(res, '缺少 auction_id 路由参数', 400);
      return;
    }

    const overview = await getAuctionOverviewById(auctionId);

    if (!overview) {
      fail(res, `竞拍 ${auctionId} 不存在或 Redis 数据已过期`, 404, 404);
      return;
    }

    ok(res, overview, '获取成功');
  } catch (err) {
    next(err);
  }
}

// ============================================================
// 接口 3：POST /api/admin/auctions — 发布真实竞拍（如实表单参数）
// Body: { name, imageUrl?, startingPrice, minIncrement, durationSeconds }
// ============================================================

const createAuctionSchema = z.object({
  name: z.string().min(1, '商品名称不能为空').max(50, '商品名称不超过 50 字'),
  imageUrl: z.string().url('请输入有效的图片 URL').or(z.literal('')).optional().nullable(),
  startingPrice: z.coerce.number().positive('起拍价必须大于 0'),
  minIncrement: z.coerce.number().positive('加价幅度必须大于 0'),
  durationSeconds: z.coerce.number().refine(
    v => [60, 300, 600].includes(v),
    { message: '竞拍时长必须为 60 / 300 / 600 秒之一' }
  ),
}).refine(data => data.minIncrement <= data.startingPrice, {
  message: '加价幅度不能超过起拍价',
  path: ['minIncrement'],
});

export async function createAuctionController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = createAuctionSchema.safeParse(req.body);

    if (!result.success) {
      const firstError = result.error.errors[0];
      fail(res, `${firstError?.message}`, 400);
      return;
    }

    const { name, imageUrl, startingPrice, minIncrement, durationSeconds } = result.data;

    // ③ 调用服务层创建竞拍
    const createResult = await createAuction({
      name: name.trim(),
      imageUrl: imageUrl ? imageUrl.trim() : null,
      startingPrice,
      minIncrement,
      durationSeconds,
    });

    ok(res, createResult, `竞拍发布成功！auctionId=${createResult.auctionId}`, 201);
  } catch (err) {
    next(err);
  }
}

// ============================================================
// 接口 4：POST /api/admin/auctions/init — 一键初始化测试竞拍（兼容旧接口）
// 复用 TEST_AUCTION_CONFIG 配置，无需传参
// ============================================================

export async function initAuctionController(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await adminInitAuction();

    ok(
      res,
      result,
      `竞拍初始化成功！auction_id=${result.auctionId}，请将前端 AUCTION_ID 改为此值`,
      201,
    );
  } catch (err) {
    next(err);
  }
}

// ============================================================
// 接口 4：POST /api/admin/auctions/:id/cancel
// 主动取消进行中的竞拍，广播 auction_cancelled 给所有在场用户
// Body: { reason?: string }
// ============================================================

export async function cancelAuctionController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auctionId = req.params['id'];
    if (!auctionId) {
      fail(res, '缺少 auction_id 路由参数', 400);
      return;
    }

    const reason: string = (req.body as Record<string, string>)?.reason ?? '主播已取消本场竞拍';
    const success = await cancelAuction(auctionId, reason);

    if (!success) {
      fail(res, `竞拍 ${auctionId} 不存在或不在进行中，无法取消`, 400);
      return;
    }

    ok(res, { auctionId, status: 'cancelled', reason }, '竞拍已取消，已广播给所有在场用户');
  } catch (err) {
    next(err);
  }
}

// ============================================================
// 接口 5：POST /api/admin/auctions/:id/end
// 提前结束进行中的竞拍，广播 auction_ended 给所有在场用户
// ============================================================

export async function endAuctionController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auctionId = req.params['id'];
    if (!auctionId) {
      fail(res, '缺少 auction_id 路由参数', 400);
      return;
    }

    const success = await endAuctionEarly(auctionId);

    if (!success) {
      fail(res, `竞拍 ${auctionId} 不存在或不在进行中，无法提前结束`, 400);
      return;
    }

    ok(res, { auctionId, status: 'finished' }, '竞拍已提前结束，已广播给所有在场用户');
  } catch (err) {
    next(err);
  }
}
