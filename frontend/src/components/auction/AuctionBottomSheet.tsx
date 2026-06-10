// 修复：折叠/展开机制 — spring动画滑入 + ChevronDown收起按钮
// src/components/auction/AuctionBottomSheet.tsx
// ============================================================
// 底部弹窗容器 — 竞拍核心交互面板
// 根据 AuctionViewStatus 路由到不同的子视图：
//   BIDDING → CountdownHeader + ProductInfoCard + PriceStepper + ActionBtn
//   ENDING_TRANSITION → 过渡态倒计时
//   WON / LOST → WinnerSheet
//
// isExpanded 由父组件 AuctionRoom 管理，本组件只负责动画和 UI
// ============================================================

import { memo, useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { CountdownHeader } from './CountdownHeader';
import { ProductInfoCard } from './ProductInfoCard';
import { PriceStepper } from './PriceStepper';
import { ActionBtn } from './ActionBtn';
import { WinnerSheet } from './WinnerSheet';
import type { AuctionViewStatus, StepperState } from '../../types';
import { parseYuan } from '../../utils/priceFormat';

// ——————————————————————————————————————————
// 动画常量
// ——————————————————————————————————————————

const SHEET_TRANSITION = { duration: 0.32, ease: [0.4, 0, 0.2, 1] } as const;

const SHEET_SPRING = {
  type: 'spring' as const,
  damping: 30,
  stiffness: 300,
};

// ——————————————————————————————————————————
// Props
// ——————————————————————————————————————————

interface AuctionBottomSheetProps {
  /** 当前竞拍视图状态 */
  viewStatus: AuctionViewStatus;
  // ── BIDDING 相关 ──
  /** 竞拍结束时间戳 */
  endTimeMs: number;
  /** 服务端时差校准 */
  serverTimeDelta: number;
  /** 商品名称 */
  productName: string;
  /** 商品图片 */
  productImage: string;
  /** 当前最高出价 */
  currentPrice: string;
  /** 当前最高出价者 */
  winnerId: string;
  /** 当前用户 ID */
  currentUserId: string;
  /** 最低加价幅度（数字，元） */
  minIncrementNum: number;
  /** 竞拍轮次 */
  bidCount: number;
  /** 是否出价中 */
  isBidding: boolean;
  /** 当前用户是否领先 */
  isMeLeading: boolean;
  /** 当前用户的最高出价（元），没有为 null */
  myBidAmount: number | null;
  /** 出价回调 */
  onBid: (amountYuan: number) => Promise<void>;
  // ── 结束相关 ──
  /** 最终成交价 */
  finalPrice: string;
  /** 最终得标者 ID */
  finalWinnerId: string;
  /** 倒计时归零后的回调（触发 viewStatus → ENDING_TRANSITION） */
  onCountdownExpired: () => void;
  /** ENDING_TRANSITION 结束后返回大厅 */
  onReturnToLobby: () => void;
  /** 支付按钮回调 */
  onPayClick?: () => void;
  // ── 折叠/展开（修复） ──
  /** 父组件控制的展开状态 */
  isExpanded: boolean;
  /** 收起回调（仅 BIDDING 状态有效） */
  onCollapse: () => void;
}

// ——————————————————————————————————————————
// 组件
// ——————————————————————————————————————————

export const AuctionBottomSheet = memo(function AuctionBottomSheet({
  viewStatus,
  endTimeMs,
  serverTimeDelta,
  productName,
  productImage,
  currentPrice,
  winnerId,
  currentUserId,
  minIncrementNum,
  bidCount,
  isBidding,
  isMeLeading,
  myBidAmount,
  onBid,
  finalPrice,
  finalWinnerId,
  onCountdownExpired,
  onReturnToLobby,
  onPayClick,
  isExpanded: _isExpanded,
  onCollapse,
}: AuctionBottomSheetProps) {
  // ── 步进器本地状态 ──
  const currentPriceNum = parseYuan(currentPrice);
  const minBidAmount = bidCount === 0
    ? currentPriceNum
    : currentPriceNum + minIncrementNum;

  const [stepper, setStepper] = useState<StepperState>(() => ({
    targetPrice: minBidAmount,
  }));

  // 锁定 ref：防止同一出价重复提交
  const biddingLockRef = useRef(false);

  // ── 当 currentPrice 变化时，重置步进器目标价 ──
  useEffect(() => {
    const newMin = bidCount === 0
      ? parseYuan(currentPrice)
      : parseYuan(currentPrice) + minIncrementNum;
    setStepper({ targetPrice: Math.max(newMin, stepper.targetPrice) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPrice, minIncrementNum, bidCount]);

  // ── 步进器操作 ──
  const handleIncrement = useCallback(() => {
    setStepper(prev => ({
      targetPrice: Math.round((prev.targetPrice + minIncrementNum) * 100) / 100,
    }));
  }, [minIncrementNum]);

  const handleDecrement = useCallback(() => {
    setStepper(prev => ({
      targetPrice: Math.max(minBidAmount, Math.round((prev.targetPrice - minIncrementNum) * 100) / 100),
    }));
  }, [minIncrementNum, minBidAmount]);

  // ── 出价 ──
  const handleBid = useCallback(async () => {
    if (biddingLockRef.current || isBidding) return;
    biddingLockRef.current = true;
    try {
      await onBid(stepper.targetPrice);
    } finally {
      // onBid 内部有 500ms 解锁，这里做额外安全解锁
      setTimeout(() => { biddingLockRef.current = false; }, 600);
    }
  }, [onBid, stepper.targetPrice, isBidding]);

  // ── 根据 viewStatus 渲染内容 ──
  const renderContent = () => {
    switch (viewStatus) {
      case 'BIDDING':
        return (
          <motion.div
            key="bidding"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={SHEET_TRANSITION}
          >
            <CountdownHeader
              endTimeMs={endTimeMs}
              serverTimeDelta={serverTimeDelta}
              onExpired={onCountdownExpired}
            />

            <ProductInfoCard
              productName={productName}
              productImage={productImage}
              currentPrice={currentPrice}
              winnerId={winnerId}
              currentUserId={currentUserId}
              myBidAmount={myBidAmount}
            />

            <PriceStepper
              targetPrice={stepper.targetPrice}
              minIncrement={minIncrementNum}
              currentPrice={currentPrice}
              isMeLeading={isMeLeading}
              onIncrement={handleIncrement}
              onDecrement={handleDecrement}
            />

            <ActionBtn
              variant={isBidding ? 'LOADING' : 'BID'}
              onClick={handleBid}
            />
          </motion.div>
        );

      case 'ENDING_TRANSITION':
        return <EndingTransition onComplete={onReturnToLobby} />;

      case 'WON':
        return (
          <WinnerSheet
            result="WON"
            finalPrice={finalPrice}
            winnerId={finalWinnerId}
            currentUserId={currentUserId}
            productName={productName}
            bidCount={bidCount}
            onPayClick={onPayClick}
          />
        );

      case 'LOST':
        return (
          <WinnerSheet
            result="LOST"
            finalPrice={finalPrice}
            winnerId={finalWinnerId}
            currentUserId={currentUserId}
            productName={productName}
            bidCount={bidCount}
            onReturnToLobby={onReturnToLobby}
          />
        );

      default:
        return null;
    }
  };

  return (
    <motion.div
      key="auction-bottom-sheet"
      initial={{ y: '100%', opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: '100%', opacity: 0 }}
      transition={SHEET_SPRING}
      className="fixed bottom-0 left-0 right-0 rounded-t-3xl z-30"
      style={{
        background: 'linear-gradient(to bottom, rgba(255,235,240,0.85) 0%, #ffffff 20%)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        minHeight: 320,
        paddingBottom: 'env(safe-area-inset-bottom, 2rem)',
        boxShadow: '0 -4px 24px rgba(0,0,0,0.08)',
      }}
    >
      {/* 拖拽指示条 + 收起按钮 */}
      <div className="flex items-center justify-center pt-2 pb-1 relative">
        <div className="w-10 h-1 rounded-full bg-gray-300" />

        {/* 收起按钮（仅 BIDDING 状态显示） */}
        {viewStatus === 'BIDDING' && (
          <button
            onClick={onCollapse}
            className="absolute right-4 top-1 w-10 h-10 flex items-center justify-center rounded-full hover:bg-gray-100 transition-colors"
            aria-label="收起面板"
          >
            <ChevronDown size={22} className="text-gray-500" />
          </button>
        )}
      </div>

      <AnimatePresence mode="wait">
        {renderContent()}
      </AnimatePresence>
    </motion.div>
  );
});

// ══════════════════════════════════════════
// 过渡态：5s 倒计时
// ══════════════════════════════════════════

function EndingTransition({ onComplete }: { onComplete: () => void }) {
  const [countdown, setCountdown] = useState(5);

  useEffect(() => {
    if (countdown <= 0) {
      onComplete();
      return;
    }
    const timer = setTimeout(() => setCountdown(c => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown, onComplete]);

  return (
    <motion.div
      key="ending-transition"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      transition={SHEET_TRANSITION}
      className="flex flex-col items-center justify-center py-12 px-4"
    >
      {/* 状态提示 */}
      <p
        className="text-base text-[#999999] mb-8 text-center"
        style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
      >
        当前商品竞拍已结束
      </p>

      {/* 倒计时环 */}
      <div className="relative w-20 h-20 mb-6">
        <svg className="w-full h-full -rotate-90" viewBox="0 0 80 80">
          <circle
            cx="40" cy="40" r="34"
            fill="none"
            stroke="#f0f0f0"
            strokeWidth="4"
          />
          <motion.circle
            cx="40" cy="40" r="34"
            fill="none"
            stroke="#FF4B5C"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={`${2 * Math.PI * 34}`}
            animate={{
              strokeDashoffset: `${2 * Math.PI * 34 * (1 - countdown / 5)}`,
            }}
            transition={{ duration: 1, ease: 'linear' }}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span
            className="text-2xl font-bold text-[#FF4B5C]"
            style={{ fontFamily: "'Bebas Neue', sans-serif" }}
          >
            {countdown}
          </span>
        </div>
      </div>

      {/* 按钮 */}
      <ActionBtn
        variant="TRANSITION"
        transitionCountdown={countdown}
      />

      {/* 手动跳转 */}
      <button
        onClick={onComplete}
        className="mt-3 text-xs text-[#999999] underline"
        style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
      >
        跳过等待
      </button>
    </motion.div>
  );
}