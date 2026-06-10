// src/hooks/useAuction.ts
// ============================================================
// 竞拍状态机与通信大脑
// 职责：管理 Socket 连接、维护竞拍状态、提供出价方法
// 所有组件通过此 Hook 消费数据，不直接操作 Socket
//
// ⚠️ 重构追加：leaderboard、minIncrementNum（从 /info 预拉取）
// 修复：myPrice 状态 — 记录本场最后一次成功出价金额，不随被超越而清空
// ============================================================

import { useReducer, useEffect, useRef, useCallback } from 'react';
import { io } from 'socket.io-client';
import { request } from '../utils/request';
import { SOCKET_EVENTS } from '../constants/socket-events';
import { haptics } from '../utils/haptics';
import type {
  AuctionConnectionStatus,
  BidUpdatePayload,
  AuctionStatePayload,
  JoinedSuccessPayload,
  BidFeedItem,
  LeaderboardItem,
  UseAuctionReturn,
} from '../types';

// ——————————————————————————————————————————
// 全局常量（避免魔法数字散落在代码中）
// ——————————————————————————————————————————

/** 出价流水最大保留条数 */
const MAX_BID_FEED_LENGTH = 20;

/** 出价按钮解锁延迟（毫秒）：无论成功失败，保证按钮不会永久 loading */
const BID_BUTTON_RESET_DELAY_MS = 500;

/** 高额出价判定倍率：新价格 ≥ 上一价格 × 此倍率时触发高额特效 */
const HIGH_VALUE_MULTIPLIER = 1.5;

// ——————————————————————————————————————————
// 状态类型定义（useReducer 集中管理，防止状态撕裂）
// ——————————————————————————————————————————

interface AuctionState {
  connectionStatus: AuctionConnectionStatus;
  /** 当前最高出价，元（如 "250.00"） */
  currentPrice: string;
  /** 当前最高出价者 ID */
  winnerId: string;
  /** 竞拍结束绝对时间戳（毫秒） */
  endTimeMs: number;
  /** 本场竞拍累计出价次数 */
  bidCount: number;
  /** 最低加价幅度，元（如 "10.00"）—— 来自 auction_state */
  minIncrement: string;
  /** 最低加价幅度（数字，元）—— 从 /info 预拉取，供步进器使用 */
  minIncrementNum: number;
  /** 出价流水，最新 20 条（头部为最新） */
  bidFeed: BidFeedItem[];
  /**
   * 服务端与本地的时差（毫秒）
   * 计算方式：Date.now() - data.serverTime（收到 joined_success 时记录）
   * 用途：Countdown 组件用 Date.now() - serverTimeDelta 得到校准后的当前时间
   */
  serverTimeDelta: number;
  /** 是否有出价请求正在进行中（控制按钮 disabled + loading 状态） */
  isBidding: boolean;
  /** 商品名称 */
  productName: string;
  /** 商品图片 URL，无图时为空字符串 */
  productImage: string;
  // ── 庆典 Modal 相关（AUCTION_ENDED 事件驱动，唯一触发源） ──
  /** 竞拍结束时的最终得标者 ID */
  finalWinnerId: string;
  /** 竞拍结束时的最终成交价（元） */
  finalPrice: string;
  /** 是否展示庆典 Modal（AUCTION_ENDED 时置 true，closeWinnerModal 时置 false） */
  showWinnerModal: boolean;
  // ── 排行榜（追加） ──
  /** 出价排行榜，最多 5 条 */
  leaderboard: LeaderboardItem[];
  // ── 我的出价（修复） ──
  /** 本场我最后一次成功出价金额（元），null 表示暂未出价。不随被超越清空 */
  myPrice: string | null;
}

