-- ============================================================
-- 「实时竞拍大师」MySQL DDL — 初始化建表脚本
-- 文件命名前缀 01_ 保证在多文件场景下按序执行
-- ============================================================
-- 执行时机：Docker 容器首次启动时自动执行
-- 字符集：utf8mb4 + utf8mb4_unicode_ci（支持 emoji 和中文）
-- ============================================================

-- 确保在目标数据库下执行
USE auction_db;

-- ============================================================
-- 1. 用户表 (users)
-- 简化版用户模型，够支撑竞拍业务即可
-- ============================================================
CREATE TABLE IF NOT EXISTS `users` (
    `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT    COMMENT '用户主键 ID',
    `nickname`    VARCHAR(64)     NOT NULL                   COMMENT '用户昵称（展示在排行榜和竞拍记录中）',
    `avatar_url`  VARCHAR(512)    DEFAULT NULL               COMMENT '头像图片 URL',
    `phone`       VARCHAR(20)     NOT NULL                   COMMENT '手机号（脱敏存储，格式: 138****8888）',
    `created_at`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP         COMMENT '创建时间',
    `updated_at`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '最后更新时间',

    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_phone` (`phone`)    COMMENT '手机号全局唯一，用于账号体系'

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci
  COMMENT='用户表';


-- ============================================================
-- 2. 商品表 (products)
-- 待竞拍商品的基础信息与竞拍规则配置
-- ============================================================
CREATE TABLE IF NOT EXISTS `products` (
    `id`                        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT    COMMENT '商品主键 ID',
    `name`                      VARCHAR(256)    NOT NULL                   COMMENT '商品名称',
    `description`               TEXT            DEFAULT NULL               COMMENT '商品详情描述（支持富文本）',
    `image_urls`                JSON            NOT NULL                   COMMENT '商品图片 URL 数组（JSON Array，如 ["url1","url2"]）',
    `starting_price`            DECIMAL(10, 2)  NOT NULL                   COMMENT '起拍价（单位：元）',
    `min_increment`             DECIMAL(10, 2)  NOT NULL                   COMMENT '最低加价幅度（单位：元，每次出价必须高于当前价+此值）',
    `buyout_price`              DECIMAL(10, 2)  DEFAULT NULL               COMMENT '一口价/封顶价（单位：元，NULL 表示无上限，直接拍下成交）',
    `auction_duration_seconds`  INT UNSIGNED    NOT NULL DEFAULT 300       COMMENT '默认竞拍时长（单位：秒，默认 5 分钟）',
    `extend_seconds`            INT UNSIGNED    NOT NULL DEFAULT 60        COMMENT '触发延时时每次延长的秒数（在最后 N 秒内出价则延长此秒数）',
    `extend_threshold_seconds`  INT UNSIGNED    NOT NULL DEFAULT 10        COMMENT '延时触发阈值（单位：秒，最后 N 秒内有出价则触发延长）',
    `created_at`                DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP         COMMENT '创建时间',
    `updated_at`                DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '最后更新时间',

    PRIMARY KEY (`id`),
    KEY `idx_name` (`name`(64))    COMMENT '支持按商品名模糊搜索'

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci
  COMMENT='商品表';


-- ============================================================
-- 3. 竞拍场次表 (auctions)
-- 核心业务实体：一场竞拍 = 一个商品 + 一段时间 + 一套状态机
-- ============================================================
CREATE TABLE IF NOT EXISTS `auctions` (
    `id`                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT    COMMENT '竞拍场次主键 ID',
    `product_id`          BIGINT UNSIGNED NOT NULL                   COMMENT '关联商品 ID（外键 -> products.id）',
    `streamer_id`         BIGINT UNSIGNED NOT NULL                   COMMENT '主播/场次创建者的用户 ID（外键 -> users.id）',
    `status`              ENUM(
                              'pending',    -- 待开始（已创建，等待到达计划时间）
                              'active',     -- 进行中（正在竞拍，接受出价）
                              'finished',   -- 已结束（正常结束，有成交结果）
                              'cancelled'   -- 已取消（异常中止，无成交结果）
                          ) NOT NULL DEFAULT 'pending'               COMMENT '竞拍状态（状态机核心字段）',
    `current_price`       DECIMAL(10, 2)  NOT NULL                   COMMENT '当前最高出价金额（单位：元，初始值 = 起拍价）',
    `winner_id`           BIGINT UNSIGNED DEFAULT NULL               COMMENT '当前最高出价者 ID（竞拍中实时更新，结束后为最终得标者）',
    `scheduled_start_at`  DATETIME        DEFAULT NULL               COMMENT '计划开始时间（NULL 表示立即开始）',
    `started_at`          DATETIME        DEFAULT NULL               COMMENT '实际开始时间（status 变为 active 时记录）',
    `ended_at`            DATETIME        DEFAULT NULL               COMMENT '实际结束时间（status 变为 finished/cancelled 时记录）',
    `created_at`          DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP         COMMENT '创建时间',
    `updated_at`          DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '最后更新时间',

    PRIMARY KEY (`id`),
    -- 状态是调度和查询的核心维度，必须加索引
    KEY `idx_status`              (`status`)            COMMENT '按竞拍状态过滤（如查询所有 active 场次）',
    KEY `idx_product_id`          (`product_id`)        COMMENT '按商品查询其所有竞拍记录',
    KEY `idx_streamer_id`         (`streamer_id`)       COMMENT '按主播查询其发起的所有竞拍',
    KEY `idx_scheduled_start_at`  (`scheduled_start_at`) COMMENT '支持定时任务按计划时间扫描待开始场次',
    -- 联合索引：主播查询自己的进行中场次（高频操作）
    KEY `idx_streamer_status`     (`streamer_id`, `status`)

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci
  COMMENT='竞拍场次表';


-- ============================================================
-- 4. 出价流水表 (bid_records)
-- 高写入量表：记录竞拍过程中每一笔出价的完整流水
-- 注意：Redis 为主写，此表为异步落盘目标
-- ============================================================
CREATE TABLE IF NOT EXISTS `bid_records` (
    `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT    COMMENT '出价流水主键 ID',
    `auction_id`  BIGINT UNSIGNED NOT NULL                   COMMENT '所属竞拍场次 ID（外键 -> auctions.id）',
    `user_id`     BIGINT UNSIGNED NOT NULL                   COMMENT '出价用户 ID（外键 -> users.id）',
    `bid_amount`  DECIMAL(10, 2)  NOT NULL                   COMMENT '本次出价金额（单位：元）',
    `bid_at`      BIGINT UNSIGNED NOT NULL                   COMMENT '出价到达服务端的毫秒级 Unix 时间戳（绝对权威，不信任客户端时间）',
    `client_ip`   VARCHAR(45)     DEFAULT NULL               COMMENT '出价客户端 IP 地址（IPv4/IPv6，供风控分析）',
    `is_valid`    TINYINT(1)      NOT NULL DEFAULT 1         COMMENT '是否为有效出价（0=已被更高出价超越/撤销, 1=当前有效）',
    `created_at`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '记录落盘时间（可能晚于 bid_at，因为是异步写入）',

    PRIMARY KEY (`id`),
    -- 场景 1：查询某场竞拍的排行榜（按金额降序，取 TOP N）
    -- 场景 2：查询某场竞拍最新出价列表（按时间降序）
    KEY `idx_auction_bid`         (`auction_id`, `bid_amount` DESC, `bid_at` DESC)  COMMENT '竞拍排行榜查询：(auction_id + 金额 + 时间) 覆盖索引',
    -- 场景 3：查询某用户的个人出价历史
    KEY `idx_user_bid`            (`user_id`, `bid_at` DESC)    COMMENT '用户个人出价历史查询',
    -- 场景 4：按场次 + 有效性过滤（统计有效出价次数等）
    KEY `idx_auction_valid`       (`auction_id`, `is_valid`)

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci
  COMMENT='出价流水表（高写入量，为 Redis 异步落盘的目标表）';


-- ============================================================
-- 5. 订单表 (orders)
-- 竞拍成功后生成的最终订单，一场竞拍最多对应一个订单
-- ============================================================
CREATE TABLE IF NOT EXISTS `orders` (
    `id`             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT    COMMENT '订单主键 ID',
    `auction_id`     BIGINT UNSIGNED NOT NULL                   COMMENT '关联竞拍场次 ID（唯一约束，一场竞拍只能生成一个订单）',
    `winner_id`      BIGINT UNSIGNED NOT NULL                   COMMENT '得标用户 ID（外键 -> users.id）',
    `product_id`     BIGINT UNSIGNED NOT NULL                   COMMENT '关联商品 ID（冗余存储，减少 JOIN 查询）',
    `final_price`    DECIMAL(10, 2)  NOT NULL                   COMMENT '最终成交价（单位：元，=竞拍结束时的最高出价）',
    `status`         ENUM(
                         'pending_payment',  -- 待付款（订单已生成，等待用户支付）
                         'paid',             -- 已付款（支付成功，等待发货）
                         'shipped',          -- 已发货（快递单号已填写）
                         'completed',        -- 已完成（用户确认收货）
                         'refunded'          -- 已退款（异常处理后退款）
                     ) NOT NULL DEFAULT 'pending_payment'       COMMENT '订单状态',
    `paid_at`        DATETIME        DEFAULT NULL               COMMENT '实际付款时间（支付回调后填写）',
    `refund_amount`  DECIMAL(10, 2)  DEFAULT NULL               COMMENT '实际退款金额（单位：元，NULL 表示未发生退款；可能小于 final_price，支持部分退款场景）',
    `refunded_at`    DATETIME        DEFAULT NULL               COMMENT '实际退款时间（退款成功回调后填写）',
    `created_at`     DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP         COMMENT '订单创建时间',
    `updated_at`     DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '最后更新时间',

    PRIMARY KEY (`id`),
    -- 核心约束：一场竞拍只能有一个订单，防止重复下单
    UNIQUE KEY `uk_auction_id`    (`auction_id`)      COMMENT '竞拍-订单唯一约束（防止重复生成）',
    KEY `idx_winner_id`           (`winner_id`)       COMMENT '查询某用户的所有中标订单',
    KEY `idx_status`              (`status`)          COMMENT '按订单状态过滤（如查询所有待付款订单）',
    KEY `idx_winner_status`       (`winner_id`, `status`) COMMENT '用户中心页：我的订单按状态筛选（覆盖索引）'

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci
  COMMENT='订单表（竞拍成交后生成，一场竞拍最多一笔）';


-- ============================================================
-- 索引设计总体说明
-- ============================================================
-- 1. users:
--    - uk_phone：手机号登录/注册的幂等查找，唯一索引覆盖所有场景。
--
-- 2. products:
--    - idx_name：支持商品名搜索，前缀索引节省空间。
--
-- 3. auctions:
--    - idx_status 是调度核心（定时任务扫 active/pending 场次）。
--    - idx_streamer_status 联合索引满足"主播查自己进行中场次"，避免回表。
--    - idx_scheduled_start_at 支持定时任务的范围扫描。
--
-- 4. bid_records（高并发写入重点）：
--    - 写入时只走主键 B+ 树，无额外代价。
--    - idx_auction_bid：(auction_id, bid_amount DESC, bid_at DESC)
--      → 竞拍结束后批量排序落盘、实时排行榜降级查询，均走此索引。
--    - idx_user_bid：(user_id, bid_at DESC)
--      → 用户个人中心查询出价历史，分页效率高。
--    - idx_auction_valid：过滤有效/无效出价，用于统计和风控分析。
--    ⚠️ 注意：此表为异步写入，索引维护代价在竞拍结束后集中释放，
--       不影响竞拍高峰期的出价写入性能。
--
-- 5. orders:
--    - uk_auction_id：数据库层面的幂等兜底，防止并发生成重复订单。
--    - idx_winner_status：联合索引覆盖"我的订单+状态筛选"，避免回表。
-- ============================================================
