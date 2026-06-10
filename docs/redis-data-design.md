# 「实时竞拍大师」Redis 数据结构设计规范

> **Version**: 1.0.0 | **阶段**: Phase 1 - 弹药库设计
>
> 本文档是 Redis Key 命名规范、数据结构选型、TTL 策略和操作说明的权威来源。
> 所有后端开发人员和 AI 助手在编写出价相关代码时，**必须以此文档为准**。

---

## 一、Key 命名约定

```
{namespace}:{entity}:{id}[:{sub-field}]
```

| 规则 | 说明 |
|------|------|
| 全部小写 + 冒号分隔 | `auction:state:1001` ✅ vs `AuctionState_1001` ❌ |
| 模块前缀隔离 | `auction:`、`bid:`、`lock:`、`rate:` 分别对应不同业务域 |
| ID 使用数字字符串 | 与 MySQL 主键保持一致，便于跨系统追踪 |

---

## 二、核心数据结构详解

---

### 场景 1：竞拍核心状态（Hash）

**Key 格式**

```
auction:state:{auction_id}
```

**示例**

```
auction:state:1001
```

**数据类型**：`Hash`

**存储字段**

| Hash Field | 值类型 | 说明 |
|---|---|---|
| `current_price` | String（金额分，整数） | 当前最高出价，单位：**分**（避免浮点精度问题，10000 = ¥100.00） |
| `winner_id` | String（用户 ID） | 当前最高出价者的用户 ID，空字符串表示无人出价 |
| `end_time_ms` | String（Unix 毫秒时间戳） | 竞拍结束的绝对时间戳，Lua 脚本以此判断是否超时 |
| `status` | String（Enum） | 竞拍状态：`active` / `finished` / `cancelled` |
| `product_id` | String（商品 ID） | 冗余存储，避免跨表查询 |
| `min_increment` | String（金额分，整数） | 最低加价幅度（单位：分） |
| `extend_seconds` | String（整数） | 延时触发时的延长秒数 |
| `extend_threshold_ms` | String（毫秒整数） | 延时触发阈值（转换为毫秒，Lua 直接比较） |

**TTL 策略**

```
竞拍结束时间 + 1 小时缓冲（保证落盘期间仍可读取状态）
SET 时不设 TTL，竞拍结束后由 Lua 脚本或定时任务显式 EXPIRE
```

**操作说明**

```redis
# 竞拍初始化时写入（一次性设置所有字段）
HSET auction:state:1001
  current_price 100000
  winner_id ""
  end_time_ms 1717200000000
  status active
  product_id 88
  min_increment 1000
  extend_seconds 60
  extend_threshold_ms 10000

# 出价成功后原子更新（在 Lua 脚本内执行）
HSET auction:state:1001 current_price 110000 winner_id 9527

# 一次读取全部状态（前端拉取当前竞拍信息）
HGETALL auction:state:1001

# 竞拍结束后设置过期
EXPIRE auction:state:1001 3600
```

> ⚠️ **架构师备注**：`current_price` 统一存储为**分**（整数），Lua 脚本使用 `tonumber()` 转换后做整数比较，彻底避免 Lua/Redis 中 DECIMAL 精度丢失问题。对外 API 返回时除以 100 转回元。

---

### 场景 2：出价幂等校验（String + NX）

**Key 格式**

```
bid:idempotency:{user_id}:{auction_id}:{bid_amount_fen}
```

**示例**

```
bid:idempotency:9527:1001:110000
```

**数据类型**：`String`

**存储内容**：固定值 `"1"`（存在即代表幂等命中）

**TTL 策略**：固定 `3000ms`（3 秒幂等窗口，可通过环境变量 `BID_IDEMPOTENCY_TTL_MS` 调整）

**操作说明**

```redis
# 出价时原子执行（在 Lua 脚本内，SET NX 保证原子性）
SET bid:idempotency:9527:1001:110000 "1" NX PX 3000

# 返回 1 = 首次请求，继续处理
# 返回 0 = 幂等命中（3秒内相同出价已提交），直接返回"出价处理中"
```

**Lua 脚本片段**

```lua
-- 幂等检查（整个出价 Lua 脚本的第一步）
local idempotency_key = "bid:idempotency:" .. user_id .. ":" .. auction_id .. ":" .. bid_amount
local is_new = redis.call("SET", idempotency_key, "1", "NX", "PX", 3000)
if is_new == false then
  return {-1, "DUPLICATE_BID"}  -- 幂等拦截，客户端展示"出价处理中"
end
```

> ⚠️ **架构师备注**：bid_amount 在 Key 中使用**分**单位（整数字符串），与 `auction:state` 保持一致。如果用浮点（如 `110.00`），在不同语言序列化时可能产生 `110.0` vs `110.00` 的 Key 不一致问题。

---

### 场景 3：出价排行榜（ZSet）

**Key 格式**

```
bid:leaderboard:{auction_id}
```

**示例**

```
bid:leaderboard:1001
```

**数据类型**：`Sorted Set (ZSet)`

**Score 设计**：`bid_amount_fen`（出价金额，单位：分）

