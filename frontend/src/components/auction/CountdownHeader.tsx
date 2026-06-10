// src/components/auction/CountdownHeader.tsx
// ============================================================
// 顶部倒计时条 — 竞拍剩余时间展示
// 参考抖音直播竞拍 UI：居中文字 + 橙色时间方块
// ============================================================

import { useState, useEffect, useRef, memo } from 'react';
import { motion } from 'framer-motion';

// ——————————————————————————————————————————
// 常量
// ——————————————————————————————————————————

const TICK_MS = 100;
const URGENT_SEC = 10;

// ——————————————————————————————————————————
// Props
// ——————————————————————————————————————————

interface CountdownHeaderProps {
  /** 竞拍结束绝对时间戳（毫秒） */
  endTimeMs: number;
  /** 服务端时差校准（毫秒） */
  serverTimeDelta: number;
  /** 倒计时归零回调 */
  onExpired?: () => void;
}

// ——————————————————————————————————————————
// 辅助
// ——————————————————————————————————————————

function computeHMS(ms: number): { h: number; m: number; s: number } {
  if (ms <= 0) return { h: 0, m: 0, s: 0 };
  const totalSec = Math.ceil(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return { h, m, s };
}

// ——————————————————————————————————————————
// 组件
// ——————————————————————————————————————————

export const CountdownHeader = memo(function CountdownHeader({
  endTimeMs,
  serverTimeDelta,
  onExpired,
}: CountdownHeaderProps) {
  const [remainingMs, setRemainingMs] = useState(0);
  const expiredRef = useRef(false);
  const onExpiredRef = useRef(onExpired);
  onExpiredRef.current = onExpired;

  useEffect(() => {
    if (endTimeMs <= 0) return;
    expiredRef.current = false;

    const tick = () => {
      const correctedNow = Date.now() - serverTimeDelta;
      const remaining = Math.max(0, endTimeMs - correctedNow);
      setRemainingMs(remaining);

      if (remaining <= 0 && !expiredRef.current) {
        expiredRef.current = true;
        onExpiredRef.current?.();
      }
    };

    tick();
    const timer = setInterval(tick, TICK_MS);
    return () => clearInterval(timer);
  }, [endTimeMs, serverTimeDelta]);

  const { h, m, s } = computeHMS(remainingMs);
  const isUrgent = remainingMs > 0 && remainingMs <= URGENT_SEC * 1000;
  const isExpired = remainingMs <= 0 && endTimeMs > 0;

  const pad = (n: number) => String(n).padStart(2, '0');

  // 时间块通用样式
  const blockBase =
    'bg-[#F5A623] text-white font-bold text-lg rounded-lg px-3 py-1 min-w-[2.5rem] text-center';
  const blockUrgent =
    'bg-[#ef4444] text-white font-bold text-lg rounded-lg px-3 py-1 min-w-[2.5rem] text-center';

  const TimeBlock = ({ value, urgent }: { value: string; urgent: boolean }) => (
    <motion.span
      className={urgent ? blockUrgent : blockBase}
      animate={urgent ? { scale: [1, 1.08, 1] } : {}}
      transition={urgent ? { repeat: Infinity, duration: 0.7, ease: 'easeInOut' } : {}}
      style={{ fontFamily: "'Bebas Neue', sans-serif", display: 'inline-block' }}
    >
      {value}
    </motion.span>
  );

  const Separator = ({ urgent }: { urgent: boolean }) => (
    <span
      className="font-bold text-lg mx-0.5"
      style={{ color: urgent ? '#ef4444' : '#F5A623', fontFamily: "'Bebas Neue', sans-serif" }}
    >
      :
    </span>
  );

  return (
    <div className="bg-white border-b border-gray-100 py-3 px-4">
      {/* 提示文字 */}
      <p
        className="text-center text-xs text-[#999999] mb-2 tracking-wider"
        style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
      >
        —— 距竞拍结束仅剩 ——
      </p>

      {/* 时间块 */}
      <div className="flex items-center justify-center gap-0">
        {isExpired ? (
          <span
            className="text-lg font-bold text-[#999999]"
            style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
          >
            已结束
          </span>
        ) : (
          <>
            <TimeBlock value={pad(h)} urgent={isUrgent} />
            <Separator urgent={isUrgent} />
            <TimeBlock value={pad(m)} urgent={isUrgent} />
            <Separator urgent={isUrgent} />
            <TimeBlock value={pad(s)} urgent={isUrgent} />
          </>
        )}
      </div>

      {/* 紧急提示 */}
      {isUrgent && (
        <motion.p
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center text-xs text-[#ef4444] mt-1"
          style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
        >
          ⚡ 即将结束
        </motion.p>
      )}
    </div>
  );
});