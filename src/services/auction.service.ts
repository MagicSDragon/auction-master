// src/services/auction.service.ts
// ============================================================
// 核心业务逻辑层
// 职责：调用 Redis / Prisma，返回原始数据（金额单位保持分 or Decimal）
// 单位转换在 Controller 层完成，此层不做任何 元/分 转换
// ============================================================

import { redis, callPlaceBid, PlaceBidKeys, PlaceBidArgs } from '../db/redis';
import { prisma } from '../db/prisma';
import { auctionConfig } from '../config/env';
import type { AuctionStateHash, BidSuccessResult, RawLuaResult, BidUpdatePayload, LeaderboardItem } from '../types';
import { BidLuaCode, SOCKET_EVENTS } from '../types';
// getIo 延迟导入：避免模块加载时的循环依赖
// auction.service → getIo（来自 socket/index）
// socket/index → registerAuctionHandlers → auction.handler → auction.service
// 采用函数内动态 require 或 import()，此处使用顶层 import + 运行时调用的方式
// socket/index 在 app.ts bootstrap 中初始化，service 在收到请求时才调用，时序安全
import { getIo } from '../socket/index';

// ============================================================
// ✏️  测试竞拍参数配置（开发者可在此处手动调整，无需修改函数逻辑）
//
// 调整指南：
//   - startingPriceYuan / minIncrementYuan 单位为【元】，
//     写入 MySQL 时直接存 DECIMAL，Redis 中会自动转为【分（整数）】
//   - auctionDurationSeconds 改为 30~60 可快速走完「竞拍结束」全流程
//   - extendThresholdSeconds 应 <= auctionDurationSeconds
//   - 修改配置后重新调用 POST /api/auctions/test-init 即可生效
// ============================================================
const TEST_AUCTION_CONFIG = {
  /** 测试商品名称，会显示在前端商品信息头部 */
  productName: '【测试商品】限量版手办 No.1',

  /** 测试商品图片 URL，可替换为任意可访问的图片地址 */
  imageUrl: 'https://placeholder.pics/svg/400x400/DEDEDE/555555/TEST%20ITEM',

  /** 起拍价（元），bidCount === 0 时第一个出价者直接以此价格参与 */
  startingPriceYuan: 120.00,

  /** 最低加价幅度（元），每次出价必须比当前最高价至少高出此值 */
  minIncrementYuan: 10.00,

  /** 竞拍总时长（秒），从 test-init 调用时刻开始计算 */
  auctionDurationSeconds: 300,

  /** 临近结束触发延时的阈值（秒），最后 N 秒内有人出价则自动延长 */
  extendThresholdSeconds: 10,

  /** 触发延时后额外增加的时间（秒） */
  extendSeconds: 60,
} as const;

// ——————————————————————————————————————————
// Redis Key 构造工具函数（集中管理，防止拼写错误）
// 与 redis-data-design.md 中的 Key 规范严格对应
// ——————————————————————————————————————————

/** auction:state:{auction_id} */
export const buildAuctionStateKey = (auctionId: string): string =>
  `auction:state:${auctionId}`;

/** bid:idempotency:{user_id}:{auction_id}:{bid_amount_fen} */
export const buildIdempotencyKey = (
  userId: string,
  auctionId: string,
  bidAmountFen: number,
): string => `bid:idempotency:${userId}:${auctionId}:${bidAmountFen}`;

/** bid:leaderboard:{auction_id} */
export const buildLeaderboardKey = (auctionId: string): string =>
  `bid:leaderboard:${auctionId}`;

/** rate:bid:{user_id}:{auction_id}:{unix_second} — window 由调用方传入 */
export const buildRateKey = (
  userId: string,
  auctionId: string,
  unixSecond: number,
): string => `rate:bid:${userId}:${auctionId}:${unixSecond}`;

// ——————————————————————————————————————————
// 出价结果解析辅助
// ——————————————————————————————————————————

export interface PlaceBidServiceResult {
  code: number;
  errorCode: string;
  /** 仅 code === 1 时有值 */
  data?: BidSuccessResult;
  /** 仅 code === -5 时有值：最低可出价金额（分） */
  minNextPriceFen?: number;
}

/**
 * 解析 Lua 脚本的原始返回数组，转换为结构化结果
 * Lua 返回格式（均为字符串）：
 *   成功:  [1,  "OK",                new_price_fen, winner_id, new_end_time_ms]
 *   失败:  [-N, "ERROR_CODE"]
 *   金额低: [-5, "BID_TOO_LOW",      min_next_price_fen]
 */
