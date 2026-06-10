// src/db/redis.ts
// ============================================================
// ioredis 单例 + place_bid.lua 脚本预加载
// ============================================================
// 设计说明：
//   1. 单例模式：全局唯一 Redis 连接，避免连接数膨胀
//   2. Lua 脚本预加载：使用 SCRIPT LOAD 将脚本缓存到 Redis Server 端，
//      后续通过 EVALSHA 调用，减少网络传输（只传 SHA1 摘要而非全脚本）
//   3. 类型安全：为 placeBid 命令定义明确的 TypeScript 重载签名
// ============================================================

import IORedis from 'ioredis';
import fs from 'fs';
import path from 'path';
import { redisConfig } from '../config/env';

// ——————————————————————————————————————————
// 1. 创建 ioredis 单例连接
// ——————————————————————————————————————————
const redis = new IORedis({
  host: redisConfig.host,
  port: redisConfig.port,
  password: redisConfig.password,
  // 命令超时：3 秒（避免 Lua 死循环卡住整个服务）
  commandTimeout: redisConfig.commandTimeout,
  // 连接超时：5 秒
  connectTimeout: redisConfig.connectTimeout,
  // 重试策略：最多 3 次，指数退避（100ms, 200ms, 400ms）
  maxRetriesPerRequest: redisConfig.maxRetriesPerRequest,
  // 连接失败时不要抛出异常，而是通过 error 事件通知
  lazyConnect: false,
  // 为所有命令添加错误监听，防止未捕获的 rejection
  enableReadyCheck: true,
});

// ——————————————————————————————————————————
// 2. 连接状态事件监听
// ——————————————————————————————————————————
redis.on('connect', () => {
  console.log('[Redis] 连接成功 →', `${redisConfig.host}:${redisConfig.port}`);
});

redis.on('error', (err: Error) => {
  // 记录错误但不 crash，ioredis 会自动尝试重连
  console.error('[Redis] 连接错误:', err.message);
});

redis.on('reconnecting', () => {
  console.warn('[Redis] 正在重连...');
});

// ——————————————————————————————————————————
// 3. Lua 脚本读取与 SHA1 预加载
// ——————————————————————————————————————————

/** place_bid.lua 脚本的 Redis SHA1 摘要（SCRIPT LOAD 后获得） */
let placeBidSha: string | null = null;

/** 读取并预加载 place_bid.lua 脚本到 Redis Server 端 */
export async function loadLuaScripts(): Promise<void> {
  const luaPath = path.resolve(__dirname, '../lua/place_bid.lua');
  const luaScript = fs.readFileSync(luaPath, 'utf-8');

  // SCRIPT LOAD：将脚本上传到 Redis，返回 SHA1 字符串摘要
  // 注 1：ioredis v5 的 script() 类型定义只声明了 EXISTS 重载，
  //       LOAD 子命令通过底层 call() 发送原始命令
  // 注 2：ioredis 在某些版本下将返回值解析为 Buffer，统一用 toString() 转换
  const scriptLoadResult = await redis.call('script', 'load', luaScript);
  placeBidSha = Buffer.isBuffer(scriptLoadResult)
    ? scriptLoadResult.toString('utf-8')
    : String(scriptLoadResult);
  console.log('[Redis] place_bid.lua 脚本预加载成功，SHA1:', placeBidSha);
}

// ——————————————————————————————————————————
// 4. 类型安全的 placeBid 调用封装
// ——————————————————————————————————————————

/**
 * place_bid.lua 的 KEYS 参数（按顺序）
 * 与 Lua 脚本顶部注释中的契约严格对应
 */
export interface PlaceBidKeys {
  /** auction:state:{auction_id} */
  auctionStateKey: string;
  /** bid:idempotency:{user_id}:{auction_id}:{bid_amount_fen} */
  idempotencyKey: string;
  /** bid:leaderboard:{auction_id} */
  leaderboardKey: string;
  /** rate:bid:{user_id}:{auction_id}:{unix_second} */
  rateKey: string;
}

/**
 * place_bid.lua 的 ARGV 参数（按顺序）
 * 所有金额单位为分（整数字符串），时间为毫秒字符串
 */
export interface PlaceBidArgs {
  /** 出价金额（分，整数字符串）*/
  bidAmountFen: string;
  /** 出价用户 ID */
  userId: string;
  /** 服务端毫秒时间戳（绝对权威） */
  serverTimestampMs: string;
  /** 每秒最大出价次数（来自配置） */
  rateLimit: string;
  /** 幂等窗口毫秒数（来自配置） */
  idempotencyTtlMs: string;
}

/**
 * 调用 place_bid Lua 脚本
 *
 * @returns Lua 返回的原始数组，格式：
 *   - 成功:  [1, "OK", new_price_fen, winner_id, new_end_time_ms]
 *   - 幂等:  [-1, "DUPLICATE_BID"]
 *   - 限流:  [-2, "RATE_LIMIT_EXCEEDED"]
 *   - 未激活: [-3, "AUCTION_NOT_ACTIVE"]
 *   - 已结束: [-4, "AUCTION_ENDED"]
 *   - 金额低: [-5, "BID_TOO_LOW", min_next_price_fen]
 */
export async function callPlaceBid(
  keys: PlaceBidKeys,
  args: PlaceBidArgs,
): Promise<(string | null)[]> {
  if (!placeBidSha) {
    // 降级：SHA 未加载时重新加载（理论上不应发生，仅作防御）
    await loadLuaScripts();
  }

  const keysArray = [
    keys.auctionStateKey,
    keys.idempotencyKey,
    keys.leaderboardKey,
    keys.rateKey,
  ];

  const argvArray = [
    args.bidAmountFen,
    args.userId,
    args.serverTimestampMs,
    args.rateLimit,
    args.idempotencyTtlMs,
  ];

  try {
    // 优先使用 EVALSHA（只传 40 字节 SHA1，节省带宽）
    const result = await redis.evalsha(
      placeBidSha!,
      keysArray.length,
      ...keysArray,
      ...argvArray,
    );
    return result as (string | null)[];
  } catch (err: unknown) {
    // NOSCRIPT 错误：Redis 重启后脚本缓存被清除，重新 LOAD 后重试
    const errorMessage = err instanceof Error ? err.message : String(err);
    if (errorMessage.includes('NOSCRIPT')) {
      console.warn('[Redis] 脚本缓存丢失（Redis 可能已重启），重新加载...');
      await loadLuaScripts();
      const retryResult = await redis.evalsha(
        placeBidSha!,
        keysArray.length,
        ...keysArray,
        ...argvArray,
      );
      return retryResult as (string | null)[];
    }
    throw err;
  }
}

export { redis };
