// src/services/admin.service.ts
// ============================================================
// 管理后台业务逻辑层
// 职责：
//   1. 查询当前最新/最近竞拍信息（用于管理后台首页快速定位）
//   2. 封装竞拍初始化逻辑（复用 auction.service.initTestAuction）
//   3. 主动取消竞拍（将 Redis status 改为 cancelled + 广播）
//   4. 提前结束竞拍（将 end_time_ms 设为当前时间戳 + 广播）
//
// 注意：金额统一在 Controller 层做 元/分 转换，此层不做单位转换
// ============================================================

import { prisma } from '../db/prisma';
import { redis } from '../db/redis';
import { buildAuctionStateKey, buildLeaderboardKey, initTestAuction } from './auction.service';
import { getIo } from '../socket/index';
import { SOCKET_EVENTS } from '../types';
import type { AuctionStateHash } from '../types';

// ——————————————————————————————————————————
// 类型定义（管理层专用）
// ——————————————————————————————————————————

/** 管理后台竞拍概览 */
export interface AdminAuctionOverview {
  auctionId: string;
  productId: string;
  productName: string;
  productImage: string;
  status: string;
  currentPrice: string;    // 元，两位小数
  winnerId: string;
  endTimeMs: number;
  bidCount: number;
  minIncrement: string;    // 元，两位小数
}

/** 初始化竞拍的返回结果 */
export interface InitAuctionResult {
  auctionId: string;
  productId: string;
  productName: string;
  startingPriceYuan: string;   // 元
  endTimeMs: number;
}

/** 发布真实竞拍的入参（来自管理后台表单） */
export interface CreateAuctionParams {
  name: string;             // 商品名称
  imageUrl: string | null;  // 商品图片 URL（null 表示无图）
  startingPrice: number;    // 起拍价（元）
  minIncrement: number;     // 加价幅度（元）
  durationSeconds: number;  // 竞拍时长（秒）
}

// ——————————————————————————————————————————
// 辅助函数
// ——————————————————————————————————————————

/** 分 → 元字符串（两位小数） */
function fenToYuan(fen: string | number): string {
  return (Number(fen) / 100).toFixed(2);
}

// ——————————————————————————————————————————
// 公共函数：状态动态修正
// ——————————————————————————————————————————

/**
 * 从 Redis Hash 数据动态计算真实竞拍状态（读取层修正，不回写 Redis）
 *
 * 规则：
 *   - Redis status 为 'finished' 或 'cancelled' → 原样返回（终态不覆盖）
 *   - Redis status 为 'active'，但 end_time_ms < 服务端当前时间 → 强制修正为 'finished'
 *   - Redis status 为 'pending' → 原样返回
 *   - redisStatus 为空 / Redis key 不存在 → 返回 'unknown'
 *
 * ⚠️ 不写回 Redis 的原因：写入是 Lua 脚本的职责，读取层修正不引入并发问题。
 *    真正的持久化应通过竞拍结束后的「落盘流程」完成（阶段 2 异步落盘范畴）。
 */
export function resolveAuctionStatus(
  redisStatus: string | undefined | null,
  endTimeMs: number | null,
): 'active' | 'finished' | 'cancelled' | 'pending' | 'unknown' {
  if (!redisStatus) return 'unknown';
  if (redisStatus === 'finished' || redisStatus === 'cancelled') return redisStatus;
  if (redisStatus === 'pending') return 'pending';
  // redisStatus === 'active'：检查是否已超时
  if (endTimeMs !== null && endTimeMs > 0 && Date.now() > endTimeMs) {
    return 'finished'; // 超时强制修正
  }
  return 'active';
}

/**
 * 从 Redis HGETALL + ZSet ZCARD 组合出完整的管理概览对象
 * 若 Redis Key 不存在，返回 null
 */