function parseLuaResult(raw: RawLuaResult): PlaceBidServiceResult {
  const code = Number(raw[0]);
  const errorCode = raw[1] ?? 'UNKNOWN_ERROR';

  if (code === BidLuaCode.SUCCESS) {
    return {
      code,
      errorCode: 'OK',
      data: {
        newPriceFen: Number(raw[2]),
        winnerId: raw[3] ?? '',
        newEndTimeMs: Number(raw[4]),
      },
    };
  }

  if (code === BidLuaCode.BID_TOO_LOW) {
    return {
      code,
      errorCode,
      minNextPriceFen: Number(raw[2]),
    };
  }

  return { code, errorCode };
}

// ✅ 修复：parseLeaderboard 适配去重后的 ZSet 结构
/**
 * 提取排行榜并解析
 *
 * 修复前：ZSet member = "金额分:userId:时间戳"（三段式），同一用户多次出价各占一条
 * 修复后：ZSet member = userId（place_bid.lua 改为仅用 userId），
 *         ZADD 同 member 自动覆盖旧 score，每个用户只保留最高出价，天然去重。
 *         ZREVRANGE WITHSCORES 返回扁平数组：[userId1, score1, userId2, score2, ...]
 *
 * @param rawResult Redis ZREVRANGE WITHSCORES 返回的扁平数组
 */
export function parseLeaderboard(rawResult: string[]): LeaderboardItem[] {
  const leaderboard: LeaderboardItem[] = [];
  let rank = 1;
  for (let i = 0; i < rawResult.length; i += 2) {
    const userId = rawResult[i];                       // 修复前：member 需 split(':')，修复后：直接就是 userId
    const scoreStr = rawResult[i + 1];                 // score 即 bid_amount_fen（分）
    if (typeof userId !== 'string' || typeof scoreStr !== 'string') continue;
    const scoreFen = parseInt(scoreStr, 10);
    if (isNaN(scoreFen)) continue;
    leaderboard.push({
      userId,
      price: (scoreFen / 100).toFixed(2),             // 分 → 元
      rank: rank++,
    });
  }
  return leaderboard;
}

// ============================================================
// Service 方法
// ============================================================

/**
 * 提交出价（核心高频路径）
 *
 * @param auctionId    竞拍场次 ID（字符串）
 * @param userId       出价用户 ID（字符串）
 * @param bidAmountFen 出价金额（单位：分，整数）
 * @param serverTsMs   服务端毫秒时间戳（由 Controller 传入，绝对权威）
 */
