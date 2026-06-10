// src/config/env.ts
// ============================================================
// 环境变量统一读取与类型化
// 所有业务代码必须从此模块导入配置，严禁直接使用 process.env.XXX
// ============================================================

import dotenv from 'dotenv';
import path from 'path';

// 加载项目根目录的 .env 文件
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

// ——————————————————————————————————————————
// 辅助函数：读取必填环境变量，缺失时立即 crash（早失败）
// ——————————————————————————————————————————
function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`[Config] 缺少必填环境变量: ${key}，请检查 .env 文件`);
  }
  return value;
}

function optionalEnv(key: string, defaultValue: string): string {
  return process.env[key] ?? defaultValue;
}

// ——————————————————————————————————————————
// 应用配置
// ——————————————————————————————————————————
export const appConfig = {
  port: parseInt(optionalEnv('APP_PORT', '3000'), 10),
  nodeEnv: optionalEnv('NODE_ENV', 'development'),
  isDev: optionalEnv('NODE_ENV', 'development') === 'development',
} as const;

// ——————————————————————————————————————————
// MySQL / Prisma 配置
// ——————————————————————————————————————————
export const dbConfig = {
  url: requireEnv('DATABASE_URL'),
} as const;

// ——————————————————————————————————————————
// Redis 配置
// ——————————————————————————————————————————
export const redisConfig = {
  host: optionalEnv('REDIS_HOST', 'localhost'),
  port: parseInt(optionalEnv('REDIS_PORT', '6379'), 10),
  password: requireEnv('REDIS_PASSWORD'),
  // 连接超时：5 秒
  connectTimeout: 5000,
  // 命令超时：3 秒（Lua 脚本须在此时间内完成）
  commandTimeout: 3000,
  // 重试策略：最多重试 10 次，间隔指数退避
  maxRetriesPerRequest: 3,
} as const;

// ——————————————————————————————————————————
// 业务参数配置（可无需重新部署调整）
// ——————————————————————————————————————————
export const auctionConfig = {
  // 出价幂等窗口（毫秒）：同一用户/金额在此时间内重复请求将被拦截
  bidIdempotencyTtlMs: parseInt(
    optionalEnv('BID_IDEMPOTENCY_TTL_MS', '3000'),
    10,
  ),
  // 单用户每秒最大出价次数
  bidRateLimitPerSecond: parseInt(
    optionalEnv('BID_RATE_LIMIT_PER_SECOND', '3'),
    10,
  ),
  // 延时触发阈值（秒）：最后 N 秒内有出价则触发延长
  auctionExtendThresholdSeconds: parseInt(
    optionalEnv('AUCTION_EXTEND_THRESHOLD_SECONDS', '10'),
    10,
  ),
} as const;

// ——————————————————————————————————————————
// JWT 配置（阶段 2 预留，阶段 3 认证接入时使用）
// ——————————————————————————————————————————
export const jwtConfig = {
  secret: optionalEnv('JWT_SECRET', 'dev-secret-change-in-production'),
  expiresIn: optionalEnv('JWT_EXPIRES_IN', '7d'),
} as const;

// ——————————————————————————————————————————
// 管理后台配置
// ——————————————————————————————————————————
/**
 * 管理后台访问密钥
 * ⚠️ 生产环境必须通过环境变量覆盖，禁止使用默认值上线
 * 客户端在请求头 x-admin-secret 中携带此值进行鉴权
 */
export const ADMIN_SECRET = optionalEnv('ADMIN_SECRET', 'admin888');
