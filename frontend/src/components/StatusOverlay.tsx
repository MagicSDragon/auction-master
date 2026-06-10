// src/components/StatusOverlay.tsx
// ============================================================
// 全屏状态光效叠加层
// position: fixed + pointer-events: none，不干扰任何交互
// 包含三种叠加效果：领先金色光晕 / 被超越红色警示 / 重连横条
// ============================================================

import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { AuctionConnectionStatus } from '../types';

// ——————————————————————————————————————————
// 动画常量
// ——————————————————————————————————————————

/** 领先光晕淡入淡出 */
const LEADING_INITIAL    = { opacity: 0 };
const LEADING_ANIMATE    = { opacity: 1 };
const LEADING_EXIT       = { opacity: 0 };
const LEADING_TRANSITION = { duration: 0.6, ease: 'easeOut' } as const;

/** 被超越文字弹出动画（一次性播放，无 repeat） */
const BEATEN_TEXT_ANIMATE     = { scale: [0.8, 1.15, 1.0] };
const BEATEN_TEXT_TRANSITION  = { duration: 0.5, ease: 'easeOut' } as const;
const BEATEN_OVERLAY_INITIAL  = { opacity: 0 };
const BEATEN_OVERLAY_ANIMATE  = { opacity: 1 };
const BEATEN_OVERLAY_EXIT     = { opacity: 0 };
const BEATEN_OVERLAY_TRANS    = { duration: 0.2 } as const;

/** 被超越状态自动消失时间（毫秒） */
const BEATEN_DISPLAY_MS = 2000;

/** 重连横条从顶部滑入 */
const RECONNECT_INITIAL    = { y: -48 };
const RECONNECT_ANIMATE    = { y: 0 };
const RECONNECT_EXIT       = { y: -48 };
const RECONNECT_TRANSITION = { duration: 0.3, ease: [0.4, 0, 0.2, 1] } as const;

// ——————————————————————————————————————————
// Props
// ——————————————————————————————————————————

interface StatusOverlayProps {
  /** 当前最高出价者 ID */
  winnerId: string;
  /** 当前登录用户 ID（Mock 值） */
  currentUserId: string;
  /** 竞拍连接状态 */
  connectionStatus: AuctionConnectionStatus;
}

// ——————————————————————————————————————————
// 组件
// ——————————————————————————————————————————

