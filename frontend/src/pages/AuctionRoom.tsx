// src/pages/AuctionRoom.tsx
// ============================================================
// C 端竞拍房间主页面 — 抖音电商直播竞拍场景 1:1 复刻
//
// ⚠️ 重构说明：本文件为彻底重写，替换旧版暗色主题 UI。
//   旧版组件（BidControls/PriceOdometer/Countdown/WinnerModal/StatusOverlay/BidFeed）
//   保留在文件系统中但不再被此页面引用。
//   新版使用 components/auction/ 和 components/live/ 下的组件。
//
// ⚠️ 冲突提示：
//   - 旧版 WinnerModal 被 AuctionBottomSheet + WinnerSheet 替代
//   - 旧版 BidControls 被 PriceStepper + ActionBtn 替代
//   - 旧版 StatusOverlay 光效被移除（抖音风格不需要全屏光晕）
//   - sessionStorage 用户身份机制保留不变
//
// 修复：isExpanded 折叠/展开机制 + Mini Card + generateUserId + myPrice 集成
// ============================================================

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';

import { useAuction } from '../hooks/useAuction';
import { LiveBackground } from '../components/live/LiveBackground';
import { LiveHeader } from '../components/live/LiveHeader';
import { DanmuFeed } from '../components/live/DanmuFeed';
import { InteractionBar } from '../components/live/InteractionBar';
import { LeaderboardPanel } from '../components/live/LeaderboardPanel';
import { AuctionBottomSheet } from '../components/auction/AuctionBottomSheet';
import { parseYuan, generateUserId } from '../utils/priceFormat';
import type { AuctionViewStatus, ToastItem } from '../types';

// ——————————————————————————————————————————
// 常量
// ——————————————————————————————————————————

const TOAST_DURATION_MS = 2500;

const TOAST_INITIAL = { y: 60, opacity: 0, scale: 0.9 };
const TOAST_ANIMATE = { y: 0, opacity: 1, scale: 1 };
const TOAST_EXIT = { y: 60, opacity: 0, scale: 0.9 };
const TOAST_TRANSITION = { duration: 0.28, ease: [0.4, 0, 0.2, 1] } as const;

// ——————————————————————————————————————————
// 主组件
// ——————————————————————————————————————————