**Member 设计**：`{bid_amount_fen}:{user_id}:{timestamp_ms}`

```
示例 member: "110000:9527:1717200001234"
```

> Score 和 Member 均含金额，是为了在金额相同时，能通过 Member 的字典序（时间戳）区分先后，实现**同价先出者优先**语义。

**TTL 策略**：与 `auction:state` 同步，竞拍结束后 `EXPIRE` 设为 3600 秒

**操作说明**

```redis
# 出价成功后添加记录（Lua 脚本内执行）
ZADD bid:leaderboard:1001 110000 "110000:9527:1717200001234"

# 查询 TOP 50 出价（按金额降序，用于实时排行榜展示）
ZREVRANGE bid:leaderboard:1001 0 49 WITHSCORES

# 查询某用户的最高出价（ZSCORE 不适用，需按 member 前缀扫描）
# ❌ 不推荐 ZSCAN 扫描，改为在 Hash auction:state 中单独记录 winner_id

# 获取当前出价总人次（出价流水条数）
ZCARD bid:leaderboard:1001

# 竞拍结束后落盘：取全量数据写入 MySQL bid_records
ZREVRANGE bid:leaderboard:1001 0 -1 WITHSCORES
```

> ⚠️ **架构师备注**：排行榜最多保留最新 **50 条**（LTRIM 逻辑由 Lua 维护），防止超长竞拍场次导致 ZSet 无限膨胀。若需完整流水，以 MySQL `bid_records` 为准。

---

### 场景 4：分布式锁（String + NX + PX）

**Key 格式**

```
lock:auction:{auction_id}
```

**示例**

```
lock:auction:1001
```

**数据类型**：`String`

**存储内容**：持有锁的节点唯一标识（防止误释放）

```
格式: "{pod_id}:{thread_id}:{random_uuid}"
示例: "node-1:worker-0:a3f2c1d4"
```

**TTL 策略**：`300ms`（出价 Lua 脚本执行时间预算，远短于用户感知延迟）

> ⚠️ 由于本项目**所有出价校验均在单个 Lua 脚本内原子完成**，分布式锁是**可选的二级保险**，主要用于非 Lua 路径的并发保护（如竞拍状态变更、手动取消等管理操作）。

**操作说明**

```redis
# 加锁（SET NX PX 原子操作，Redisson/ioredis 封装）
SET lock:auction:1001 "node-1:worker-0:a3f2c1d4" NX PX 300

# 释放锁（必须用 Lua 脚本，防止误释放他人的锁）
-- Lua:
if redis.call("GET", KEYS[1]) == ARGV[1] then
    return redis.call("DEL", KEYS[1])
else
    return 0
end
```

**锁粒度说明**

| 操作 | 锁 Key | 是否需要 |
|---|---|---|
| 用户出价 | ❌ 无需（Lua 脚本原子保证） | 否 |
| 竞拍状态变更（开始/结束） | `lock:auction:{id}` | **是** |
| 手动取消竞拍 | `lock:auction:{id}` | **是** |
| 订单生成 | `lock:auction:{id}` | **是** |

---

### 场景 5：用户出价限流（String + INCR + EXPIRE）

**Key 格式**

```
rate:bid:{user_id}:{auction_id}:{window_second}
```

**示例**（当前秒为 Unix 秒 1717200001）

```
rate:bid:9527:1001:1717200001
```

**数据类型**：`String`（计数器）

**存储内容**：当前秒窗口内该用户的出价次数

**TTL 策略**：`2 秒`（窗口结束后自动清理，多 1 秒容错）

**操作说明**

```redis
# 限流检查 + 计数（Lua 脚本内原子执行）
local rate_key = "rate:bid:" .. user_id .. ":" .. auction_id .. ":" .. math.floor(timestamp_ms / 1000)
local count = redis.call("INCR", rate_key)
if count == 1 then
    redis.call("EXPIRE", rate_key, 2)  -- 首次创建时设 TTL
end
if count > tonumber(rate_limit) then
    return {-2, "RATE_LIMIT_EXCEEDED"}  -- 每秒超过 N 次，触发限流
end
```

**策略参数**（通过环境变量配置，无需重新部署）

| 参数 | 默认值 | 说明 |
|---|---|---|
| `BID_RATE_LIMIT_PER_SECOND` | `3` | 单用户每秒最大出价次数 |
| 窗口大小 | `1 秒` | 滑动到固定秒边界（Unix 秒取整） |

---

## 三、完整 Lua 出价脚本（伪代码骨架）