export async function placeBid(
  auctionId: string,
  userId: string,
  bidAmountFen: number,
  serverTsMs: number,
): Promise<PlaceBidServiceResult> {
  // 提取纯数字作为 ID，兼容前端可能传来的 "user_123" 或 "NaN"
  let numericStr = String(userId).replace(/\D/g, '');
  if (!numericStr) numericStr = String(Math.floor(Math.random() * 100000000));
  
  // 后续所有涉及 userId 的地方都用 finalUserIdStr，确保 MySQL 和 Lua 保持一致
  const finalUserIdStr = numericStr;
  const userIdBigInt = BigInt(numericStr);

  // 计算当前秒（用于限流 Key 的时间窗口）
  const unixSecond = Math.floor(serverTsMs / 1000);

  // 确保存入 MySQL 避免外键约束失败（使用 BigInt 强转）
  await prisma.user.upsert({
    where: { id: userIdBigInt },
    update: {},
    create: {
      id: userIdBigInt,
      nickname: `用户_${finalUserIdStr.slice(-6)}`,
      phone: `u_${finalUserIdStr}`.slice(0, 20),
    },
  });

  // 在 Lua 执行前，先读取当前结束时间用于判断是否触发了延时机制
  // 此值在 Lua 原子脚本执行前获取，与 Lua 返回的 new_end_time_ms 比较
  const stateBeforeKey = buildAuctionStateKey(auctionId);
  const originalEndTimeMsStr = await redis.hget(stateBeforeKey, 'end_time_ms');
  const originalEndTimeMs = Number(originalEndTimeMsStr ?? '0');

  // 构造 KEYS 数组（与 place_bid.lua 传参契约严格对应）
  const keys: PlaceBidKeys = {
    auctionStateKey: buildAuctionStateKey(auctionId),
    idempotencyKey: buildIdempotencyKey(finalUserIdStr, auctionId, bidAmountFen),
    leaderboardKey: buildLeaderboardKey(auctionId),
    rateKey: buildRateKey(finalUserIdStr, auctionId, unixSecond),
  };

  // 构造 ARGV 数组（所有值均为字符串，Lua 内用 tonumber 转换）
  const args: PlaceBidArgs = {
    bidAmountFen: String(bidAmountFen),
    userId: finalUserIdStr,
    serverTimestampMs: String(serverTsMs),
    rateLimit: String(auctionConfig.bidRateLimitPerSecond),
    idempotencyTtlMs: String(auctionConfig.bidIdempotencyTtlMs),
  };

  // 调用预加载的 Lua 脚本（EVALSHA，原子执行）
  const rawResult = await callPlaceBid(keys, args);
  const result = parseLuaResult(rawResult as RawLuaResult);

  // ——————————————————————————————————————
  // 出价成功后：广播最新状态给竞拍房间内所有人
  // 广播为「尽力而为」：失败只记录日志，绝不影响 HTTP 出价响应的返回
  // ——————————————————————————————————————
  if (result.code === BidLuaCode.SUCCESS && result.data) {
    // 在独立 try-catch 中执行广播，隔离广播失败对业务的影响
    try {
      const { newPriceFen, winnerId, newEndTimeMs } = result.data;

      // 判断本次出价是否触发了延时机制（Lua 更新了 end_time_ms）
      const isExtended = newEndTimeMs !== originalEndTimeMs;

      // 获取本场竞拍累计出价次数（ZCARD，O(1) 复杂度）
      const leaderboardKey = buildLeaderboardKey(auctionId);
      const bidCount = await redis.zcard(leaderboardKey);

      // ✅ 新增：获取 TOP 5 排行榜数据并解析
      const rawLeaderboard = await redis.zrevrange(leaderboardKey, 0, 4, 'WITHSCORES');
      const leaderboard = parseLeaderboard(rawLeaderboard);

      // 构造广播 Payload（金额单位：元，保留两位小数）
      const broadcastPayload: BidUpdatePayload = {
        auctionId,
        currentPrice: (newPriceFen / 100).toFixed(2),
        winnerId,
        endTimeMs: newEndTimeMs,
        bidCount,
        isExtended,
        leaderboard, // ✅ 新增
      };

      // 广播给竞拍房间内所有连接（房间名 = auctionId）
      // 包括出价者自己——前端通过 winnerId 判断是否是自己，决定特效类型
      getIo().to(auctionId).emit(SOCKET_EVENTS.BID_UPDATE, broadcastPayload);

      console.log(
        `[AuctionService] bid_update 广播 → auction:${auctionId}` +
        ` | price:${broadcastPayload.currentPrice}` +
        ` | winner:${winnerId}` +
        ` | extended:${isExtended}`,
      );
    } catch (broadcastErr: unknown) {
      // 广播失败（如 Socket.io 未初始化、网络异常）只记录日志
      // HTTP 出价结果已经计算完毕，不受广播失败影响
      const msg = broadcastErr instanceof Error ? broadcastErr.message : String(broadcastErr);
      console.error('[AuctionService] bid_update 广播失败（不影响出价结果）:', msg);
    }
  }

  return result;
}

/**
 * 获取竞拍实时状态（从 Redis auction:state:{id} Hash 读取）
 *
 * @returns 完整的 Hash 字段 table，若 Key 不存在则返回 null
 */
export async function getAuctionState(
  auctionId: string,
): Promise<AuctionStateHash | null> {
  const key = buildAuctionStateKey(auctionId);

  // 一次 HGETALL 拿全部状态，避免多次 HGET 的网络往返
  const raw = await redis.hgetall(key);

  // Redis: HGETALL 对不存在的 Key 返回空对象 {}，而不是 null
  if (!raw || Object.keys(raw).length === 0) {
    return null;
  }

  // 强制转型：raw 已确认包含全部字段
  return raw as unknown as AuctionStateHash;
}

/**
 * 测试初始化：向 MySQL 写入测试商品 + 竞拍场次，并同步初始化 Redis 状态
 * 仅用于开发/测试阶段，生产环境应通过正式的管理后台接口创建竞拍
 *
 * 💡 所有商品参数统一由文件顶部的 TEST_AUCTION_CONFIG 控制，无需修改本函数。
 */