export function StatusOverlay({
  winnerId,
  currentUserId,
  connectionStatus,
}: StatusOverlayProps) {
  const [showBeaten, setShowBeaten] = useState(false);
  const prevWinnerIdRef = useRef<string>('');
  const beatTimerRef    = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isLeading      = winnerId === currentUserId && winnerId !== '';
  const isReconnecting = connectionStatus === 'reconnecting';

  // ——————————————————————————————————————
  // 「被超越」一次性触发逻辑
  // 监听 winnerId 变化：之前是自己领先，现在不是 → 触发红色警示
  // ——————————————————————————————————————

  useEffect(() => {
    const prev = prevWinnerIdRef.current;

    // 判断条件：之前是自己领先（且不是初始空值），现在不是
    if (prev === currentUserId && prev !== '' && winnerId !== currentUserId) {
      setShowBeaten(true);

      // 清除上一个还未结束的定时器（防止快速连续被超越导致闪烁异常）
      if (beatTimerRef.current) clearTimeout(beatTimerRef.current);

      beatTimerRef.current = setTimeout(() => {
        setShowBeaten(false);
      }, BEATEN_DISPLAY_MS);
    }

    prevWinnerIdRef.current = winnerId;
  }, [winnerId, currentUserId]);

  // 组件卸载时清理定时器，防止内存泄漏
  useEffect(() => {
    return () => {
      if (beatTimerRef.current) clearTimeout(beatTimerRef.current);
    };
  }, []);

  return (
    <>
      {/* ═══ 1. 「领先中」金色边缘光晕（持续显示直到被超越） ═══ */}
      <AnimatePresence>
        {isLeading && (
          <motion.div
            key="leading-overlay"
            initial={LEADING_INITIAL}
            animate={LEADING_ANIMATE}
            exit={LEADING_EXIT}
            transition={LEADING_TRANSITION}
            style={{
              position: 'fixed',
              inset: 0,
              pointerEvents: 'none',
              zIndex: 50,
            }}
          >
            {/* 上边：金色渐变光晕 */}
            <div
              style={{
                position: 'absolute',
                top: 0, left: 0, right: 0,
                height: 80,
                background: 'linear-gradient(to bottom, rgba(212,168,67,0.28) 0%, transparent 100%)',
              }}
            />
            {/* 下边 */}
            <div
              style={{
                position: 'absolute',
                bottom: 0, left: 0, right: 0,
                height: 80,
                background: 'linear-gradient(to top, rgba(212,168,67,0.28) 0%, transparent 100%)',
              }}
            />
            {/* 左边 */}
            <div
              style={{
                position: 'absolute',
                top: 0, bottom: 0, left: 0,
                width: 60,
                background: 'linear-gradient(to right, rgba(212,168,67,0.22) 0%, transparent 100%)',
              }}
            />
            {/* 右边 */}
            <div
              style={{
                position: 'absolute',
                top: 0, bottom: 0, right: 0,
                width: 60,
                background: 'linear-gradient(to left, rgba(212,168,67,0.22) 0%, transparent 100%)',
              }}
            />

            {/* 顶部中央「👑 领先中」标签 */}
            <div
              style={{
                position: 'absolute',
                top: 14,
                left: '50%',
                transform: 'translateX(-50%)',
                fontFamily: "'Cinzel', serif",
                fontSize: '0.72rem',
                color: 'var(--gold-primary)',
                letterSpacing: '0.25em',
                textShadow: '0 0 14px rgba(212,168,67,0.7)',
                whiteSpace: 'nowrap',
                userSelect: 'none',
              }}
            >
              👑 领先中
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ═══ 2. 「被超越」一次性红色警示（2 秒后自动消失） ═══ */}
      <AnimatePresence>
        {showBeaten && (
          <motion.div
            key="beaten-overlay"
            initial={BEATEN_OVERLAY_INITIAL}
            animate={BEATEN_OVERLAY_ANIMATE}
            exit={BEATEN_OVERLAY_EXIT}
            transition={BEATEN_OVERLAY_TRANS}
            style={{
              position: 'fixed',
              inset: 0,
              pointerEvents: 'none',
              zIndex: 60,
              background: 'rgba(232, 64, 64, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <motion.div
              animate={BEATEN_TEXT_ANIMATE}
              transition={BEATEN_TEXT_TRANSITION}
              style={{
                fontFamily: "'Bebas Neue', sans-serif",
                fontSize: '6rem',
                lineHeight: 1,
                color: 'var(--danger-primary)',
                textShadow: '0 0 30px rgba(232,64,64,0.85), 0 0 60px rgba(232,64,64,0.4)',
                userSelect: 'none',
              }}
            >
              被超越！
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ═══ 3. 「断线重连」顶部横条（滑入/滑出） ═══ */}
      <AnimatePresence>
        {isReconnecting && (
          <motion.div
            key="reconnect-bar"
            initial={RECONNECT_INITIAL}
            animate={RECONNECT_ANIMATE}
            exit={RECONNECT_EXIT}
            transition={RECONNECT_TRANSITION}
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              height: 36,
              background: '#e8860a',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 70,
              pointerEvents: 'none',
            }}
          >
            <span
              style={{
                color: '#fff',
                fontSize: '0.75rem',
                fontFamily: "'Noto Sans SC', sans-serif",
                fontWeight: 500,
                letterSpacing: '0.05em',
              }}
            >
              ⚡ 连接中断，正在重连...
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
