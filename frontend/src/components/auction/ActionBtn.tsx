// 修复：Loading状态溢出 — whitespace-nowrap + overflow-hidden + flex居中
// src/components/auction/ActionBtn.tsx
// ============================================================
// 主操作按钮 — 胶囊形红色渐变按钮
// 支持五种状态：正常出价 / Loading 出价中 / 过渡态倒计时 / WON / DISABLED
// ============================================================

import { memo } from 'react';
import { motion } from 'framer-motion';

// ——————————————————————————————————————————
// 常量
// ——————————————————————————————————————————

const BTN_TAP = { scale: 0.96 } as const;

// ——————————————————————————————————————————
// Props
// ——————————————————————————————————————————

interface ActionBtnProps {
  /** 按钮状态 */
  variant: 'BID' | 'LOADING' | 'TRANSITION' | 'WON' | 'DISABLED';
  /** 过渡态剩余秒数（仅 variant='TRANSITION' 时有效） */
  transitionCountdown?: number;
  /** 点击回调 */
  onClick?: () => void;
  /** 按钮文字（覆盖默认） */
  label?: string;
}

// ——————————————————————————————————————————
// 组件
// ——————————————————————————————————————————

export const ActionBtn = memo(function ActionBtn({
  variant,
  transitionCountdown = 5,
  onClick,
  label,
}: ActionBtnProps) {
  const config = getVariantConfig(variant, transitionCountdown, label);

  return (
    <div className="px-4 mt-4">
      <motion.button
        whileTap={config.interactive ? BTN_TAP : {}}
        onClick={config.interactive ? onClick : undefined}
        disabled={!config.interactive}
        className="w-full h-14 rounded-full font-bold text-lg transition-all duration-300 relative overflow-hidden flex items-center justify-center whitespace-nowrap"
        style={{
          background: config.bg,
          color: config.color,
          boxShadow: config.shadow,
          cursor: config.interactive ? 'pointer' : 'not-allowed',
          fontFamily: "'Noto Sans SC', sans-serif",
          opacity: config.interactive ? 1 : undefined,
        }}
      >
        {variant === 'LOADING' ? (
          <span className="flex items-center justify-center gap-2 w-full">
            <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin flex-shrink-0" />
            <span className="text-white font-bold text-base">{config.text}</span>
          </span>
        ) : (
          <span className="text-white font-bold text-lg">{config.text}</span>
        )}
      </motion.button>
    </div>
  );
});

// ——————————————————————————————————————————
// 按钮配置
// ——————————————————————————————————————————

interface BtnConfig {
  bg: string;
  color: string;
  shadow: string;
  text: string;
  interactive: boolean;
}

function getVariantConfig(
  variant: ActionBtnProps['variant'],
  countdown: number,
  customLabel?: string,
): BtnConfig {
  switch (variant) {
    case 'BID':
      return {
        bg: 'linear-gradient(to right, #FF4B5C, #FF2A3A)',
        color: '#fff',
        shadow: '0 4px 16px rgba(255,75,92,0.4)',
        text: customLabel ?? '立即出价',
        interactive: true,
      };

    case 'LOADING':
      return {
        bg: 'linear-gradient(to right, #FF4B5C, #FF2A3A)',
        color: '#fff',
        shadow: '0 4px 16px rgba(255,75,92,0.4)',
        text: '出价中...',
        interactive: false,
      };

    case 'TRANSITION':
      return {
        bg: '#FFCDD2',
        color: '#999999',
        shadow: 'none',
        text: `当前商品已结束，${countdown}s 后返回...`,
        interactive: false,
      };

    case 'WON':
      return {
        bg: 'linear-gradient(to right, #FF4B5C, #FF2A3A)',
        color: '#fff',
        shadow: '0 4px 16px rgba(255,75,92,0.4)',
        text: customLabel ?? '确认地址并支付',
        interactive: true,
      };

    case 'DISABLED':
      return {
        bg: '#e5e7eb',
        color: '#9ca3af',
        shadow: 'none',
        text: customLabel ?? '已结束',
        interactive: false,
      };

    default:
      return {
        bg: '#e5e7eb',
        color: '#9ca3af',
        shadow: 'none',
        text: '—',
        interactive: false,
      };
  }
}