/** Action discriminated union，覆盖所有状态变更场景 */
type AuctionAction =
  | { type: 'SET_STATUS'; payload: AuctionConnectionStatus }
  | { type: 'SET_TIME_DELTA'; payload: number }
  | {
      type: 'BID_UPDATE';
      payload: BidUpdatePayload;
      /** 是否高额出价（前端计算，由调用方传入，避免 reducer 依赖旧价格） */
      isHighValue: boolean;
      /** 当前用户 ID（用于判断 myPrice 是否更新） */
      currentUserId: string;
    }
  | { type: 'SYNC_STATE'; payload: AuctionStatePayload }
  | { type: 'SET_BIDDING'; payload: boolean }
  | {
      type: 'AUCTION_ENDED';
      payload: { winnerId: string; finalPrice: string };
    }
  | { type: 'CLOSE_WINNER_MODAL' }
  | { type: 'UPDATE_LEADERBOARD'; payload: LeaderboardItem[] }
  | { type: 'SET_MIN_INCREMENT_NUM'; payload: number }
  | { type: 'UPDATE_MY_PRICE'; payload: string };

const INITIAL_STATE: AuctionState = {
  connectionStatus: 'idle',
  currentPrice: '0.00',
  winnerId: '',
  endTimeMs: 0,
  bidCount: 0,
  minIncrement: '10.00',
  minIncrementNum: 10,
  bidFeed: [],
  serverTimeDelta: 0,
  isBidding: false,
  productName: '',
  productImage: '',
  finalWinnerId: '',
  finalPrice: '0.00',
  showWinnerModal: false,
  leaderboard: [],
  myPrice: null,
};

// ——————————————————————————————————————————
// Reducer（纯函数，无副作用）
// ——————————————————————————————————————————

function auctionReducer(state: AuctionState, action: AuctionAction): AuctionState {
  switch (action.type) {
    case 'SET_STATUS':
      return { ...state, connectionStatus: action.payload };

    case 'SET_TIME_DELTA':
      return { ...state, serverTimeDelta: action.payload };

    case 'BID_UPDATE': {
      const { payload, isHighValue, currentUserId } = action;

      // 新建一条出价流水记录，插入列表头部，保持最多 MAX_BID_FEED_LENGTH 条
      const feedItem: BidFeedItem = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        winnerId: payload.winnerId,
        price: payload.currentPrice,
        timestamp: Date.now(),
        isHighValue,
      };

      return {
        ...state,
        currentPrice: payload.currentPrice,
        winnerId: payload.winnerId,
        endTimeMs: payload.endTimeMs,
        bidCount: payload.bidCount,
        bidFeed: [feedItem, ...state.bidFeed].slice(0, MAX_BID_FEED_LENGTH),
        // ⚠️ 文档缺陷 1：leaderboard 为可选字段，存在则更新，不存在则保留
        leaderboard: payload.leaderboard ?? state.leaderboard,
        // 修复：我的出价 — 仅当此次出价是我自己时更新，不随被超越清空
        myPrice: payload.winnerId === currentUserId ? payload.currentPrice : state.myPrice,
      };
    }

    case 'SYNC_STATE': {
      const { payload } = action;
      // 将后端 status 字符串映射到前端状态机枚举
      const connectionStatus: AuctionConnectionStatus =
        payload.status === 'finished'
          ? 'ended'
          : payload.status === 'cancelled'
          ? 'cancelled'
          : 'active';

      return {
        ...state,
        connectionStatus,
        currentPrice:  payload.currentPrice,
        winnerId:      payload.winnerId,
        endTimeMs:     payload.endTimeMs,
        bidCount:      payload.bidCount,
        minIncrement:  payload.minIncrement,
        // 同步解析 minIncrementNum
        minIncrementNum: parseFloat(payload.minIncrement) || state.minIncrementNum,
        productName:   payload.productName  ?? state.productName,
        productImage:  payload.productImage ?? state.productImage,
        // ⚠️ 文档缺陷 4：leaderboard 为可选字段
        leaderboard:   payload.leaderboard ?? state.leaderboard,
        // 断线重连后不清空流水，保留用户已看到的历史，避免界面闪跳
      };
    }

    case 'SET_BIDDING':
      return { ...state, isBidding: action.payload };

    case 'AUCTION_ENDED':
      // 唯一触发庆典 Modal 的路径：收到 auction_ended WS 事件
      return {
        ...state,
        connectionStatus: 'ended',
        finalWinnerId:   action.payload.winnerId,
        finalPrice:      action.payload.finalPrice,
        showWinnerModal: true,
      };

    case 'CLOSE_WINNER_MODAL':
      return { ...state, showWinnerModal: false };

    case 'UPDATE_LEADERBOARD':
      return { ...state, leaderboard: action.payload };

    case 'SET_MIN_INCREMENT_NUM':
      return { ...state, minIncrementNum: action.payload };

    case 'UPDATE_MY_PRICE':
      // 修复：HTTP 出价成功后立即更新 myPrice（不等 WS 广播）
      return { ...state, myPrice: action.payload };

    default:
      return state;
  }
}

