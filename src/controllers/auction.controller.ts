// src/controllers/auction.controller.ts
// ============================================================
// 请求处理层
// 职责：参数校验（zod）、元/分 单位转换、调用 Service、映射 HTTP 响应
// ============================================================

import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import {
  placeBid as placeBidService,
  getAuctionState as getAuctionStateService,
  initTestAuction,
  buildAuctionStateKey,
  buildLeaderboardKey,
} from '../services/auction.service';
import { resolveAuctionStatus } from '../services/admin.service';
import { redis } from '../db/redis';
import { prisma } from '../db/prisma';
import { BidLuaCode } from '../types';
import type {
  ApiSuccess,
  ApiError,
  BidResponseData,
  AuctionStateResponse,
  TestInitResponseData,
} from '../types';

// ——————————————————————————————————————————
// 统一响应辅助函数
// ——————————————————————————————————————————

function sendSuccess<T>(
  res: Response,
  data: T,
  message = 'success',
  httpStatus = 200,
): void {
  const body: ApiSuccess<T> = { code: 0, message, data };
  res.status(httpStatus).json(body);
}

function sendError(
  res: Response,
  message: string,
  httpStatus = 400,
  code = httpStatus,
  details?: any,
): void {
  const body: ApiError = { code, message, ...(details ? { details } : {}) };
  res.status(httpStatus).json(body);
}

// ——————————————————————————————————————————
// 单位转换工具（仅在 Controller 层使用）
// ——————————————————————————————————————————

/**
 * 将元字符串（如 "110.00"）转换为分整数（11000）
 * 使用 Math.round 防止浮点误差（如 110.005 * 100 = 11000.499...）
 */
function yuanStringToFen(yuan: string): number {
  return Math.round(parseFloat(yuan) * 100);
}

/**
 * 将分整数（11000）转换为元字符串（"110.00"），保留两位小数
 */
function fenToYuanString(fen: number): string {
  return (fen / 100).toFixed(2);
}

// ——————————————————————————————————————————
// zod 校验 Schema
// ——————————————————————————————————————————

/** POST /api/auctions/:id/bid 请求体校验 */
const PlaceBidSchema = z.object({
  user_id: z.coerce.string({ required_error: 'user_id 为必填项' }).min(1, 'user_id 不能为空'),
  bid_amount: z.coerce.string({ required_error: 'bid_amount 为必填项' })
    .regex(
      /^\d+(\.\d{1,2})?$/,
      'bid_amount 格式错误，应为正数字符串（如 "110.00" 或 "110"）',
    )
    .refine(
      (v) => parseFloat(v) > 0,
      { message: 'bid_amount 必须大于 0' },
    ),
});

// ============================================================
// 接口 1：POST /api/auctions/:id/bid — 提交出价
// ============================================================

export async function placeBidController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    // ① 路由参数校验
    const auctionId = req.params['id'];
    if (!auctionId) {
      sendError(res, '缺少 auction_id 路由参数', 400);
      return;
    }

    // ② 请求体 zod 校验
    const parseResult = PlaceBidSchema.safeParse(req.body);
    if (!parseResult.success) {
      const firstError = parseResult.error.errors[0];
      sendError(
        res,
        firstError?.message ?? '请求参数格式错误',
        400,
        400,
        parseResult.error.errors,
      );
      return;
    }

    const { user_id, bid_amount } = parseResult.data;

    // ③ 单位转换：元 → 分（在 Controller 层完成，进 Service/Lua 前）
    const bidAmountFen = yuanStringToFen(bid_amount);

    // ④ 获取服务端时间戳（绝对权威，不信任客户端任何时间字段）
    const serverTsMs = Date.now();

    // ⑤ 调用 Service（Lua 原子脚本执行）
    const result = await placeBidService(auctionId, String(user_id), bidAmountFen, serverTsMs);

    // ⑥ 根据 Lua 返回码映射 HTTP 响应
    switch (result.code) {
      case BidLuaCode.SUCCESS: {
        // 出价成功：分 → 元，返回最新竞拍状态供前端更新 UI
        const data: BidResponseData = {
          current_price: fenToYuanString(result.data!.newPriceFen),
          winner_id:     result.data!.winnerId,
          end_time_ms:   result.data!.newEndTimeMs,
        };
        sendSuccess(res, data, '出价成功');
        break;
      }

      case BidLuaCode.DUPLICATE_BID:
        // 幂等拦截：200 而非 4xx，因为这是正常的防重复逻辑，前端展示"处理中"即可
        sendSuccess(res, null, '出价处理中，请勿重复提交');
        break;

      case BidLuaCode.RATE_LIMIT_EXCEEDED:
        sendError(res, '出价太频繁，请稍后再试', 429, 429);
        break;

      case BidLuaCode.AUCTION_NOT_ACTIVE:
        sendError(res, '竞拍未在进行中', 400, BidLuaCode.AUCTION_NOT_ACTIVE);
        break;

      case BidLuaCode.AUCTION_ENDED:
        sendError(res, '竞拍已结束', 400, BidLuaCode.AUCTION_ENDED);
        break;

      case BidLuaCode.BID_TOO_LOW: {
        // 金额不足：将最低可出价从分转回元，拼入错误提示
        const minYuan = fenToYuanString(result.minNextPriceFen ?? 0);
        sendError(
          res,
          `出价金额不足，最低出价为 ¥${minYuan}`,
          400,
          BidLuaCode.BID_TOO_LOW,
        );
        break;
      }

      default:
        // 未知错误码，记录后返回 500
        console.error('[placeBidController] 未知 Lua 返回码:', result.code, result.errorCode);
        sendError(res, '出价处理失败，请稍后重试', 500, 500, result.errorCode);
    }
  } catch (err: unknown) {
    // 所有未预期的异常向上传递给 Express 全局错误处理中间件
    next(err);
  }
}

