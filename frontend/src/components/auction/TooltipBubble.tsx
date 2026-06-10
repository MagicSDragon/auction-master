// src/components/auction/TooltipBubble.tsx
// ============================================================
// 气泡提示组件 — 悬挂在步进器价格上方
// 根据当前状态显示不同的提示信息
// ============================================================

import { memo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { TooltipType } from '../../utils/priceFormat';
import { getJumpDiff } from '../../utils/priceFormat';

// ——————————————————————————————————————————
// Props
// ——————————————————————————————————————————

interface TooltipBubbleProps {
  /** 提示类型 */
  type: TooltipType;
  /** 目标出价 */
  targetPrice: number;
  /** 当前最高价 */
  currentPrice: number;
}

// ——————————————————————————————————————————
// 组件
// ——————————————————————————————————————————

export const TooltipBubble = memo(function TooltipBubble({
  type,
  targetPrice,
  currentPrice,
}: TooltipBubbleProps) {
  const isVisible = type !== 'NORMAL';

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          initial={{ opacity: 0, y: 6, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 6, scale: 0.95 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="relative flex justify-center"
        >
          <div
            className="bg-[#FFE6E8] text-[#FF4B5C] text-xs rounded-lg px-3 py-1 inline-flex items-center"
            style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
          >
            {type === 'JUMP_BID' && (
              <span>高于当前价{getJumpDiff(targetPrice, currentPrice)}元</span>
            )}
            {type === 'ALREADY_HIGHEST' && (
              <span>当前您已是最高价</span>
            )}
          </div>

          {/* 底部三角箭头 */}
          <div
            className="absolute -bottom-1.5 left-1/2 -translate-x-1/2"
            style={{
              width: 0,
              height: 0,
              borderLeft: '6px solid transparent',
              borderRight: '6px solid transparent',
              borderTop: '6px solid #FFE6E8',
            }}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
});