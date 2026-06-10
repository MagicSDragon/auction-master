# 实时竞拍大师：前后端 API 交互规范与状态协议

> [!IMPORTANT]
> **文档定位**：前端开发重构的唯一信任来源（Single Source of Truth）。
> **生成依据**：完全基于当前后端代码（Controllers、Services、Socket、Lua）和前端基础配置（Hooks、Types、Request）提取。

---

## 1. 全局规范

### 1.1 环境变量与网络层配置

*   **API BaseURL**：
    *   读取 `VITE_API_URL` 环境变量。若为空，则默认使用 `/api`。
    *   本地开发通过 Vite 代理将 `/api` 和 `/socket.io` 转发到 `http://localhost:3000`。
*   **Socket.io URL**：
    *   读取 `VITE_WS_URL` 环境变量。若为空，Socket.io 默认连接当前页面 `origin`。
    *   `transports` 策略：优先 `websocket`，后备 `polling`。
*   **管理后台鉴权**：
    *   所有 `/api/admin/*` 的请求头必须携带 `x-admin-secret`。
    *   开发环境默认值："admin888"。前端直接调用 `makeAdminAxios` 动态拼接。

### 1.2 金额单位与类型

> [!WARNING]
> **单位换算红线**：
> *   **后端存储与 Lua 运算**：全部采用 **分**（整数字符串）。
> *   **前后端数据交互 (HTTP + WS)**：全部采用 **元**（字符串类型，保留两位小数，如 `"100.00"`）。
> *   前端不需要再进行分元转换，直接展示接收到的 `currentPrice`、`minIncrement`、`finalPrice` 等字段即可。

### 1.3 统一 HTTP 响应格式

```typescript
// 成功响应 (HTTP 200/201)
interface ApiSuccess<T = unknown> {
  code: 0;
  message: string;
  data: T;
}

// 错误响应 (HTTP 400/401/404/429/500)
interface ApiError {
  code: number;
  message: string;
  details?: any;
}
```

---

## 2. HTTP 接口规范 (REST API)

### 2.1 竞拍核心接口 (C 端)

#### 获取大厅竞拍列表
*   **GET** `/api/auctions`
*   **响应 (200 OK)**：
    ```typescript
    Array<{
      auctionId: string;
      productName: string;
      productImage: string; // 无图时为 ""
      startingPrice: string; // 元，如 "100.00"
      currentPrice: string;  // 元，如 "100.00"
      status: 'active' | 'pending'; // ⚠️ 后端已在 Controller 中过滤掉 finished 和 cancelled 的场次
      endTimeMs: number | null; // pending 时为 null
      bidCount: number;
    }>
    ```

#### 获取竞拍静态信息 (预拉取防白屏)
*   **GET** `/api/auctions/:id/info`
*   **响应 (200 OK)**：
    ```typescript
    {
      auctionId: string;
      productName: string;
      productImage: string;
      startingPrice: string; // 元
      minIncrement: string;  // 元
      status: string;        // "active" | "pending" | "finished" | "cancelled"
    }
    ```

#### 获取竞拍实时状态 (轮询/容错)
*   **GET** `/api/auctions/:id/state`
*   **响应 (200 OK)**：
    ```typescript
    {
      auction_id: string;
      current_price: string; // 元
      winner_id: string;     // 无出价时为 ""
      end_time_ms: number;   // 绝对毫秒时间戳
      status: 'active' | 'finished' | 'cancelled' | 'pending' | 'unknown'; // 动态修正后的状态
      product_id: string;
      min_increment: string; // 元
    }
    ```

#### 提交出价
*   **POST** `/api/auctions/:id/bid`
*   **请求 Body**：
    ```typescript
    {
      user_id: string;     // 必须为字符串。如果前端生成，需为纯数字形式的字符串（如 "123456"）
      bid_amount: string;  // 必须为正数字符串（如 "110.00" 或 "110"）
    }
    ```
*   **响应 (200 OK)**：
    ```typescript
    // 成功时返回最新状态
    {
      current_price: string; // 元
      winner_id: string;
      end_time_ms: number;
    }
    // 幂等拦截时返回 data 为 null
    ```
*   **错误码**：
    *   `400`：参数校验失败、未在进行中 (AUCTION_NOT_ACTIVE)、已结束 (AUCTION_ENDED)、出价太低 (BID_TOO_LOW)。出价太低时，报错 message 中会动态包含最新的最低可出价金额（元）。
    *   `429`：出价太频繁 (RATE_LIMIT_EXCEEDED)。

---

### 2.2 管理后台接口 (B 端)

> 所有请求必须携带请求头：`x-admin-secret`

#### 发布真实竞拍
*   **POST** `/api/admin/auctions`
*   **请求 Body**：
    ```typescript
    {
      name: string;             // 1-50字
      imageUrl?: string | null; // 必须是有效URL或空字符串
      startingPrice: number;    // 起拍价 (元)，必须大于0
      minIncrement: number;     // 加价幅度 (元)，必须大于0且不大于起拍价
      durationSeconds: number;  // 时长 (秒)，仅允许 60, 300, 600
    }
    ```