async function buildOverview(auctionId: string): Promise<AdminAuctionOverview | null> {
  const stateKey = buildAuctionStateKey(auctionId);
  const raw = await redis.hgetall(stateKey);

  if (!raw || Object.keys(raw).length === 0) return null;

  const state = raw as unknown as AuctionStateHash;
  const leaderboardKey = buildLeaderboardKey(auctionId);
  const bidCount = await redis.zcard(leaderboardKey);

  // ── 动态修正状态：避免 Redis status 因无定时任务而停留在 'active' ──
  const endTimeMs = Number(state.end_time_ms ?? 0);
  const resolvedStatus = resolveAuctionStatus(state.status, endTimeMs);

  return {
    auctionId,
    productId:    state.product_id,
    productName:  state.product_name  ?? '',
    productImage: state.product_image ?? '',
    status:       resolvedStatus,
    currentPrice: fenToYuan(state.current_price),
    winnerId:     state.winner_id,
    endTimeMs,
    bidCount,
    minIncrement: fenToYuan(state.min_increment),
  };
}

// ——————————————————————————————————————————
// 对外接口
// ——————————————————————————————————————————

/**
 * 查询最新竞拍的实时概览（MySQL 中 id 最大的 auction）
 * 用于管理后台打开时快速定位当前活跃场次
 *
 * @returns 概览对象，若 Redis 数据已过期则 redisState 为 null
 */
export async function getLatestAuctionOverview(): Promise<AdminAuctionOverview | null> {
  // 从 MySQL 找最近创建的竞拍 ID（按主键降序，取第一条）
  const latest = await prisma.auction.findFirst({
    orderBy: { id: 'desc' },
    select:  { id: true },
  });

  if (!latest) return null;

  return buildOverview(String(latest.id));
}

/**
 * 按 auctionId 查询任意竞拍概览（用于刷新当前状态）
 */
export async function getAuctionOverviewById(auctionId: string): Promise<AdminAuctionOverview | null> {
  return buildOverview(auctionId);
}

/**
 * 从管理后台表单发布新竞拍
 * 支持自定义商品名称、图片、起拍价、加价幅度、竞拍时长
 * （替换旧版 adminInitAuction 的硬编码 TEST_AUCTION_CONFIG 逻辑）
 */
export async function createAuction(params: CreateAuctionParams): Promise<InitAuctionResult> {
  const {
    name,
    imageUrl,
    startingPrice,
    minIncrement,
    durationSeconds,
  } = params;

  // ① 确保管理后台主播账户存在（防并发版 upsert）
  const adminUser = await prisma.user.upsert({
    where: { phone: 'admin_system' },
    update: {},
    create: {
      phone: 'admin_system',
      nickname: '系统管理员',
      avatarUrl: '',
    },
  });

  let product, auction;

  try {
    // ② 在 MySQL 创建商品记录
    product = await prisma.product.create({
      data: {
        name,
        imageUrls:             imageUrl ? [imageUrl] : [],
        startingPrice:         startingPrice, // Prisma 的 Decimal 字段接受 number
        minIncrement:          minIncrement,
        buyoutPrice:           null,
        auctionDurationSeconds: durationSeconds,
        extendSeconds:          30,   // 默认延时 30s
        extendThresholdSeconds: 30,   // 最后 30s 内出价触发延时
      },
    });

    // ③ 在 MySQL 创建拍卖场次记录
    const startedAt = new Date();
    const endTimeMs = startedAt.getTime() + durationSeconds * 1000;

    auction = await prisma.auction.create({
      data: {
        productId:    product.id,
        streamerId:   adminUser.id,
        status:       'active',
        currentPrice: startingPrice,
        startedAt,
      },
    });

    const auctionId = String(auction.id);
    const productId = String(product.id);

    // ④ 写入 Redis auction:state:{id}
    const startingPriceFen = Math.round(startingPrice * 100);
    const minIncrementFen  = Math.round(minIncrement  * 100);

    const stateKey = buildAuctionStateKey(auctionId);
    await redis.hset(stateKey, {
      auction_id:          auctionId,
      product_id:          productId,
      product_name:        name,
      product_image:       imageUrl ?? '',
      status:              'active',
      current_price:       String(startingPriceFen),
      winner_id:           '',
      end_time_ms:         String(endTimeMs),
      min_increment:       String(minIncrementFen),
      extend_seconds:      String(product.extendSeconds),
      extend_threshold_ms: String(product.extendThresholdSeconds * 1000),
      bid_count:           '0',
    });

    console.log(
      `[AdminService] 竞拍发布成功 | auctionId=${auctionId} | 商品=${name}` +
      ` | 起拍价=${startingPrice}元 | 时长=${durationSeconds}s`,
    );

    return {
      auctionId,
      productId,
      productName: name,
      startingPriceYuan: startingPrice.toFixed(2),
      endTimeMs,
    };
  } catch (error) {
    // Redis 操作失败时，主动回滚已写入的 MySQL 记录，避免幽灵竞拍
    console.error('[AdminService] 发布竞拍失败，执行回滚...', error);
    if (auction) {
      await prisma.auction.delete({ where: { id: auction.id } }).catch(e => console.error('回滚 auction 失败', e));
    }
    if (product) {
      await prisma.product.delete({ where: { id: product.id } }).catch(e => console.error('回滚 product 失败', e));
    }
    throw new Error(`竞拍发布失败：${(error as Error).message}`);
  }
}

