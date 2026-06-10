// src/components/Countdown.tsx
// ============================================================
// 服务端校准倒计时组件
// 核心：使用服务端时差修正本地时钟偏差，防止倒计时不准
// ============================================================
// 修复（Bug Fix）：getRemainingMs 移入 useEffect 内部，
//   避免 serverTimeDelta 变化时 setInterval 回调读到 stale 闭包值
// ============================================================

import { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';

// ——————————————————————————————————————————
// 动画常量（不允许在 JSX 中写魔法数字）
// ——————————————————————————————————————————

/** 每 100ms 刷新一次，保证最后 10 秒变化足够流畅 */
const TICK_INTERVAL_MS = 100;

/** ≤ 此值触发脉冲动画 + 危险红色 */
const URGENT_THRESHOLD_MS = 10_000;   // 10s

/** ≤ 此值切换为金色预警 */
const WARNING_THRESHOLD_MS = 30_000;  // 30s

/** 最后 10 秒脉冲动画参数 */
const PULSE_ANIMATE = { scale: [1, 1.06, 1] } as const;
const PULSE_TRANSITION = {
  repeat: Infinity,
  duration: 0.8,
  ease: 'easeInOut',
} as const;

// ——————————————————————————————————————————
// 辅助：格式化剩余毫秒为显示字符串
// ——————————————————————————————————————————

function formatRemaining(ms: number): string {
  if (ms <= 0) return '已结束';
  const totalSec = Math.ceil(ms / 1000);
  if (totalSec >= 60) {
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return String(totalSec);
}

// ——————————————————————————————————————————
// Props
// ——————————————————————————————————————————

interface CountdownProps {
  /** 竞拍结束绝对时间戳（毫秒） */
  endTimeMs: number;
  /**
   * 服务端与本地的时差（来自 useAuction）
   * serverTimeDelta = 本地 Date.now() - 服务端 serverTime
   * 校准公式：correctedNow = Date.now() - serverTimeDelta
   */
  serverTimeDelta: number;
  /** 倒计时归零时的回调（只触发一次） */
  onExpired?: () => void;
}

// ——————————————————————————————————————————
// 组件
// ——————————————————————————————————————————

export function Countdown({ endTimeMs, serverTimeDelta, onExpired }: CountdownProps) {
  const [remainingMs, setRemainingMs] = useState<number>(0);

  /** 防止 onExpired 重复触发（归零后定时器已清除，此处作双重保险） */
  const expiredFiredRef = useRef(false);

  /** 用 ref 持有 onExpired，避免把函数加入 useEffect deps（防止不必要的 interval 重建） */
  const onExpiredRef = useRef(onExpired);
  useEffect(() => { onExpiredRef.current = onExpired; }, [onExpired]);

  useEffect(() => {
    // ⚠️ getRemainingMs 定义在 effect 内部，确保始终读取最新的 endTimeMs / serverTimeDelta
    // 若定义在外部，setInterval 回调会捕获 stale 闭包，导致延时后的新 endTimeMs 不生效
    const getRemainingMs = () => {
      if (endTimeMs === 0) return 0;
      // 用 serverTimeDelta 修正本地时钟偏差
      // correctedNow ≈ 当前服务端时间，防止客户端时钟偏快/偏慢影响倒计时精度
      const correctedNow = Date.now() - serverTimeDelta;
      return Math.max(0, endTimeMs - correctedNow);
    };

    // endTimeMs 变化（如竞拍延时触发），重置过期标记，立即重新计算
    expiredFiredRef.current = false;

    // 立即计算一次，防止组件挂载时显示上一帧的旧值
    setRemainingMs(getRemainingMs());

    // 每 100ms 更新一次（保证最后 10 秒足够流畅，不卡顿）
    const timer = setInterval(() => {
      const remaining = getRemainingMs();
      setRemainingMs(remaining);

      // 归零处理：触发回调并立即清除定时器（不再做无意义的 tick）
      if (remaining <= 0) {
        clearInterval(timer);
        if (!expiredFiredRef.current) {
          expiredFiredRef.current = true;
          onExpiredRef.current?.();
        }
      }
    }, TICK_INTERVAL_MS);

    // cleanup：组件卸载或 endTimeMs/serverTimeDelta 变化时清除旧定时器
    return () => clearInterval(timer);
  }, [endTimeMs, serverTimeDelta]); // endTimeMs 必须在依赖数组中：竞拍延时时会更新，定时器必须重启

  // ——————————————————————————————————————
  // 视觉分级
  // ——————————————————————————————————————

  const isExpired = remainingMs === 0 && endTimeMs !== 0;
  const isUrgent  = !isExpired && remainingMs > 0 && remainingMs <= URGENT_THRESHOLD_MS;
  const isWarning = !isExpired && !isUrgent && remainingMs <= WARNING_THRESHOLD_MS;

  const color = isExpired
    ? 'var(--text-muted)'
    : isUrgent
    ? 'var(--danger-primary)'
    : isWarning
    ? 'var(--gold-primary)'
    : 'var(--text-secondary)';

  // 剩余 < 60s 时字号放大；最后 10s 再放大 1.15x
  const baseFontSize  = remainingMs > 0 && remainingMs < 60_000 ? 64 : 48;
  const finalFontSize = isUrgent ? Math.round(baseFontSize * 1.15) : baseFontSize;

  const displayText = endTimeMs === 0 ? '--:--' : formatRemaining(remainingMs);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
      {/* 标签 */}
      <span
        style={{
          fontSize: '0.65rem',
          fontFamily: "'Noto Sans SC', sans-serif",
          color: 'var(--text-muted)',
          letterSpacing: '0.2em',
          textTransform: 'uppercase',
        }}
      >
        倒计时
      </span>

      {/* 数字（最后 10 秒脉冲动画） */}
      {isUrgent ? (
        <motion.div
          animate={PULSE_ANIMATE}
          transition={PULSE_TRANSITION}
          style={{
            fontFamily: "'Bebas Neue', sans-serif",
            fontSize: finalFontSize,
            lineHeight: 1,
            color,
            textShadow: '0 0 30px rgba(232,64,64,0.7)',
            transition: 'color 0.5s ease, font-size 0.4s ease',
          }}
        >
          {displayText}
        </motion.div>
      ) : (
        <div
          style={{
            fontFamily: "'Bebas Neue', sans-serif",
            fontSize: finalFontSize,
            lineHeight: 1,
            color,
            transition: 'color 0.5s ease, font-size 0.4s ease',
          }}
        >
          {displayText}
        </div>
      )}

      {/* 副标签（警告阶段显示） */}
      {(isUrgent || isWarning) && !isExpired && (
        <span
          style={{
            fontSize: '0.65rem',
            fontFamily: "'Noto Sans SC', sans-serif",
            color: isUrgent ? 'var(--danger-primary)' : 'var(--gold-dim)',
            letterSpacing: '0.1em',
            transition: 'color 0.5s ease',
          }}
        >
          {isUrgent ? '⚡ 即将结束！' : '即将结束'}
        </span>
      )}
    </div>
  );
}
