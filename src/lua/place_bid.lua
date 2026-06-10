-- ============================================================
-- src/lua/place_bid.lua
-- 核心出价原子脚本 — 「实时竞拍大师」心脏
-- ============================================================
--
-- 设计原则：
--   1. 所有出价校验在单个 Lua 脚本内原子执行，Redis 保证 Lua 不被打断
--   2. 金额单位：分（整数），避免浮点精度问题
--   3. 时间权威：使用服务端传入的 server_timestamp_ms（ARGV[3]），
--      绝不使用 redis.call("TIME") 的服务器时间（与业务层时间可能有微秒差）
--
-- KEYS 传参契约（不可更改顺序）：
--   KEYS[1] = "auction:state:{auction_id}"
--   KEYS[2] = "bid:idempotency:{user_id}:{auction_id}:{bid_amount_fen}"
--   KEYS[3] = "bid:leaderboard:{auction_id}"
--   KEYS[4] = "rate:bid:{user_id}:{auction_id}:{unix_second}"
--
-- ARGV 传参契约（不可更改顺序）：
--   ARGV[1] = bid_amount_fen        （出价金额，单位：分，整数字符串）
--   ARGV[2] = user_id               （出价用户 ID 字符串）
--   ARGV[3] = server_timestamp_ms   （服务端毫秒时间戳，绝对权威）
--   ARGV[4] = rate_limit            （每秒最大出价次数，字符串，默认 "3"）
--   ARGV[5] = idempotency_ttl_ms    （幂等窗口毫秒数，字符串，默认 "3000"）
--
-- 返回值约定：
--   成功:  { 1,  "OK",                 new_price_fen, winner_id, new_end_time_ms }
--   幂等:  { -1, "DUPLICATE_BID" }
--   限流:  { -2, "RATE_LIMIT_EXCEEDED" }
--   未激活: { -3, "AUCTION_NOT_ACTIVE" }
--   已结束: { -4, "AUCTION_ENDED" }
--   金额低: { -5, "BID_TOO_LOW", min_next_price_fen }  ← 额外返回最低可出价
-- ============================================================

-- ============================================================
-- Step 1：限流检查
-- 防止单用户在同一秒内疯狂刷出价（每秒最多 ARGV[4] 次）
-- 使用 INCR + EXPIRE 实现固定窗口计数器
-- ============================================================
local rate_count = redis.call("INCR", KEYS[4])
if rate_count == 1 then
    -- 首次创建计数器时设置 TTL（多 1 秒容错，防止边界时刻计数器提前消失）
    redis.call("EXPIRE", KEYS[4], 2)
end
if rate_count > tonumber(ARGV[4]) then
    return { -2, "RATE_LIMIT_EXCEEDED" }
end

-- ============================================================
-- Step 2：幂等检查
-- 防止同一用户在极短时间内提交完全相同的出价请求（网络重传、前端连点等）
-- Key 已包含 user_id + auction_id + bid_amount_fen，覆盖所有重复场景
-- SET NX 原子操作：存在则返回 false（Redis nil），不存在则写入并返回 "OK"
-- ============================================================
local idempotency_result = redis.call(
    "SET", KEYS[2], "1", "NX", "PX", tonumber(ARGV[5])
)
if idempotency_result == false then
    -- 幂等命中：3 秒内相同出价已在处理中，直接返回让前端展示"处理中"
    return { -1, "DUPLICATE_BID" }
end

-- ============================================================
-- Step 3：读取竞拍核心状态
-- HGETALL 返回平铺数组: ["field1","val1","field2","val2",...]
-- 需要手动转换为 Lua table（key-value map）便于按名访问字段
-- ============================================================
local raw_state = redis.call("HGETALL", KEYS[1])

-- 将平铺数组转换为 Lua table
local state = {}
for i = 1, #raw_state, 2 do
    state[raw_state[i]] = raw_state[i + 1]
end

