// src/components/BidFeed.tsx
// ============================================================
// 实时出价流水列表
// 展示最新 5 条出价记录，新条目从左侧滑入
// ============================================================

import { memo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { BidFeedItem } from '../types';

// ——————————————————————————————————————————
// 动画常量
// ——————————————————————————————————————————

/** 新条目进入动画：从左侧滑入 + 淡入 */
const ITEM_INITIAL    = { x: -20, opacity: 0 };
const ITEM_ANIMATE    = { x: 0,   opacity: 1 };
const ITEM_EXIT       = { x: 20,  opacity: 0 };
const ITEM_TRANSITION = { duration: 0.28, ease: [0.4, 0, 0.2, 1] } as const;

/** 展示最新多少条 */
const MAX_VISIBLE = 5;

// ——————————————————————————————————————————
// 辅助：格式化用户 ID 展示
// ——————————————————————————————————————————

function formatUser(winnerId: string, currentUserId: string): string {
  if (winnerId === currentUserId) return '我';
  // 超长 ID 截断
  if (winnerId.length > 8) return `用户 ${winnerId.slice(0, 6)}···`;
  return `用户 ${winnerId}`;
}

// ——————————————————————————————————————————
// Props
// ——————————————————————————————————————————

interface BidFeedProps {
  /** 来自 useAuction，最多 20 条，头部为最新 */
  items: BidFeedItem[];
  currentUserId: string;
}

// ——————————————————————————————————————————
// 组件
// ——————————————————————————————————————————

export const BidFeed = memo(function BidFeed({ items, currentUserId }: BidFeedProps) {
  const visible = items.slice(0, MAX_VISIBLE);

  if (visible.length === 0) {
    return (
      <p
        style={{
          margin: 0,
          padding: '0.5rem 1rem',
          textAlign: 'center',
          fontFamily: "'Noto Sans SC', sans-serif",
          fontSize: '0.75rem',
          color: 'var(--text-muted)',
        }}
      >
        暂无出价记录，快来抢先出价！
      </p>
    );
  }

  return (
    <div style={{ padding: '0 1rem', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
      <AnimatePresence initial={false}>
        {visible.map((item) => {
          const isSelf       = item.winnerId === currentUserId;
          const { isHighValue } = item;

          // 颜色优先级：高额出价 > 自己出价 > 普通
          const textColor = isHighValue
            ? 'var(--gold-bright)'
            : isSelf
            ? 'var(--gold-primary)'
            : 'var(--text-secondary)';

          return (
            <motion.div
              key={item.id}
              layout
              initial={ITEM_INITIAL}
              animate={ITEM_ANIMATE}
              exit={ITEM_EXIT}
              transition={ITEM_TRANSITION}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.375rem',
                padding: '0.35rem 0.625rem',
                borderRadius: '0.5rem',
                background: isSelf
                  ? 'rgba(212,168,67,0.07)'
                  : isHighValue
                  ? 'rgba(245,200,66,0.04)'
                  : 'transparent',
                border: isSelf
                  ? '1px solid rgba(212,168,67,0.18)'
                  : '1px solid transparent',
              }}
            >
              {/* 高额出价火焰图标 */}
              {isHighValue && (
                <span style={{ fontSize: '0.75rem', flexShrink: 0 }} aria-label="高额出价">
                  🔥
                </span>
              )}

              {/* 用户名 */}
              <span
                style={{
                  fontFamily: "'Noto Sans SC', sans-serif",
                  fontSize: '0.8rem',
                  color: textColor,
                  fontWeight: isSelf ? 700 : 400,
                  flex: 1,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {formatUser(item.winnerId, currentUserId)} 出价
              </span>

              {/* 出价金额（Bebas Neue 字体，更有冲击力） */}
              <span
                style={{
                  fontFamily: "'Bebas Neue', sans-serif",
                  fontSize: '1rem',
                  color: textColor,
                  letterSpacing: '0.04em',
                  flexShrink: 0,
                }}
              >
                ¥{item.price}
              </span>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
});
