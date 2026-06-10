// frontend/src/components/WinnerModal.tsx
// ============================================================
// 落锤成交庆典弹窗
// 当前用户中标：三波金色撒花 + 大号庆典文字
// 他人中标：静默淡入 + 落锤图标 + 返回大厅按钮
// 触发源：useAuction 的 AUCTION_ENDED action（唯一触发，不依赖倒计时）
// ============================================================

import { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import confetti from 'canvas-confetti';

// ——————————————————————————————————————————
// Props
// ——————————————————————————————————————————

interface WinnerModalProps {
  isVisible: boolean;           // 控制显隐（由父组件管理）
  isWinner: boolean;            // 当前用户是否中标
  winnerId: string;             // 得标者 ID
  winnerNickname?: string;      // 得标者昵称（可选，优先显示）
  finalPrice: string;           // 最终成交价（元）
  productName: string;          // 商品名称
  onClose: () => void;          // 关闭回调（同时负责将 showWinnerModal 置 false）
}

// ——————————————————————————————————————————
// 撒花工具函数
// ——————————————————————————————————————————

function fireConfetti(): void {
  const fire = (particleRatio: number, opts: confetti.Options) => {
    confetti({
      origin: { y: 0.6 },
      ...opts,
      particleCount: Math.floor(200 * particleRatio),
    });
  };

  // 第一波（0ms）：从中央集中爆开，金色为主
  fire(0.25, {
    spread: 26,
    startVelocity: 55,
    colors: ['#d4a843', '#f5c842', '#fef3c7'],
  });

  // 第二波（150ms）：金色宽散射，加入白色点缀
  setTimeout(() => {
    fire(0.2, {
      spread: 60,
      colors: ['#d4a843', '#ffffff', '#fbbf24'],
    });
  }, 150);

  // 第三波（400ms）：全屏漫射，粒子略小
  setTimeout(() => {
    fire(0.35, {
      spread: 100,
      decay: 0.91,
      scalar: 0.8,
    });
  }, 400);

  // 第四波（700ms）：补充左右两侧
  setTimeout(() => {
    confetti({ origin: { x: 0.1, y: 0.5 }, particleCount: 40, angle: 60, spread: 55, colors: ['#d4a843', '#fbbf24'] });
    confetti({ origin: { x: 0.9, y: 0.5 }, particleCount: 40, angle: 120, spread: 55, colors: ['#d4a843', '#fbbf24'] });
  }, 700);
}

// ——————————————————————————————————————————
// 主组件
// ——————————————————————————————————————————

export function WinnerModal({
  isVisible,
  isWinner,
  winnerId,
  winnerNickname,
  finalPrice,
  productName,
  onClose,
}: WinnerModalProps) {
  const navigate = useNavigate();

  // ── 撒花触发（仅自己中标时） ──
  useEffect(() => {
    if (!isVisible || !isWinner) return;
    fireConfetti();
  }, [isVisible, isWinner]);

  // ── ESC 键关闭 ──
  useEffect(() => {
    if (!isVisible) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isVisible, onClose]);

  // 流拍判断：显示时 winnerId 为空字符串表示无人出价，显示流拍 UI
  const isUnsold = isVisible && winnerId === '';

  return (
    <AnimatePresence>
      {isVisible && (
        /* ── 全屏遮罩 ── */
        <motion.div
          key="winner-modal-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className="fixed inset-0 z-[100] flex items-center justify-center"
          style={{ background: 'rgba(0,0,0,0.92)', backdropFilter: 'blur(12px)' }}
          onClick={(e) => {
            // 点击遮罩背景关闭（仅关闭遮罩层自身时）
            if (e.target === e.currentTarget) onClose();
          }}
        >
          {isUnsold ? (
            /* 流拍：无人出价，显示流拍专属 UI */
            <UnsoldContent onClose={() => { onClose(); navigate('/'); }} />
          ) : isWinner ? (
            <WinnerContent
              finalPrice={finalPrice}
              productName={productName}
              onClose={onClose}
            />
          ) : (
            <LoserContent
              winnerId={winnerId}
              winnerNickname={winnerNickname}
              finalPrice={finalPrice}
              onClose={() => {
                onClose();
                navigate('/');
              }}
            />
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ══════════════════════════════════════════
// 中标视图（自己得标）
// ══════════════════════════════════════════

function WinnerContent({
  finalPrice,
  productName,
  onClose,
}: {
  finalPrice: string;
  productName: string;
  onClose: () => void;
}) {
  return (
    <motion.div
      key="winner-content"
      initial={{ scale: 0.5, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      exit={{ scale: 0.8, opacity: 0 }}
      transition={{ type: 'spring', stiffness: 280, damping: 22 }}
      className="relative mx-4 rounded-3xl p-8 flex flex-col items-center text-center max-w-sm w-full"
      style={{
        background: 'linear-gradient(160deg, rgba(24,24,27,0.98) 0%, rgba(15,10,5,0.98) 100%)',
        border: '1px solid rgba(212,168,67,0.4)',
        boxShadow: '0 0 60px rgba(212,168,67,0.25), 0 0 120px rgba(212,168,67,0.1)',
      }}
      onClick={e => e.stopPropagation()}
    >
      {/* 顶部金色光晕装饰 */}
      <div className="absolute -top-16 left-1/2 -translate-x-1/2 w-32 h-32 rounded-full blur-[60px] pointer-events-none"
        style={{ background: 'rgba(212,168,67,0.3)' }} />

      {/* 大奖杯 */}
      <div className="text-8xl mb-4 relative z-10" style={{ filter: 'drop-shadow(0 0 24px rgba(212,168,67,0.6))' }}>
        🏆
      </div>

      {/* 主标题 */}
      <h2
        className="text-2xl font-bold mb-1"
        style={{
          fontFamily: "'Cinzel', serif",
          background: 'linear-gradient(135deg, #d4a843 0%, #f5c842 50%, #c8962e 100%)',
          WebkitBackgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
        }}
      >
        恭喜您！
      </h2>

      {/* 副标题 */}
      <p className="text-sm mb-6" style={{ color: '#a1a1aa', fontFamily: "'Noto Sans SC'" }}>
        成功拍下「{productName}」
      </p>

      {/* 成交价展示区 */}
      <div
        className="w-full rounded-2xl px-6 py-4 mb-6 text-center"
        style={{
          background: 'rgba(212,168,67,0.08)',
          border: '1px solid rgba(212,168,67,0.3)',
        }}
      >
        <p className="text-xs tracking-[0.3em] mb-1" style={{ color: '#71717a', fontFamily: "'Noto Sans SC'" }}>
          成交价
        </p>
        <p
          className="text-5xl font-bold leading-none"
          style={{
            fontFamily: "'Bebas Neue', sans-serif",
            background: 'linear-gradient(135deg, #d4a843 0%, #f5c842 60%, #c8962e 100%)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            textShadow: 'none',
            filter: 'drop-shadow(0 0 12px rgba(212,168,67,0.5))',
            letterSpacing: '0.03em',
          }}
        >
          ¥{finalPrice}
        </p>
      </div>

      {/* 关闭按钮 */}
      <motion.button
        id="winner-modal-close"
        whileTap={{ scale: 0.97 }}
        onClick={onClose}
        className="w-full py-3 rounded-2xl text-base font-bold transition-all"
        style={{
          background: 'linear-gradient(135deg, #d4a843 0%, #f5c842 50%, #c8962e 100%)',
          color: '#0a0a0f',
          fontFamily: "'Noto Sans SC'",
          boxShadow: '0 4px 20px rgba(212,168,67,0.4)',
        }}
      >
        🎊 太棒了！
      </motion.button>
    </motion.div>
  );
}

// ══════════════════════════════════════════
// 未中标视图（他人得标）
// ══════════════════════════════════════════

function LoserContent({
  winnerId,
  winnerNickname,
  finalPrice,
  onClose,
}: {
  winnerId: string;
  winnerNickname?: string;
  finalPrice: string;
  onClose: () => void;
}) {
  const displayName = winnerNickname ?? winnerId;

  return (
    <motion.div
      key="loser-content"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 10 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="mx-4 rounded-3xl p-8 flex flex-col items-center text-center max-w-sm w-full"
      style={{
        background: 'rgba(24,24,27,0.96)',
        border: '1px solid rgba(63,63,70,0.5)',
        boxShadow: '0 0 40px rgba(0,0,0,0.5)',
      }}
      onClick={e => e.stopPropagation()}
    >
      {/* 落锤图标 */}
      <div className="text-6xl mb-4" style={{ filter: 'grayscale(0.4)' }}>
        🔨
      </div>

      {/* 结束标题 */}
      <h2 className="text-xl font-semibold mb-2" style={{ color: '#a1a1aa', fontFamily: "'Cinzel', serif" }}>
        竞拍结束
      </h2>

      {/* 得标者信息 */}
      <p className="text-sm mb-1" style={{ color: '#71717a', fontFamily: "'Noto Sans SC'" }}>
        得标者：<span style={{ color: '#a1a1aa' }}>{displayName}</span>
      </p>

      {/* 成交价 */}
      <p
        className="text-3xl font-bold mb-6 mt-2"
        style={{ fontFamily: "'Bebas Neue', sans-serif", color: '#71717a', letterSpacing: '0.03em' }}
      >
        ¥{finalPrice}
      </p>

      {/* 返回大厅按钮 */}
      <motion.button
        id="loser-modal-back"
        whileTap={{ scale: 0.97 }}
        onClick={onClose}
        className="w-full py-2.5 rounded-2xl text-sm border transition-all"
        style={{
          background: 'transparent',
          borderColor: 'rgba(63,63,70,0.6)',
          color: '#a1a1aa',
          fontFamily: "'Noto Sans SC'",
        }}
      >
        返回大厅
      </motion.button>
    </motion.div>
  );
}

// ══════════════════════════════════════════
// 流拍视图（无人出价，竞拍以流拍结束）
// ══════════════════════════════════════════

function UnsoldContent({ onClose }: { onClose: () => void }) {
  return (
    <motion.div
      key="unsold-content"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 10 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="mx-4 rounded-3xl p-8 flex flex-col items-center text-center max-w-sm w-full"
      style={{
        background: 'rgba(24,24,27,0.96)',
        border: '1px solid rgba(63,63,70,0.4)',
        boxShadow: '0 0 40px rgba(0,0,0,0.5)',
      }}
      onClick={e => e.stopPropagation()}
    >
      {/* 灰色落锤（流拍专用） */}
      <div className="text-6xl mb-4" style={{ filter: 'grayscale(1) opacity(0.6)' }}>🔨</div>

      {/* 流拍标题 */}
      <h2 className="text-xl font-semibold mb-2" style={{ color: '#71717a', fontFamily: "'Cinzel', serif" }}>
        本场竞拍已结束
      </h2>

      {/* 流拍说明 */}
      <p className="text-sm mb-6" style={{ color: '#52525b', fontFamily: "'Noto Sans SC'" }}>
        暂无人出价，商品流拍
      </p>

      {/* 返回大厅按钮 */}
      <motion.button
        id="unsold-modal-back"
        whileTap={{ scale: 0.97 }}
        onClick={onClose}
        className="w-full py-2.5 rounded-2xl text-sm border transition-all"
        style={{
          background: 'transparent',
          borderColor: 'rgba(63,63,70,0.5)',
          color: '#71717a',
          fontFamily: "'Noto Sans SC'",
        }}
      >
        返回大厅
      </motion.button>
    </motion.div>
  );
}
