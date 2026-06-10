// src/components/live/LeaderboardPanel.tsx
// ============================================================
// 左侧排行榜 — 仅在 BIDDING 状态显示
// 数据来源：useAuction 返回的 leaderboard（可选字段）
// 最多展示 5 条，新条目滑入动画
// ============================================================

import { memo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { LeaderboardItem } from '../../types';
import { maskUserId } from '../../utils/priceFormat';

// ——————————————————————————————————————————
// 辅助
// ——————————————————————————————————————————

function getRankEmoji(rank: number): string {
  switch (rank) {
    case 0: return '👑';
    case 1: return '🥈';
    case 2: return '🥉';
    default: return '⚪';
  }
}

function getRankDotColor(rank: number): string {
  switch (rank) {
    case 0: return '#FFD700';
    case 1: return '#C0C0C0';
    case 2: return '#CD7F32';
    default: return '#9ca3af';
  }
}

// ——————————————————————————————————————————
// Props
// ——————————————————————————————————————————

interface LeaderboardPanelProps {
  /** 排行榜数据（最多 5 条），不存在或为空则不显示 */
  items: LeaderboardItem[];
  /** 当前用户 ID */
  currentUserId: string;
}

// ——————————————————————————————————————————
// 组件
// ——————————————————————————————————————————

export const LeaderboardPanel = memo(function LeaderboardPanel({
  items,
  currentUserId,
}: LeaderboardPanelProps) {
  if (!items || items.length === 0) return null;

  const visible = items.slice(0, 5);

  return (
    <div className="absolute left-3 top-24 z-20 flex flex-col gap-1">
      <AnimatePresence>
        {visible.map((item, index) => {
          const isMe = item.userId === currentUserId;

          return (
            <motion.div
              key={`${item.userId}-${index}`}
              initial={{ x: -20, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -20, opacity: 0 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className="flex items-center gap-1.5 rounded-xl px-2 py-1 backdrop-blur-sm"
              style={{
                background: isMe ? 'rgba(255,75,92,0.25)' : 'rgba(0,0,0,0.4)',
                border: isMe ? '1px solid rgba(255,75,92,0.4)' : '1px solid transparent',
              }}
            >
              {/* 排名 */}
              <span className="text-xs flex-shrink-0 w-5 text-center">
                {index === 0 ? (
                  <span>{getRankEmoji(index)}</span>
                ) : (
                  <span
                    className="inline-block w-2 h-2 rounded-full"
                    style={{ background: getRankDotColor(index) }}
                  />
                )}
              </span>

              {/* 用户 ID（脱敏） */}
              <span
                className="text-white text-xs truncate max-w-[60px]"
                style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
              >
                {isMe ? '我' : maskUserId(item.userId)}
              </span>

              {/* 出价 */}
              <span
                className="text-white/80 text-xs flex-shrink-0 ml-auto"
                style={{ fontFamily: "'Bebas Neue', sans-serif", letterSpacing: '0.03em' }}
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