export async function initTestAuction(): Promise<{
  auctionId: string;
  productId: string;
  endTimeMs: number;
}> {
  // ——————————————————————————————————————
  // Step 1：向 products 表插入测试商品
  // 所有参数均来自 TEST_AUCTION_CONFIG，修改配置对象即可调整，无需改动本函数
  // ——————————————————————————————————————
  const product = await prisma.product.create({
    data: {
      name: TEST_AUCTION_CONFIG.productName,
      description: '这是一个用于开发测试的商品，请勿在生产环境使用。',
      imageUrls: [TEST_AUCTION_CONFIG.imageUrl],
      startingPrice: TEST_AUCTION_CONFIG.startingPriceYuan,
      minIncrement: TEST_AUCTION_CONFIG.minIncrementYuan,
      auctionDurationSeconds: TEST_AUCTION_CONFIG.auctionDurationSeconds,
      extendSeconds: TEST_AUCTION_CONFIG.extendSeconds,
      extendThresholdSeconds: TEST_AUCTION_CONFIG.extendThresholdSeconds,
    },
  });

  // ——————————————————————————————————————
  // Step 2：确保测试主播用户存在（upsert 避免重复创建）
  // 生产环境中 streamer_id 应来自认证 token，此处硬编码仅为测试便利
  // ——————————————————————————————————————
  const testStreamer = await prisma.user.upsert({
    where: { phone: '138****0001' },
    update: {},
    create: {
      nickname: '测试主播',
      phone: '138****0001',
      avatarUrl: null,
    },
  });

  // ——————————————————————————————————————
  // Step 3：向 auctions 表插入竞拍场次
  // ——————————————————————————————————————
  const now = Date.now();
  const durationMs = TEST_AUCTION_CONFIG.auctionDurationSeconds * 1000;
  const endTimeMs = now + durationMs;

  const auction = await prisma.auction.create({
    data: {
      productId: product.id,
      streamerId: testStreamer.id,       // 使用 upsert 创建的测试主播 ID
      status: 'active',
      currentPrice: product.startingPrice, // 初始价 = 起拍价
      startedAt: new Date(now),
    },
  });

  const auctionId = String(auction.id);
  const productId = String(product.id);

  // 金额单位转换：元 → 分（MySQL 存元，Redis 存分，运算层统一用分）
  const startingPriceFen = Math.round(TEST_AUCTION_CONFIG.startingPriceYuan * 100);
  const minIncrementFen = Math.round(TEST_AUCTION_CONFIG.minIncrementYuan * 100);

  // ——————————————————————————————————————
  // Step 4：将竞拍全部 10 个字段写入 Redis auction:state:{auction_id}
  // 字段定义与 redis-data-design.md 场景 1 严格对应
  // 注意：所有金额字段在 Redis 中存分（整数字符串）
  // 新增字段：product_name / product_image（前端断线重连时通过 HGETALL 获取，无需单独商品 API）
  // ——————————————————————————————————————
  const stateKey = buildAuctionStateKey(auctionId);

  await redis.hset(stateKey, {
    current_price: String(startingPriceFen),                                // 分：如 10000
    winner_id: '',                                                        // 无人出价
    end_time_ms: String(endTimeMs),                                         // Unix ms
    status: 'active',
    product_id: productId,
    min_increment: String(minIncrementFen),                                   // 分：如 1000
    extend_seconds: String(TEST_AUCTION_CONFIG.extendSeconds),                 // 如 "60"
    extend_threshold_ms: String(TEST_AUCTION_CONFIG.extendThresholdSeconds * 1000), // 如 "10000"
    product_name: TEST_AUCTION_CONFIG.productName,                           // 商品名称
    product_image: TEST_AUCTION_CONFIG.imageUrl,                              // 商品图片 URL
  });

  console.log(
    `[AuctionService] 测试竞拍初始化完成` +
    ` | auctionId=${auctionId}` +
    ` | 起拍价=${TEST_AUCTION_CONFIG.startingPriceYuan}元` +
    ` | 加价幅度=${TEST_AUCTION_CONFIG.minIncrementYuan}元` +
    ` | 时长=${TEST_AUCTION_CONFIG.auctionDurationSeconds}s` +
    ` | endTimeMs=${endTimeMs}`,
  );

  return { auctionId, productId, endTimeMs };
}