// ============================================================
// 接口 2：GET /api/auctions/:id/state — 获取竞拍实时状态
// ============================================================

export async function getAuctionStateController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auctionId = req.params['id'];
    if (!auctionId) {
      sendError(res, '缺少 auction_id 路由参数', 400);
      return;
    }

    // 从 Redis 读取竞拍状态（HGETALL，单次网络往返）
    const state = await getAuctionStateService(auctionId);

    if (!state) {
      sendError(res, `竞拍 ${auctionId} 不存在或尚未初始化`, 404, 404);
      return;
    }

    // 单位转换：分 → 元（current_price 和 min_increment）
    // ── 动态修正状态：避免 Redis status 因无定时任务而停留在 'active' ──
    const endTimeMs = Number(state.end_time_ms ?? 0);
    const resolvedStatus = resolveAuctionStatus(state.status, endTimeMs);

    const data: AuctionStateResponse = {
      auction_id:    auctionId,
      current_price: fenToYuanString(Number(state.current_price)),
      winner_id:     state.winner_id,
      end_time_ms:   endTimeMs,
      status:        resolvedStatus,
      product_id:    state.product_id,
      min_increment: fenToYuanString(Number(state.min_increment)),
    };

    sendSuccess(res, data, '获取成功');
  } catch (err: unknown) {
    next(err);
  }
}

// ============================================================
// 接口 3：POST /api/auctions/test-init — 测试初始化（仅开发环境）
// ============================================================

export async function testInitController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { auctionId, productId, endTimeMs } = await initTestAuction();

    const data: TestInitResponseData = {
      auction_id:    auctionId,
      product_id:    productId,
      current_price: '100.00',    // 测试商品固定起拍价
      end_time_ms:   endTimeMs,
      message: `竞拍初始化成功！复制 auction_id=${auctionId} 用于出价测试接口`,
    };

    sendSuccess(res, data, '测试竞拍初始化成功', 201);
  } catch (err: unknown) {
    next(err);
  }
}

// ============================================================
// 接口 4：GET /api/auctions — 大厅竞拍列表
// 数据来源：MySQL（静态信息）+ Redis（实时价格/倒计时）并行合并
// ============================================================

/** 大厅列表单条记录 */
interface AuctionListItem {
  auctionId:    string;
  productName:  string;
  productImage: string;       // 空字符串表示无图
  startingPrice: string;      // 起拍价（元）
  currentPrice: string;       // 元，如 "100.00"（优先从 Redis 读）
  status:       'active' | 'pending';
  endTimeMs:    number | null; // pending 时为 null
  bidCount:     number;        // 从 Redis ZCARD 获取，Redis 无数据时为 0
}

