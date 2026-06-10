// src/components/auction/PriceStepper.tsx
// ============================================================
// 加价步进器 — 用户调节目标出价的核心控件
// [+] 增加一档，[-] 减少一档，中间显示 ¥{targetPrice}
// 上方悬浮 TooltipBubble
// ============================================================

import { memo } from 'react';
import { motion } from 'framer-motion';
import { Minus, Plus } from 'lucide-react';
import { TooltipBubble } from './TooltipBubble';
import { getTooltipType } from '../../utils/priceFormat';
import type { TooltipType } from '../../utils/priceFormat';

// ——————————————————————————————————————————
// 动画常量
// ——————————————————————————————————————————

const BTN_TAP = { scale: 0.93 } as const;
const PRICE_SPRING = { type: 'spring' as const, stiffness: 300, damping: 28 };

// ——————————————————————————————————————————
// Props
// ——————————————————————————————————————————

interface PriceStepperProps {
  /** 用户当前调节的目标出价（元） */
  targetPrice: number;
  /** 最低加价幅度（元） */
  minIncrement: number;
  /** 当前最高出价 */
  currentPrice: number;
  /** 是否当前用户领先 */
  isMeLeading: boolean;
  /** 是否禁用所有操作 */
  disabled?: boolean;
  /** 用户按 [+] */
  onIncrement: () => void;
  /** 用户按 [-] */
  onDecrement: () => void;
}

// ——————————————————————————————————————————
// 组件
// ——————————————————————————————————————————

export const PriceStepper = memo(function PriceStepper({
  targetPrice,
  minIncrement,
  currentPrice,
  isMeLeading,
  disabled = false,
  onIncrement,
  onDecrement,
}: PriceStepperProps) {
  const currentPriceNum = parseFloat(currentPrice) || 0;
  const canDecrement = !disabled && targetPrice > currentPriceNum;
  const canIncrement = !disabled;

  const tooltipType: TooltipType = disabled
    ? 'NORMAL'
    : getTooltipType(targetPrice, currentPriceNum, minIncrement, isMeLeading);

  const btnBase =
    'w-12 h-12 flex items-center justify-center rounded-md transition-all duration-150';
  const btnActive = `${btnBase} bg-[#F5F5F5] text-[#222222] cursor-pointer hover:bg-gray-200`;
  const btnDisabled = `${btnBase} bg-[#F5F5F5] text-gray-300 cursor-not-allowed opacity-40`;

  return (
    <div className="mt-4 px-4">
      {/* ── 气泡提示 ── */}
      <div className="mb-2">
        <TooltipBubble
          type={tooltipType}
          targetPrice={targetPrice}
          currentPrice={currentPriceNum}
        />
      </div>

      {/* ── 步进器主体 ── */}
      <div className="flex items-center justify-between">
        {/* [-] 按钮 */}
        <motion.button
          whileTap={canDecrement ? BTN_TAP : {}}
          onClick={canDecrement ? onDecrement : undefined}
          className={canDecrement ? btnActive : btnDisabled}
          disabled={!canDecrement}
        >
          <Minus size={20} />
        </motion.button>

        {/* 中间价格显示区 */}
        <motion.div
          className="flex-1 text-center"
          key={targetPrice}
          animate={{ scale: [1.03, 1] }}
          transition={PRICE_SPRING}
        >
          <span
            className="text-4xl font-bold text-[#222222]"
            style={{ fontFamily: "'Bebas Neue', sans-serif", letterSpacing: '0.02em' }}
          >
            ¥{targetPrice.toFixed(2)}
          </span>
          <p
            className="text-xs text-[#999999] mt-0.5"
            style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
          >
            加价幅度 ¥{minIncrement.toFixed(2)}
          </p>
        </motion.div>

        {/* [+] 按钮 */}
        <motion.button
          whileTap={canIncrement ? BTN_TAP : {}}
          onClick={canIncrement ? onIncrement : undefined}
          className={canIncrement ? btnActive : btnDisabled}
          disabled={!canIncrement}
        >
          <Plus size={20} />
        </motion.button>
      </div>
    </div>
  );
});