// ——————————————————————————————————————————
// Hook 入参
// ——————————————————————————————————————————

interface UseAuctionProps {
  auctionId: string;
  currentUserId: string;
}

// ——————————————————————————————————————————
// 核心 Hook
// ——————————————————————————————————————————

export function useAuction({ auctionId, currentUserId }: UseAuctionProps): UseAuctionReturn & { myPrice: string | null } {
  const [state, dispatch] = useReducer(auctionReducer, INITIAL_STATE);

  // ——————————————————————————————————————
  // Refs（解决 Socket 回调闭包中的 stale closure 问题）
  // Socket 事件监听器在 useEffect 中注册，形成闭包，
  // 直接读取 state 变量会取到注册时的旧值，必须通过 ref 读取最新值
  // ——————————————————————————————————————

  /** 记录上一次的得标者 ID，用于判断"被超越"场景的震动 */
  const prevWinnerIdRef = useRef<string>('');

  /** 当前登录用户 ID（用 ref 存储，避免 currentUserId 变化触发 Socket 重连） */
  const currentUserIdRef = useRef<string>(currentUserId);
  currentUserIdRef.current = currentUserId;

  /** 当前最高出价（用 ref 存储，供 BID_UPDATE 回调计算 isHighValue） */
  const currentPriceRef = useRef<string>(INITIAL_STATE.currentPrice);
  currentPriceRef.current = state.currentPrice;

  /** 当前竞拍 ID（用 ref 存储，供 reconnect 回调读取） */
  const auctionIdRef = useRef<string>(auctionId);
  auctionIdRef.current = auctionId;

  /**
   * 镜像 state 的 ref（与 state 保持同步）
   * 用途：定时器和 Socket 回调闭包中读取最新 state，避免 stale closure 问题
   */
  const stateRef = useRef<AuctionState>(INITIAL_STATE);
  stateRef.current = state; // 每次 render 同步更新

  /**
   * 互斥锁：防止 WinnerModal 被触发两次
   * 无论哪条路径（本地倒计时归零 / 后端 WS 广播）先到达，都只执行一次
   */
  const winnerModalFiredRef = useRef<boolean>(false);

  // ——————————————————————————————————————
  // ⚠️ 重构追加：从 /info 预拉取 minIncrement（文档缺陷 2 防御）
  // 步进器所需的加价幅度，从 GET /api/auctions/:id/info 预拉取后存入 state
  // 不依赖 bid_update 广播（因为广播中缺少 minIncrement 字段）
  // ——————————————————————————————————————

  useEffect(() => {
    let cancelled = false;

    const fetchInfo = async () => {
      try {
        const res = await request.get<{
          code: number;
          data: { minIncrement: string; productName: string; productImage: string };
        }>(`/auctions/${auctionId}/info`);
        const info = res.data.data;
        if (!cancelled && info) {
          const minNum = parseFloat(info.minIncrement);
          if (!isNaN(minNum) && minNum > 0) {
            dispatch({ type: 'SET_MIN_INCREMENT_NUM', payload: minNum });
          }
        }
      } catch {
        // /info 预拉取失败不阻塞主流程，auction_state 中会补充
      }
    };

    fetchInfo();
    return () => { cancelled = true; };
  }, [auctionId]);

  // ——————————————————————————————————————
  // triggerWinnerModal — 夹投锁封装（两条路径共用）
  // ——————————————————————————————————————

  /**
   * 触发落锤庆典 Modal（天选时刻）
   * 互斥锁保证无论哪条路径先到达，均只执行一次。
   * @param overrideWinnerId - 后端广播的权威数据（如果有）
   * @param overrideFinalPrice - 后端广播的权威数据（如果有）
   */
  const triggerWinnerModal = useCallback(
    (overrideWinnerId?: string, overrideFinalPrice?: string) => {
      if (winnerModalFiredRef.current) return; // 已触发，锤子不落两次
      winnerModalFiredRef.current = true;

      // 后端广播的权威数据优先，如果不存在则从本地 state 读取最后一次 bid_update 结果
      dispatch({
        type: 'AUCTION_ENDED',
        payload: {
          winnerId:   overrideWinnerId   ?? stateRef.current.winnerId,
          finalPrice: overrideFinalPrice ?? stateRef.current.currentPrice,
        },
      });
    },
    [], // 无依赖：不依赖 state，通过 stateRef.current 读取最新值
  );

  // ——————————————————————————————————————
  // 路径二：本地倒计时归零检测（主要触发路径）
  // 目的：当后端没有定时任务主动广播 auction_ended 时，前端自己计时补救
  // ——————————————————————————————————————

  useEffect(() => {
    // 只在 active 状态且 endTimeMs 有效时启动
    if (stateRef.current.connectionStatus !== 'active') return;
    if (stateRef.current.endTimeMs <= 0) return;
    // 如果已经触发过就不再启动定时器
    if (winnerModalFiredRef.current) return;

    const checkExpiry = () => {
      // 使用服务端校准时间（与 Countdown 组件逻辑一致）
      const correctedNow = Date.now() - stateRef.current.serverTimeDelta;
      if (correctedNow >= stateRef.current.endTimeMs && stateRef.current.endTimeMs > 0) {
        triggerWinnerModal(); // 互斥锁已内建在 triggerWinnerModal 中
        clearInterval(expiryTimer);
      }
    };

    // 每 200ms 检查一次（比 Countdown 的 100ms 略慢，优先让 UI 倒计时先完成）
    const expiryTimer = setInterval(checkExpiry, 200);
    return () => clearInterval(expiryTimer);
  // endTimeMs 变化时（延时机制触发）重新设置定时器
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.endTimeMs, state.connectionStatus, triggerWinnerModal]);

  // ——————————————————————————————————————
  // Socket 连接（仅在 auctionId 变化时重新建立）
  // ——————————————————————————————————————

  useEffect(() => {
    // 重置为连接中状态（切换竞拍间时清除旧状态）
    dispatch({ type: 'SET_STATUS', payload: 'connecting' });

    // ── Socket URL 动态化（环境变量驱动，支持本地开发 + 公网部署）────────────
    // 本地开发：VITE_WS_URL 为空字符串，socket.io 使用当前页面 origin，
    //           配合 Vite proxy（ws: true）转发到 localhost:3000
    // 公网部署：VITE_WS_URL 填写后端域名（如 https://api.yourdomain.com），
    //           socket.io 内部自动升级为 wss://，无需手动处理
    const WS_URL: string = (import.meta.env['VITE_WS_URL'] as string | undefined) ?? '';

    const socket = io(WS_URL, {
      path: '/socket.io',
      reconnection: true,
      reconnectionAttempts: Infinity,   // 无限重试，永不放弃
      reconnectionDelay: 1000,          // 第一次重连等待 1s
      reconnectionDelayMax: 5000,       // 最长等待 5s（指数退避上限）
      timeout: 10000,                   // 连接超时 10s
      // 优先 WebSocket，回退到 polling（公网防火墙有时会拦截 WS 握手）
      transports: ['websocket', 'polling'],
    });

    // ① 连接成功 → 加入竞拍房间
    socket.on('connect', () => {
      dispatch({ type: 'SET_STATUS', payload: 'joining' });
      socket.emit(SOCKET_EVENTS.JOIN_AUCTION, { auctionId: auctionIdRef.current });
    });

    // ② 加入成功 → 记录服务端时差，切换为活跃状态，立即拉取初始数据
    socket.on(SOCKET_EVENTS.JOINED_SUCCESS, (data: JoinedSuccessPayload) => {
      dispatch({ type: 'SET_TIME_DELTA', payload: Date.now() - data.serverTime });
      dispatch({ type: 'SET_STATUS', payload: 'active' });
      // 立即请求全量竞拍状态（起拍价、结束时间、当前最高价等）
      socket.emit(SOCKET_EVENTS.REQUEST_STATE, { auctionId: auctionIdRef.current });
    });

    // ③ 断线 → 切换为重连中状态，UI 显示重连横条（StatusOverlay）
    socket.on('disconnect', () => {
      dispatch({ type: 'SET_STATUS', payload: 'reconnecting' });
    });

    // ④ 重连成功 → 主动拉取最新状态（PRD 断线重连核心要求）
    // 不依赖 joined_success，因为 reconnect 后不会重新走 join_auction 流程
    socket.on('reconnect', () => {
      socket.emit(SOCKET_EVENTS.REQUEST_STATE, { auctionId: auctionIdRef.current });
    });

    // ⑤ 收到全量状态同步（断线重连后服务端推送）
    socket.on(SOCKET_EVENTS.AUCTION_STATE, (data: AuctionStatePayload) => {
      // 全量覆盖竞拍状态（价格、得标者、结束时间等）
      dispatch({ type: 'SYNC_STATE', payload: data });
      // 同步更新时差（重连后服务端时间可能略有偏移）
      dispatch({ type: 'SET_TIME_DELTA', payload: Date.now() - data.serverTime });
    });

    // ⑥ 收到出价广播 → 震动反馈 + 更新 UI
    socket.on(SOCKET_EVENTS.BID_UPDATE, (data: BidUpdatePayload) => {
      const prevWinnerId = prevWinnerIdRef.current;
      const userId = currentUserIdRef.current;

      // 震动判断必须在 dispatch 之前，使用旧的 prevWinnerId 判断"被超越"场景
      if (data.winnerId === userId) {
        haptics.heavy();    // 自己出价成功且领先：正向强化
      } else if (prevWinnerId === userId) {
        haptics.alert();    // 被超越：之前领先，现在被他人超越，制造紧迫感
      } else {
        haptics.light();    // 其他人的普通出价：轻触提示
      }

      // 延时触发额外震动（叠加在前面的震动之上）
      if (data.isExtended) {
        haptics.extended();
      }

      // 计算是否高额出价（用于 BidFeed 视觉特效）
      // 读取 ref 而非 state（避免 stale closure）
      const prevPriceYuan = parseFloat(currentPriceRef.current);
      const newPriceYuan  = parseFloat(data.currentPrice);
      const isHighValue = prevPriceYuan > 0 && newPriceYuan >= prevPriceYuan * HIGH_VALUE_MULTIPLIER;

      // 同步更新 refs（在 dispatch 之前，确保下一次回调能读到最新值）
      prevWinnerIdRef.current = data.winnerId;
      // 注意：currentPriceRef 通过 state 同步，此处无需手动更新

      dispatch({ type: 'BID_UPDATE', payload: data, isHighValue, currentUserId: userId });
    });

    // ⑦ 竞拍正常结束广播（路径一：后端 WS 广播，权威数据优先）
    socket.on(SOCKET_EVENTS.AUCTION_ENDED, (data: { winnerId: string; finalPrice: string }) => {
      // 用后端权威数据触发（如果路径二已先触发，互斥锁保证广播不会再次弹出）
      triggerWinnerModal(
        data.winnerId   ?? '',
        data.finalPrice ?? '0.00',
      );
    });

    // ⑧ 竞拍被主播取消广播
    socket.on(SOCKET_EVENTS.AUCTION_CANCELLED, () => {
      dispatch({ type: 'SET_STATUS', payload: 'cancelled' });
    });

    // ⑨ 连接错误（服务器不可达，区别于短暂断线）
    socket.on('connect_error', () => {
      dispatch({ type: 'SET_STATUS', payload: 'error' });
    });

    // 清理函数：组件卸载或 auctionId 变化时执行
    // 逐一移除监听器（不用 removeAllListeners，避免影响同一 socket 的其他监听）
    return () => {
      socket.off('connect');
      socket.off('disconnect');
      socket.off('reconnect');
      socket.off(SOCKET_EVENTS.JOINED_SUCCESS);
      socket.off(SOCKET_EVENTS.AUCTION_STATE);
      socket.off(SOCKET_EVENTS.BID_UPDATE);
      socket.off(SOCKET_EVENTS.AUCTION_ENDED);
      socket.off(SOCKET_EVENTS.AUCTION_CANCELLED);
      socket.off('connect_error');
      socket.disconnect();
    };
  }, [auctionId]); // 仅在竞拍 ID 变化时重建连接

  // ——————————————————————————————————————
  // placeBid 方法
  // ——————————————————————————————————————

  const placeBid = useCallback(async (amountYuan: number): Promise<void> => {
    // 幂等防护：防止用户快速重复点击
    if (state.isBidding) return;

    dispatch({ type: 'SET_BIDDING', payload: true });

    try {
      await request.post(`/auctions/${auctionId}/bid`, {
        user_id: String(currentUserIdRef.current),
        bid_amount: String(amountYuan.toFixed(2)),
      });
      // 出价成功：不手动更新 UI，等待 bid_update WS 广播自动触发
      // 这确保了多用户并发时 UI 状态的一致性
      // 修复：HTTP 成功后立即更新 myPrice，作为 WS 广播延迟的保险
      dispatch({ type: 'UPDATE_MY_PRICE', payload: String(amountYuan.toFixed(2)) });
    } catch (err: unknown) {
      // request.ts 拦截器将错误包装为 Error，直接读取 message 即可
      const message = err instanceof Error ? err.message : '出价失败，请重试';
      // 通过自定义 DOM 事件通知 Toast 组件（不引入额外状态管理或库）
      window.dispatchEvent(
        new CustomEvent('auction-toast', { detail: { message, type: 'error' } }),
      );
    } finally {
      // 超时保险：无论成功失败，500ms 后解除按钮 disabled
      // 避免网络问题导致按钮永久 loading
      setTimeout(
        () => dispatch({ type: 'SET_BIDDING', payload: false }),
        BID_BUTTON_RESET_DELAY_MS,
      );
    }
  }, [auctionId, state.isBidding]);

  // ——————————————————————————————————————
  // 返回值（严格匹配 UseAuctionReturn 类型契约 + myPrice 扩展）
  // ——————————————————————————————————————

  const result = {
    connectionStatus: state.connectionStatus,
    currentPrice:     state.currentPrice,
    winnerId:         state.winnerId,
    endTimeMs:        state.endTimeMs,
    bidCount:         state.bidCount,
    minIncrement:     state.minIncrement,
    minIncrementNum:  state.minIncrementNum,
    bidFeed:          state.bidFeed,
    /** 当前用户是否正在领先（winnerId 与 currentUserId 匹配） */
    isLeading:        state.winnerId === currentUserId && state.winnerId !== '',
    serverTimeDelta:  state.serverTimeDelta,
    placeBid,
    isBidding:        state.isBidding,
    productName:      state.productName,
    productImage:     state.productImage,
    // ── 庆典 Modal ──
    finalWinnerId:    state.finalWinnerId,
    finalPrice:       state.finalPrice,
    showWinnerModal:  state.showWinnerModal,
    closeWinnerModal: () => dispatch({ type: 'CLOSE_WINNER_MODAL' }),
    // ── 排行榜 ──
    leaderboard:      state.leaderboard,
    // ── 我的出价（修复） ──
    myPrice:          state.myPrice,
  };

  return result as UseAuctionReturn & { myPrice: string | null };
}