export async function getAuctionListController(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    // ① MySQL：查询 active/pending 竞拍，JOIN products（最多 20 条，按 id 降序）
    const auctions = await prisma.auction.findMany({
      where: {
        status: { in: ['active', 'pending'] },
      },
      orderBy: { id: 'desc' },
      take: 20,
      include: {
        product: {
          select: {
            name:          true,
            imageUrls:     true,
            startingPrice: true,
          },
        },
      },
    });

    // ② 并行读 Redis（Promise.all 批量，不串行）
    const redisResults = await Promise.allSettled(
      auctions.map(async (a) => {
        const auctionId = String(a.id);
        const stateKey       = buildAuctionStateKey(auctionId);
        const leaderboardKey = buildLeaderboardKey(auctionId);

        const [rawState, bidCount] = await Promise.all([
          redis.hgetall(stateKey),
          redis.zcard(leaderboardKey),
        ]);

        return { auctionId, rawState, bidCount };
      }),
    );

    // ③ 合并数据（返回值可为 null，后续 filter 去掉已结束的场次）
    const items: (AuctionListItem | null)[] = auctions.map((a, idx) => {
      const auctionId    = String(a.id);
      const redisResult  = redisResults[idx];
      const imageUrls    = Array.isArray(a.product.imageUrls) ? a.product.imageUrls : [];
      const productImage = (imageUrls[0] as string | undefined) ?? '';

      // Redis 降级：如果 Redis 无数据，用 MySQL starting_price 兜底
      if (redisResult?.status === 'fulfilled' && redisResult.value.rawState && Object.keys(redisResult.value.rawState).length > 0) {
        const { rawState, bidCount } = redisResult.value;
        const priceYuan = fenToYuanString(Number(rawState['current_price'] ?? 0));
        const endTimeMsVal = rawState['end_time_ms'] ? Number(rawState['end_time_ms']) : null;
        // ── 动态修正状态 ──
        const resolvedSt = resolveAuctionStatus(rawState['status'] ?? '', endTimeMsVal);
        // 如果状态已结束，过滤掉不展示（大厅只展示 active/pending）
        if (resolvedSt === 'finished' || resolvedSt === 'cancelled' || resolvedSt === 'unknown') {
          return null; // 过滤掉，后续用 filter 去掉
        }

        return {
          auctionId,
          productName:  a.product.name,
          productImage,
          startingPrice: Number(a.product.startingPrice).toFixed(2),
          currentPrice: priceYuan,
          status:       resolvedSt as 'active' | 'pending',
          endTimeMs:    endTimeMsVal,
          bidCount,
        };
      }

      // 降级路径：Redis 不存在，使用 MySQL 数据
      return {
        auctionId,
        productName:  a.product.name,
        productImage,
        startingPrice: Number(a.product.startingPrice).toFixed(2),
        currentPrice: Number(a.product.startingPrice).toFixed(2),
        status:       a.status as 'active' | 'pending',
        endTimeMs:    null,
        bidCount:     0,
      };
    });

    // 过滤掉已结束的场次（resolveAuctionStatus 检测到超时）
    const filtered = items.filter((item): item is AuctionListItem => item !== null);

    sendSuccess(res, filtered, '获取成功');
  } catch (err: unknown) {
    next(err);
  }
}

// ============================================================
// 接口 5：GET /api/auctions/:id/info — 竞拍静态信息
// 用于 AuctionRoom.tsx 在 Socket 连接前预拉取商品信息（减少白屏）
// ============================================================

interface AuctionInfo {
  auctionId:     string;
  productName:   string;
  productImage:  string;
  startingPrice: string;    // 元，两位小数
  minIncrement:  string;    // 元，两位小数
  status:        string;
}

export async function getAuctionInfoController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auctionId = req.params['id'];
    if (!auctionId) {
      sendError(res, '缺少 auction_id 路由参数', 400);
      return;
    }

    // 从 MySQL 读取（静态信息无需走 Redis，JOIN product 一次查齐）
    const auction = await prisma.auction.findUnique({
      where: { id: BigInt(auctionId) },
      include: {
        product: {
          select: {
            name:          true,
            imageUrls:     true,
            startingPrice: true,
            minIncrement:  true,
          },
        },
      },
    });

    if (!auction) {
      sendError(res, `竞拍 ${auctionId} 不存在`, 404, 404);
      return;
    }

    const imageUrls    = Array.isArray(auction.product.imageUrls) ? auction.product.imageUrls : [];
    const productImage = (imageUrls[0] as string | undefined) ?? '';

    // 🔧 修复：优先从 Redis 获取 minIncrement，确保和核心状态强一致
    const stateKey = buildAuctionStateKey(auctionId);
    const redisState = await redis.hgetall(stateKey);
    let minIncrementYuan = Number(auction.product.minIncrement).toFixed(2);
    if (redisState && redisState['min_increment']) {
      minIncrementYuan = (parseInt(redisState['min_increment'], 10) / 100).toFixed(2);
    }

    const data: AuctionInfo = {
      auctionId,
      productName:   auction.product.name,
      productImage,
      startingPrice: Number(auction.product.startingPrice).toFixed(2),
      minIncrement:  minIncrementYuan, // 🔧 修复：从 Redis 读取
      status:        auction.status,
    };

    sendSuccess(res, data, '获取成功');
  } catch (err: unknown) {
    // BigInt 转换失败（auctionId 非法）
    if (err instanceof Error && err.message.includes('Cannot convert')) {
      sendError(res, 'auction_id 格式无效', 400);
      return;
    }
    next(err);
  }
}