#### 获取当前/最新竞拍概览
*   **GET** `/api/admin/auctions/latest`
*   **GET** `/api/admin/auctions/:id`
*   **响应 (200 OK)**：
    ```typescript
    {
      auctionId: string;
      productId: string;
      productName: string;
      productImage: string;
      status: string;        // 动态修正后的真实状态
      currentPrice: string;  // 元
      winnerId: string;
      endTimeMs: number;
      bidCount: number;
      minIncrement: string;  // 元
    }
    ```

#### 取消/提前结束竞拍
*   **POST** `/api/admin/auctions/:id/cancel`
    *   **Body**: `{ reason?: string }`
*   **POST** `/api/admin/auctions/:id/end`
    *   **Body**: 空

*(测试用途一键初始化：`POST /api/admin/auctions/init` 和 `POST /api/auctions/test-init`，返回带有测试数据参数的响应。)*

---

## 3. WebSocket 交互规范 (Socket.io)

### 3.1 客户端 -> 服务端 发送事件
*   `join_auction`：`{ auctionId: string }`
*   `leave_auction`：`{ auctionId: string }`
*   `request_state`：`{ auctionId: string }` (断线重连后主动拉取)

### 3.2 服务端 -> 客户端 监听事件

#### 房间加入成功 (`joined_success`)
```typescript
{
  auctionId: string;
  serverTime: number; // 用于计算时间偏差
}
```

#### 全量状态同步 (`auction_state`)
*仅发送给请求 `request_state` 的对应 Socket。*
```typescript
{
  auctionId: string;
  currentPrice: string; // 元
  winnerId: string;
  endTimeMs: number;
  status: string;       // "active" | "finished" | "cancelled"
  minIncrement: string; // 元
  bidCount: number;
  serverTime: number;   // 权威服务端时间
  productName: string;
  productImage: string;
}
```

#### 实时出价广播 (`bid_update`)
*出价成功后房间内全员广播（含出价者自己）。*
```typescript
{
  auctionId: string;
  currentPrice: string; // 元
  winnerId: string;
  endTimeMs: number;
  bidCount: number;
  isExtended: boolean;  // 标记是否触发了延时，供前端播放特效
}
```

#### 竞拍结束与取消
*   `auction_ended`：
    ```typescript
    {
      auctionId: string;
      winnerId: string;
      finalPrice: string; // 元
    }
    ```
*   `auction_cancelled`：
    ```typescript
    {
      auctionId: string;
      reason: string;
    }
    ```

#### 异常下发 (`error_event`)
```typescript
{
  code: number;
  message: string;
}
```

---

## 4. 核心状态机与协议约束

### 4.1 时间同步防偏协议
**服务端绝对权威**：
- 服务端在 `joined_success` 和 `auction_state` 事件中下发 `serverTime`。
- **前端计算校时**：`serverTimeDelta = Date.now() - payload.serverTime`。
- **前端倒计时判定**：`correctedNow = Date.now() - serverTimeDelta`，若 `correctedNow >= endTimeMs` 则认为已到期。

### 4.2 状态映射 (后端 Redis vs 前端 React)
*   **后端存量 Status**：`active`, `pending`, `finished`, `cancelled` (存在于 Redis/MySQL)。
*   **前端连接与业务统一 Status** (`AuctionConnectionStatus` in `useAuction`)：
    *   `idle` -> 初始状态
    *   `connecting` -> 建立 WS 连接中
    *   `joining` -> WS 连通，发送 join_auction
    *   `active` -> 业务进行中
    *   `reconnecting` -> WS 断开重连中
    *   `ended` -> 收到了 `auction_ended` 或 本地倒计时归零
    *   `cancelled` -> 收到了 `auction_cancelled`
    *   `error` -> 网络彻底无法连通的致命错误

### 4.3 “双路夹投” 落锤容错机制
为了防止因为服务端长连接断开、重启或广播丢失，导致前端界面卡在 "竞拍进行中" 但无法出价的问题。
前端 `useAuction.ts` 实现了一套夹投锁：
1. **网络主动推送**：收到 `auction_ended` 事件触发。
2. **本地被动到期**：200ms `setInterval` 轮询检查 `correctedNow >= endTimeMs`。
无论哪个路径先到达，调用一次 `triggerWinnerModal`，使用 `useRef` (如 `winnerModalFiredRef`) 互斥加锁保证绝不弹两次。

### 4.4 出价流水与震动
- 高额出价（UI特显）：判定规则由前端根据 `newPriceYuan >= prevPriceYuan * 1.5` 自行计算。
- 震动反馈 (Haptics)：
    - 自己领先 (Heavy)
    - 自己被超越 (Alert)
    - 他人出价 (Light)
    - 触发延时 (Extended, 可叠加)

---

> [!NOTE]
> *前后端字段对齐校验结论：当前检查到的 Zod `PlaceBidSchema`，Redis `auction:state`，Lua 返回值以及 Socket 广播 Payload，在键名和类型上目前已高度对齐，前端使用字符串类型传递 `user_id` 与 `bid_amount` 并在服务端通过 coerce 以及 Lua 强转是安全的。*