/**
 * 兼容旧接口：初始化测试竞拍（复用 auction.service.initTestAuction）
 * @deprecated 新版 Admin 前端已改用 createAuction，此函数保留供历史接口兼容
 */
export async function adminInitAuction(): Promise<InitAuctionResult> {
  const { auctionId, productId, endTimeMs } = await initTestAuction();

  // 从 Redis 读回商品信息（initTestAuction 已写入）
  const stateKey = buildAuctionStateKey(auctionId);
  const productName  = await redis.hget(stateKey, 'product_name')  ?? '';
  const currentPrice = await redis.hget(stateKey, 'current_price') ?? '0';

  return {
    auctionId,
    productId,
    productName,
    startingPriceYuan: fenToYuan(currentPrice),
    endTimeMs,
  };
}

/**
 * 主动取消竞拍
 * - 将 Redis status 改为 'cancelled'
 * - 向 Socket 房间广播 auction_cancelled 事件
 * - 不删除 Redis Key（保留历史数据供查询）
 *
 * @param auctionId 要取消的竞拍 ID
 * @param reason    取消原因（广播给客户端）
 * @returns 是否取消成功（false 表示竞拍不存在或已结束）
 */
export async function cancelAuction(auctionId: string, reason: string): Promise<boolean> {
  const stateKey = buildAuctionStateKey(auctionId);
  const status = await redis.hget(stateKey, 'status');

  // 仅允许取消进行中的竞拍
  if (status !== 'active') {
    return false;
  }

  // 原子写入：更新 status
  await redis.hset(stateKey, { status: 'cancelled' });

  // 广播取消事件给所有在场观众
  try {
    getIo().to(auctionId).emit(SOCKET_EVENTS.AUCTION_CANCELLED, {
      auctionId,
      reason: reason || '主播已取消本场竞拍',
    });
  } catch {
    // Socket.io 未初始化时（测试环境）静默忽略
    console.warn('[AdminService] getIo() 未就绪，跳过 Socket 广播');
  }

  console.log(`[AdminService] 竞拍 ${auctionId} 已取消 | 原因: ${reason}`);
  return true;
}

/**
 * 提前结束竞拍
 * - 将 Redis end_time_ms 设为当前时间戳（让所有出价立即失败）
 * - 将 Redis status 改为 'finished'
 * - 广播 auction_ended 事件
 *
 * @param auctionId 要结束的竞拍 ID
 * @returns 是否操作成功
 */
export async function endAuctionEarly(auctionId: string): Promise<boolean> {
  const stateKey = buildAuctionStateKey(auctionId);
  const [status, winnerId, currentPrice] = await Promise.all([
    redis.hget(stateKey, 'status'),
    redis.hget(stateKey, 'winner_id'),
    redis.hget(stateKey, 'current_price'),
  ]);

  if (status !== 'active') {
    return false;
  }

  const now = Date.now();
  // 写入：将结束时间设为过去（立即过期），同时标记 finished
  await redis.hset(stateKey, {
    end_time_ms: String(now),
    status:      'finished',
  });

  // 广播结束事件
  try {
    getIo().to(auctionId).emit(SOCKET_EVENTS.AUCTION_ENDED, {
      auctionId,
      winnerId:   winnerId   ?? '',
      finalPrice: fenToYuan(currentPrice ?? '0'),
    });
  } catch {
    console.warn('[AdminService] getIo() 未就绪，跳过 Socket 广播');
  }

  console.log(`[AdminService] 竞拍 ${auctionId} 提前结束 | 最终价: ${fenToYuan(currentPrice ?? '0')}元`);
  return true;
}
