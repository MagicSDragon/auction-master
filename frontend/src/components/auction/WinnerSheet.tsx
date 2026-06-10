// 修复：useNavigate替代回调 + maskUserId统一脱敏
// src/components/auction/WinnerSheet.tsx
// ============================================================
// 获胜/结束弹窗内容 — 替换 AuctionBottomSheet 内部内容
// 包含 WON（中标）和 LOST（未中标）两种视图
// ============================================================

import { memo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import { ActionBtn } from './ActionBtn';
import { maskUserId } from '../../utils/priceFormat';

// ——————————————————————————————————————————
// 撒花工具
// ——————————————————————————————————————————

function fireConfetti() {
  const fire = (ratio: number, opts: confetti.Options) => {
    confetti({
      origin: { y: 0.6 },
      ...opts,
      particleCount: Math.floor(200 * ratio),
    });
  };

  fire(0.25, { spread: 26, startVelocity: 55, colors: ['#FF4B5C', '#FF6B35', '#FFE6E8'] });
  setTimeout(() => fire(0.2, { spread: 60, colors: ['#FF4B5C', '#ffffff', '#FF6B35'] }), 150);
  setTimeout(() => fire(0.35, { spread: 100, decay: 0.91, scalar: 0.8 }), 400);
  setTimeout(() => {
    confetti({ origin: { x: 0.1, y: 0.5 }, particleCount: 40, angle: 60, spread: 55, colors: ['#FF4B5C', '#FF6B35'] });
    confetti({ origin: { x: 0.9, y: 0.5 }, particleCount: 40, angle: 120, spread: 55, colors: ['#FF4B5C', '#FF6B35'] });
  }, 700);
}

// ——————————————————————————————————————————
// Props
// ——————————————————————————————————————————

interface WinnerSheetProps {
  /** 'WON' | 'LOST' */
  result: 'WON' | 'LOST';
  /** 最终成交价 */
  finalPrice: string;
  /** 得标者 ID */
  winnerId: string;
  /** 当前用户 ID */
  currentUserId: string;
  /** 商品名称 */
  productName: string;
  /** 竞拍轮次 */
  bidCount: number;
  /** 支付倒计时（Mock，从 20:00 开始） */
  payCountdown?: string;
  /** 确认地址并支付 点击（WON 状态） */
  onPayClick?: () => void;
  /** 返回大厅（LOST 状态，可选；不传则使用 navigate('/')） */
  onReturnToLobby?: () => void;
}

// ——————————————————————————————————————————
// 组件
// ——————————————————————————————————————————

export const WinnerSheet = memo(function WinnerSheet({
  result,
  finalPrice,
  winnerId,
  currentUserId,
  productName,
  bidCount,
  payCountdown = '20:00',
  onPayClick,
  onReturnToLobby: _onReturnToLobby,
}: WinnerSheetProps) {
  const navigate = useNavigate();

  // ── 撒花（仅中标时） ──
  useEffect(() => {
    if (result === 'WON') {
      fireConfetti();
    }
  }, [result]);

  return (
    <motion.div
      key={`winner-sheet-${result}`}
      initial={{ opacity: 0, y: 30 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      transition={{ duration: 0.35, ease: [0.4, 0, 0.2, 1] }}
      className="flex flex-col"
    >
      {result === 'WON' ? (
        <WonContent
          finalPrice={finalPrice}
          productName={productName}
          payCountdown={payCountdown}
          onPayClick={onPayClick}
        />
      ) : (
        <LostContent
          finalPrice={finalPrice}
          winnerId={winnerId}
          currentUserId={currentUserId}
          bidCount={bidCount}
          onGoHome={() => navigate('/')}
        />
      )}
    </motion.div>
  );
});

// ══════════════════════════════════════════
// 中标视图
// ══════════════════════════════════════════

function WonContent({
  finalPrice,
  productName,
  payCountdown,
  onPayClick,
}: {
  finalPrice: string;
  productName: string;
  payCountdown: string;
  onPayClick?: () => void;
}) {
  return (
    <div className="flex flex-col items-center px-4 pb-8">
      {/* ── 顶部艺术字 ── */}
      <div className="text-center mb-6 pt-4">
        <h2
          className="text-2xl font-bold mb-1"
          style={{
            fontFamily: "'Cinzel', serif",
            background: 'linear-gradient(135deg, #FF4B5C 0%, #FF6B35 100%)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            letterSpacing: '0.15em',
          }}
        >
          恭喜竞拍成功
        </h2>
        <div className="w-16 h-0.5 mx-auto rounded-full bg-gradient-to-r from-[#FF4B5C] to-[#FF6B35]" />
      </div>

      {/* ── 用户头像 ── */}
      <div className="relative mb-4">
        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#FF4B5C] to-[#FF6B35] flex items-center justify-center text-white text-lg">
          👑
        </div>
        <span
          className="absolute -top-1 -right-4 text-[10px] bg-[#FF4B5C] text-white rounded-full px-1.5 py-0.5"
          style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
        >
          豪气冲天
        </span>
      </div>

      {/* ── 商品摘要 ── */}
      <div className="flex items-center gap-3 w-full bg-gray-50 rounded-xl p-3 mb-4">
        <div className="w-12 h-12 rounded-lg bg-gray-200 flex items-center justify-center text-gray-400 text-xs">
          📦
        </div>
        <div className="flex-1 min-w-0">
          <p
            className="text-sm font-medium text-[#222222] truncate"
            style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
          >
            {productName}
          </p>
          <p
            className="text-2xl font-bold text-[#FF4B5C]"
            style={{ fontFamily: "'Bebas Neue', sans-serif", letterSpacing: '0.03em' }}
          >
            ¥{finalPrice}
          </p>
        </div>
      </div>

      {/* ── 保证金信息 ── */}
      <div className="w-full flex justify-between items-center border-t border-b border-gray-100 py-2 mb-4 text-xs text-[#999999]"
        style={{ fontFamily: "'Noto Sans SC', sans-serif" }}>
        <span>保证金</span>
        <span>拍品付款后退回</span>
      </div>

      {/* ── 支付按钮 ── */}
      <div className="w-full">
        <ActionBtn
          variant="WON"
          label="确认地址并支付"
          onClick={onPayClick}
        />
        {/* Mock 支付倒计时 */}
        <p
          className="text-xs text-[#999999] text-center mt-2"
          style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
        >
          距购买失效还剩 {payCountdown}
        </p>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════
// 未中标视图
// ══════════════════════════════════════════

function LostContent({
  finalPrice,
  winnerId,
  currentUserId,
  bidCount,
  onGoHome,
}: {
  finalPrice: string;
  winnerId: string;
  currentUserId: string;
  bidCount: number;
  onGoHome: () => void;
}) {
  // 修复：统一使用 maskUserId 脱敏
  const displayWinner = winnerId === currentUserId ? '我' : maskUserId(winnerId);

  return (
    <div className="flex flex-col items-center px-4 pb-8">
      {/* ── 顶部艺术字 ── */}
      <div className="text-center mb-6 pt-4">
        <h2
          className="text-xl font-bold text-[#222222] mb-1"
          style={{ fontFamily: "'Cinzel', serif" }}
        >
          落槌定音
        </h2>
        <h3
          className="text-2xl font-bold"
          style={{
            fontFamily: "'Cinzel', serif",
            background: 'linear-gradient(135deg, #FF4B5C 0%, #FF6B35 100%)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            letterSpacing: '0.1em',
          }}
        >
          恭喜成交!!
        </h3>
      </div>

      {/* ── 得标者信息 ── */}
      <div className="flex flex-col items-center mb-4">
        <div className="w-10 h-10 rounded-full bg-gray-200 flex items-center justify-center mb-2">
          <span className="text-gray-400 text-sm">?</span>
        </div>
        <p
          className="text-sm font-medium text-[#222222]"
          style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
        >
          {displayWinner}
        </p>
        <p
          className="text-xs text-[#999999] mt-0.5"
          style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
        >
          经过{bidCount}轮的激烈竞拍成功拍下
        </p>
      </div>

      {/* ── 成交价展示 ── */}
      <div className="text-center mb-6">
        <p
          className="text-4xl font-bold text-[#FF4B5C]"
          style={{ fontFamily: "'Bebas Neue', sans-serif", letterSpacing: '0.03em' }}
        >
          ¥{finalPrice}
        </p>
        <p
          className="text-xs text-[#999999] mt-1"
          style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
        >
          最终成交价
        </p>
      </div>

      {/* ── 返回按钮（修复：直接 navigate('/') + z-10/pointer-events-auto 防遮挡） ── */}
      <button
        onClick={onGoHome}
        className="relative z-10 pointer-events-auto cursor-pointer w-full h-12 rounded-full border border-gray-200 text-gray-500 font-medium text-sm transition-colors hover:bg-gray-50 active:bg-gray-100"
        style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
      >
        返回大厅
      </button>
    </div>
  );
}