-- ============================================================
-- Step 4：竞拍状态校验
-- 只有 status == "active" 的场次才接受出价
-- ============================================================
local status = state["status"] or ""
if status ~= "active" then
    -- 可能是 pending / finished / cancelled，或 Key 不存在（state 为空 table）
    return { -3, "AUCTION_NOT_ACTIVE" }
end

-- ============================================================
-- Step 5：时间校验（服务端时间绝对权威）
-- 使用调用方传入的 server_timestamp_ms，不信任 Redis TIME 命令
-- 注意：>= 而非 >，时间戳精确到毫秒，等于结束时间也视为超时
-- ============================================================
local server_ts    = tonumber(ARGV[3] or "0")
local end_time_ms  = tonumber(state["end_time_ms"] or "0")
if server_ts >= end_time_ms then
    return { -4, "AUCTION_ENDED" }
end

-- ============================================================
-- Step 6：出价金额校验（修复首单逻辑）
-- 判断依据：winner_id 是否为空字符串，空字符串代表尚无人出价（首单）
-- 首单：允许直接以起拍价出价，min_next_price = current_price（等于也允许）
-- 非首单：出价必须 > 当前最高价，即至少 current_price + min_increment
-- ============================================================
local bid_amount_fen    = tonumber(ARGV[1] or "0")
local current_price_fen = tonumber(state["current_price"] or "0")
local min_increment_fen = tonumber(state["min_increment"] or "0")
local current_winner    = state["winner_id"] or ""
local min_next_price

if current_winner == "" then
    -- 首单：允许直接以起拍价（= current_price）出价，>= 即可
    min_next_price = current_price_fen
else
    -- 非首单：出价必须至少加一个 min_increment，才能超越当前最高价
    min_next_price = current_price_fen + min_increment_fen
end

if bid_amount_fen < min_next_price then
    -- 额外返回最低可出价金额（分），Controller 层转换为元后组织错误提示
    return { -5, "BID_TOO_LOW", tostring(min_next_price) }
end

-- ============================================================
-- Step 7：更新竞拍核心状态 + 延时逻辑
-- 所有写操作集中在此步骤，保证校验通过后才修改数据
-- ============================================================
-- 7a. 更新当前最高价和得标者
redis.call("HSET", KEYS[1],
    "current_price", tostring(bid_amount_fen),
    "winner_id",     ARGV[2]
)

-- 7b. 延时逻辑：最后 N 毫秒内有出价，则延长竞拍
local remaining_ms        = end_time_ms - server_ts
local extend_threshold_ms = tonumber(state["extend_threshold_ms"] or "0")
local new_end_time_ms     = end_time_ms  -- 默认不变

if remaining_ms <= extend_threshold_ms then
    local extend_ms = tonumber(state["extend_seconds"] or "0") * 1000
    new_end_time_ms = end_time_ms + extend_ms
    -- 原子更新结束时间
    redis.call("HSET", KEYS[1], "end_time_ms", tostring(new_end_time_ms))
end

-- ============================================================
-- Step 8：写入出价排行榜（ZSet）+ 裁剪保留 TOP 50
-- Score  = bid_amount_fen（按金额排序，金额高者排名靠前）
-- Member = ARGV[2]（即 userId），ZADD 同 member 自动覆盖旧 score，
--          每个用户在排行榜中只保留最高出价，天然去重
-- ============================================================
local member = ARGV[2]
redis.call("ZADD", KEYS[3], bid_amount_fen, member)

-- 裁剪：按 score 从低到高排列，移除 rank 0 到 (size-51) 的元素，只保留最高 50 个
-- ZREMRANGEBYRANK Key 0 -51 等价于：移除 score 最低的元素，直到只剩 50 个
redis.call("ZREMRANGEBYRANK", KEYS[3], 0, -51)

-- ============================================================
-- 返回成功：返回关键字段供 WebSocket 广播，不返回 HGETALL 全量
-- [1, "OK", new_price_fen(string), winner_id(string), new_end_time_ms(string)]
-- ============================================================
return {
    1,
    "OK",
    tostring(bid_amount_fen),
    ARGV[2],
    tostring(new_end_time_ms)
}