```lua
--[[
  脚本名称: place_bid.lua
  执行时机: 每次用户出价请求到达
  KEYS[1]: auction:state:{auction_id}
  KEYS[2]: bid:idempotency:{user_id}:{auction_id}:{bid_amount}
  KEYS[3]: bid:leaderboard:{auction_id}
  KEYS[4]: rate:bid:{user_id}:{auction_id}:{window_second}
  ARGV[1]: bid_amount_fen (出价金额，单位：分)
  ARGV[2]: user_id
  ARGV[3]: server_timestamp_ms (服务端时间戳，单位：毫秒) ← 绝对权威
  ARGV[4]: rate_limit (每秒限流次数)
  ARGV[5]: client_ip
--]]

-- Step 1: 限流检查
local count = redis.call("INCR", KEYS[4])
if count == 1 then redis.call("EXPIRE", KEYS[4], 2) end
if count > tonumber(ARGV[4]) then return {-2, "RATE_LIMIT_EXCEEDED"} end

-- Step 2: 幂等检查
local is_new = redis.call("SET", KEYS[2], "1", "NX", "PX", 3000)
if is_new == false then return {-1, "DUPLICATE_BID"} end

-- Step 3: 读取竞拍状态
local state = redis.call("HGETALL", KEYS[1])
-- 解析 state 为 table（略）

-- Step 4: 业务校验
if state["status"] ~= "active" then return {-3, "AUCTION_NOT_ACTIVE"} end
if tonumber(ARGV[3]) >= tonumber(state["end_time_ms"]) then return {-4, "AUCTION_ENDED"} end
local new_price = tonumber(ARGV[1])
local min_next_price = tonumber(state["current_price"]) + tonumber(state["min_increment"])
if new_price < min_next_price then return {-5, "BID_TOO_LOW"} end

-- Step 5: 更新竞拍状态
redis.call("HSET", KEYS[1], "current_price", ARGV[1], "winner_id", ARGV[2])

-- Step 6: 延时逻辑（最后 N 秒内出价则延长）
local remaining_ms = tonumber(state["end_time_ms"]) - tonumber(ARGV[3])
if remaining_ms <= tonumber(state["extend_threshold_ms"]) then
  local new_end = tonumber(state["end_time_ms"]) + tonumber(state["extend_seconds"]) * 1000
  redis.call("HSET", KEYS[1], "end_time_ms", tostring(new_end))
end

-- Step 7: 写入排行榜（ZSet）
local member = ARGV[1] .. ":" .. ARGV[2] .. ":" .. ARGV[3]
redis.call("ZADD", KEYS[3], ARGV[1], member)

-- Step 8: 裁剪排行榜（只保留最新 50 条，按金额取 TOP 50）
redis.call("ZREMRANGEBYRANK", KEYS[3], 0, -51)

-- 返回成功：包含最新状态供 WebSocket 广播
return {1, "OK", redis.call("HGETALL", KEYS[1])}
```

---

## 四、数据分层策略总表

> **核心决策原则**：Redis 保证实时性和吞吐量，MySQL 保证持久性和可查询性

| 数据类型 | 必须放 Redis | 必须落 MySQL | Redis 主导+MySQL 异步同步 |
|---|---|---|---|
| 竞拍当前最高价 | ✅ 实时核心，Lua 原子更新 | ❌ 竞拍中不写 | — |
| 竞拍结束时间戳 | ✅ Lua 脚本判断依据 | ❌ 竞拍中不写 | — |
| 幂等 Key | ✅ TTL 自动清理，无需持久化 | ❌ | — |
| 限流计数器 | ✅ TTL 自动清理，无需持久化 | ❌ | — |
| 分布式锁 | ✅ 短 TTL，天然不持久化 | ❌ | — |
| 出价排行榜（TOP 50） | ✅ 实时展示 | ❌ 竞拍中不写 | — |
| 用户信息（昵称/头像） | — | ❌ 不实时更新 | ✅ Redis 缓存（TTL 1h），MySQL 为源 |
| 商品信息（起拍价/规则） | — | ❌ 静态数据 | ✅ Redis 缓存（TTL 24h），MySQL 为源 |
| 完整出价流水（所有出价记录） | ❌ 内存有限，只存 TOP 50 | ✅ 竞拍结束后异步批量写入 | — |
| 竞拍最终结果（winner/成交价） | — | ✅ 竞拍结束后写入 auctions 表 | ✅ 结束后更新 Redis state 并设 TTL |
| 订单数据 | ❌ 不适合放 Redis | ✅ 落入 orders 表 | — |
| 用户账号/认证信息 | — | ✅ users 表为唯一权威 | ✅ Session/Token 存 Redis（TTL = JWT 过期时间） |

---

## 五、Key 速查表

| Key 格式 | 类型 | TTL | 用途 |
|---|---|---|---|
| `auction:state:{auction_id}` | Hash | 竞拍结束+1h | 竞拍核心状态 |
| `bid:idempotency:{user_id}:{auction_id}:{amount_fen}` | String | 3s | 出价幂等拦截 |
| `bid:leaderboard:{auction_id}` | ZSet | 竞拍结束+1h | 实时出价排行榜 |
| `lock:auction:{auction_id}` | String | 300ms | 状态变更分布式锁 |
| `rate:bid:{user_id}:{auction_id}:{unix_second}` | String | 2s | 出价限流计数器 |
| `cache:user:{user_id}` | Hash | 1h | 用户信息缓存 |
| `cache:product:{product_id}` | Hash | 24h | 商品信息缓存 |
| `session:{token}` | String | JWT 过期时间 | 用户会话 |