export default function AuctionRoom() {
  // ── 路由参数 ──
  const { id: auctionId = '1' } = useParams<{ id: string }>();
  const navigate = useNavigate();

  // ── sessionStorage 用户身份（修复：使用 generateUserId 生成「用户_XXXX」格式） ──
  const [currentUser] = useState<{ id: string }>(() => {
    try {
      const stored = sessionStorage.getItem('auction_user');
      if (stored) return JSON.parse(stored) as { id: string };
    } catch { /* ignore */ }
    const newUser = { id: generateUserId() };
    sessionStorage.setItem('auction_user', JSON.stringify(newUser));
    return newUser;
  });

  const auction = useAuction({ auctionId, currentUserId: currentUser.id });
  const {
    connectionStatus,
    currentPrice,
    winnerId,
    endTimeMs,
    bidCount,
    minIncrementNum,
    serverTimeDelta,
    placeBid,
    isBidding,
    productName,
    productImage,
    finalWinnerId,
    finalPrice,
    showWinnerModal,
    leaderboard,
    myPrice,
  } = auction;

  // ── 竞拍视图状态机 ──
  const [viewStatus, setViewStatus] = useState<AuctionViewStatus>('BIDDING');

  // ── 折叠/展开状态（修复：AuctionRoom 层管理） ──
  const [isExpanded, setIsExpanded] = useState(true);

  // ── 我的出价（从 Hook myPrice 派生） ──
  const myBidAmount: number | null = myPrice ? parseYuan(myPrice) : null;

  // ── 强制展开逻辑 ──
  useEffect(() => {
    if (['ENDING_TRANSITION', 'WON', 'LOST'].includes(viewStatus)) {
      setIsExpanded(true);
    }
  }, [viewStatus]);

  // ── 视图状态转换逻辑 ──

  // 连接状态变化时重置
  useEffect(() => {
    if (connectionStatus === 'active') {
      setViewStatus('BIDDING');
      setIsExpanded(true);
    }
  }, [connectionStatus]);

  // 竞拍结束条件：countdown 归零 或 收到 auction_ended
  const countdownExpiredRef = useRef(false);

  const handleCountdownExpired = useCallback(() => {
    if (countdownExpiredRef.current) return;
    countdownExpiredRef.current = true;

    if (viewStatus === 'BIDDING') {
      setViewStatus('ENDING_TRANSITION');
    }
  }, [viewStatus]);

  // 当 showWinnerModal 被 useAuction 的内部逻辑触发时（WS auction_ended 或本地定时器），
  // 跳过 ENDING_TRANSITION 直接进入结果态
  useEffect(() => {
    if (showWinnerModal && viewStatus === 'BIDDING') {
      countdownExpiredRef.current = true;

      // 直接进入结果态（数据已就绪）
      if (finalWinnerId === currentUser.id) {
        setViewStatus('WON');
      } else {
        setViewStatus('LOST');
      }
    }
  }, [showWinnerModal, viewStatus, finalWinnerId, currentUser.id]);

  // ENDING_TRANSITION 结束后的处理
  const handleReturnToLobby = useCallback(() => {
    // 判断最终结果
    if (finalWinnerId === currentUser.id && finalWinnerId !== '') {
      setViewStatus('WON');
    } else if (finalWinnerId) {
      setViewStatus('LOST');
    } else {
      // 流拍或没有 winnerId，用本地 state
      if (winnerId === currentUser.id && winnerId !== '') {
        setViewStatus('WON');
      } else {
        setViewStatus('LOST');
      }
    }
  }, [finalWinnerId, currentUser.id, winnerId]);

  // ── 支付按钮 ──
  const handlePayClick = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent('auction-toast', {
        detail: { message: '支付功能开发中，敬请期待', type: 'info' },
      }),
    );
  }, []);

  // ── Toast 通知系统 ──
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  useEffect(() => {
    const handler = (e: Event) => {
      const { message, type } = (e as CustomEvent<{ message: string; type: ToastItem['type'] }>).detail;
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts(prev => [...prev, { id, message, type }]);
      setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), TOAST_DURATION_MS);
    };
    window.addEventListener('auction-toast', handler);
    return () => window.removeEventListener('auction-toast', handler);
  }, []);

  // ── 计算 derivations ──
  const isMeLeading = winnerId === currentUser.id && winnerId !== '';
  const isConnecting = connectionStatus === 'idle' || connectionStatus === 'connecting' || connectionStatus === 'joining';
  const isError = connectionStatus === 'error';
  const isReconnecting = connectionStatus === 'reconnecting';
  const showSheet = isExpanded || viewStatus !== 'BIDDING';
  const showMiniCard = !isExpanded && viewStatus === 'BIDDING';

  // ── 渲染 ──
  return (
    <div className="min-h-screen bg-black flex items-center justify-center">
      {/* ── 手机模拟器框架 ── */}
      <div
        className={[
          'w-full max-w-[480px] mx-auto',
          'min-h-screen sm:min-h-0 sm:h-[844px]',
          'relative overflow-hidden',
          'sm:rounded-[2.5rem]',
          'sm:shadow-[0_0_80px_rgba(255,75,92,0.15)]',
          'sm:border sm:border-white/10',
        ].join(' ')}
        style={{ background: '#000' }}
      >
        {/* ═══ 视频背景层 ═══ */}
        <LiveBackground />

        {/* ═══ 连接状态蒙层 ═══ */}
        {isConnecting && <ConnectingOverlay />}
        {isError && <ErrorOverlay />}
        {isReconnecting && <ReconnectingBar />}

        {/* ═══ 直播间 UI 层 ═══ */}
        {!isConnecting && !isError && (
          <>
            {/* 顶部主播信息 */}
            <LiveHeader />

            {/* 左侧排行榜（仅 BIDDING 时显示） */}
            {viewStatus === 'BIDDING' && (
              <LeaderboardPanel
                items={leaderboard}
                currentUserId={currentUser.id}
              />
            )}

            {/* 左下角：古玩榜标签 + 弹幕 */}
            <div className="absolute left-3 bottom-36 z-20">
              <div className="mb-2 flex items-center gap-1.5">
                <span
                  className="text-white/80 text-[11px] bg-black/30 backdrop-blur-sm rounded-full px-2.5 py-0.5"
                  style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
                >
                  🏺 古玩榜第8名
                </span>
                <span
                  className="text-white/60 text-[10px]"
                  style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
                >
                  更多直播 &gt;
                </span>
              </div>

              {/* 弹幕区 */}
              <DanmuFeed paused={viewStatus !== 'BIDDING'} />
            </div>

            {/* 右下角：即将开拍小卡片 */}
            <div className="absolute right-3 bottom-44 z-20">
              <div className="bg-white/90 rounded-xl p-2 w-24 backdrop-blur-sm">
                <div className="w-10 h-10 rounded-lg bg-gray-200 mx-auto mb-1 flex items-center justify-center">
                  <span className="text-gray-400 text-[10px]">📷</span>
                </div>
                <p
                  className="text-[#FF4B5C] text-xs font-bold text-center"
                  style={{ fontFamily: "'Bebas Neue', sans-serif" }}
                >
                  ¥700
                </p>
                <button
                  onClick={() => window.dispatchEvent(
                    new CustomEvent('auction-toast', {
                      detail: { message: '即将开拍功能开发中', type: 'info' },
                    }),
                  )}
                  className="w-full text-[10px] text-[#FF4B5C] rounded-full border border-[#FF4B5C] py-0.5 mt-1 text-center hover:bg-[#FFF0F0] transition-colors"
                  style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
                >
                  去看看
                </button>
              </div>
            </div>

            {/* 右侧互动栏 */}
            <InteractionBar hideInput={!isExpanded} />

            {/* ═══ Mini Card（收起态） ═══ */}
            <AnimatePresence>
              {showMiniCard && (
                <motion.div
                  key="mini-card"
                  initial={{ opacity: 0, y: 20, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 20, scale: 0.95 }}
                  transition={{ duration: 0.25, ease: 'easeOut' }}
                  className="fixed right-4 bottom-6 z-40 pointer-events-auto"
                >
                  <div className="bg-white/90 backdrop-blur-md shadow-xl rounded-2xl p-2 flex items-center gap-2"
                    style={{ width: 168, height: 72 }}
                  >
                    {/* 商品图 */}
                    <div className="w-10 h-10 rounded-lg overflow-hidden flex-shrink-0 bg-gray-100">
                      {productImage ? (
                        <img
                          src={productImage}
                          alt={productName}
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                          }}
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-gray-400 text-[10px]">
                          📦
                        </div>
                      )}
                    </div>

                    {/* 中间：价格 + 出价人数 */}
                    <div className="flex-1 min-w-0">
                      <p
                        className="text-sm font-bold text-[#222] truncate"
                        style={{ fontFamily: "'Bebas Neue', sans-serif", letterSpacing: '0.02em' }}
                      >
                        ¥{currentPrice || '0.00'}
                      </p>
                      <p
                        className="text-[10px] text-[#999]"
                        style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
                      >
                        {bidCount}人出价
                      </p>
                    </div>

                    {/* 参与竞拍按钮 */}
                    <button
                      onClick={() => setIsExpanded(true)}
                      className="flex-shrink-0 text-white text-[11px] font-bold rounded-full px-2 py-1.5"
                      style={{
                        background: 'linear-gradient(to right, #FF4B5C, #FF2A3A)',
                        fontFamily: "'Noto Sans SC', sans-serif",
                      }}
                    >
                      参与竞拍
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* ═══ 展开态遮罩（仅 BIDDING 状态下可点按收起） ═══ */}
            <AnimatePresence>
              {isExpanded && viewStatus === 'BIDDING' && (
                <motion.div
                  key="sheet-backdrop"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="absolute inset-0 z-25 bg-black/20"
                  onClick={() => setIsExpanded(false)}
                />
              )}
            </AnimatePresence>

            {/* ═══ 底部竞拍面板（展开态） ═══ */}
            {showSheet && (
              <AuctionBottomSheet
                viewStatus={viewStatus}
                endTimeMs={endTimeMs}
                serverTimeDelta={serverTimeDelta}
                productName={productName}
                productImage={productImage}
                currentPrice={currentPrice}
                winnerId={winnerId}
                currentUserId={currentUser.id}
                minIncrementNum={minIncrementNum}
                bidCount={bidCount}
                isBidding={isBidding}
                isMeLeading={isMeLeading}
                myBidAmount={myBidAmount}
                onBid={placeBid}
                finalPrice={finalPrice || currentPrice}
                finalWinnerId={finalWinnerId || winnerId}
                onCountdownExpired={handleCountdownExpired}
                onReturnToLobby={handleReturnToLobby}
                onPayClick={handlePayClick}
                isExpanded={isExpanded}
                onCollapse={() => setIsExpanded(false)}
              />
            )}
          </>
        )}
      </div>

      {/* ═══ Toast 通知系统 ═══ */}
      <div className="fixed bottom-32 left-1/2 -translate-x-1/2 z-[9999] flex flex-col items-center gap-2 pointer-events-none">
        <AnimatePresence>
          {toasts.map(toast => (
            <motion.div
              key={toast.id}
              initial={TOAST_INITIAL}
              animate={TOAST_ANIMATE}
              exit={TOAST_EXIT}
              transition={TOAST_TRANSITION}
              style={{
                padding: '0.7rem 1.35rem',
                borderRadius: '9999px',
                fontFamily: "'Noto Sans SC', sans-serif",
                fontSize: '0.85rem',
                fontWeight: 500,
                whiteSpace: 'nowrap',
                maxWidth: '85vw',
                textAlign: 'center',
                background:
                  toast.type === 'error' ? 'rgba(232,64,64,0.93)' :
                    toast.type === 'success' ? 'rgba(255,75,92,0.93)' :
                      'rgba(26,26,38,0.95)',
                color: '#fff',
                border: `1px solid ${
                  toast.type === 'error' ? 'rgba(232,64,64,0.5)' :
                    toast.type === 'success' ? 'rgba(255,75,92,0.5)' :
                      'rgba(255,255,255,0.15)'
                }`,
                boxShadow:
                  toast.type === 'error' ? '0 4px 24px rgba(232,64,64,0.45)' :
                    toast.type === 'success' ? '0 4px 24px rgba(255,75,92,0.45)' :
                      '0 4px 20px rgba(0,0,0,0.5)',
              }}
            >
              {toast.message}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════
// 连接中加载态
// ══════════════════════════════════════════

function ConnectingOverlay() {
  return (
    <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm">
      <div
        className="w-8 h-8 border-2 border-white/30 border-t-white rounded-full mb-3"
        style={{ animation: 'spin 0.9s linear infinite' }}
      />
      <p
        className="text-sm text-white/70"
        style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
      >
        连接竞拍服务器中...
      </p>
    </div>
  );
}

// ══════════════════════════════════════════
// 连接错误态
// ══════════════════════════════════════════

function ErrorOverlay() {
  return (
    <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/70 backdrop-blur-sm px-6">
      <p
        className="text-sm text-center text-[#FF4B5C] mb-3"
        style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
      >
        😞 无法连接到竞拍服务器
        <br />
        <span className="text-xs text-white/50">请检查网络后重试</span>
      </p>
      <button
        onClick={() => window.location.reload()}
        className="px-6 py-2 rounded-full text-sm border border-white/20 text-white/70 transition-colors hover:bg-white/10"
        style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
      >
        刷新页面
      </button>
    </div>
  );
}

// ══════════════════════════════════════════
// 重连横条
// ══════════════════════════════════════════

function ReconnectingBar() {
  return (
    <motion.div
      initial={{ y: -36 }}
      animate={{ y: 0 }}
      exit={{ y: -36 }}
      className="absolute top-0 left-0 right-0 z-50 h-9 bg-[#FF6B35] flex items-center justify-center"
    >
      <span
        className="text-white text-xs font-medium"
        style={{ fontFamily: "'Noto Sans SC', sans-serif", letterSpacing: '0.05em' }}
      >
        ⚡ 连接中断，正在重连...
      </span>
    </motion.div>
  );
}