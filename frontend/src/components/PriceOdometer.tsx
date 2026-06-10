// src/components/PriceOdometer.tsx
// ============================================================
// 价格滚轮里程表动画 — 本项目视觉灵魂
// 职责：将价格字符串渲染为机械里程表风格的滚动数字
// ============================================================
// Bug Fix：新增自适应 digitHeight 缩放：位数超过 6 位时自动缩小字号，
//   防止千万级价格溢出屏幕边界。
// ============================================================
//
// 动画原理：
//   - 每一位整数数字独立渲染在 overflow:hidden 的窗口容器中
//   - 容器内竖排 0-9 共 10 个数字（总高度 = digitHeight × 10）
//   - 显示数字 N 时，通过 framer-motion 将列向上偏移 N × digitHeight
//   - 使用弹簧物理动画（spring），个位最快最弹、高位最慢最重
//   - 模拟真实机械里程表的惯性感
// ============================================================

import React, { memo, useMemo } from 'react';
import { motion } from 'framer-motion';

// ——————————————————————————————————————————
// 动画物理常量（梯度配置，不允许在 JSX 中写魔法数字）
// 从右到左：索引 0 = 个位，索引越大 = 越高位
// ——————————————————————————————————————————

interface SpringConfig {
  stiffness: number;
  damping: number;
  mass: number;
}

const SPRING_CONFIG: readonly SpringConfig[] = [
  { stiffness: 300, damping: 35, mass: 0.8 },  // 个位：最快最弹（立即响应用户操作）
  { stiffness: 240, damping: 32, mass: 0.9 },  // 十位
  { stiffness: 180, damping: 30, mass: 1.0 },  // 百位
  { stiffness: 140, damping: 28, mass: 1.1 },  // 千位
  { stiffness: 110, damping: 26, mass: 1.2 },  // 万位：最慢最重（高位有惯性感）
] as const;

/** 安全获取弹簧配置（超出数组范围时取最高位配置） */
const getSpringConfig = (index: number): SpringConfig =>
  SPRING_CONFIG[Math.min(index, SPRING_CONFIG.length - 1)];

/** 竖向排列的数字 0-9（固定不变，只有位移在变） */
const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

// ——————————————————————————————————————————
// 单个数字滚轮子组件（用 memo 防止非价格变化时重渲染）
// ——————————————————————————————————————————

interface DigitRollerProps {
  /** 当前显示的数字（0-9） */
  digit: number;
  /** 弹簧配置索引（0=个位，越大越慢） */
  springIndex: number;
  /** 单个数字容器高度（px） */
  digitHeight: number;
}

const DigitRoller = memo(function DigitRoller({
  digit,
  springIndex,
  digitHeight,
}: DigitRollerProps) {
  const spring = getSpringConfig(springIndex);

  return (
    <div
      style={{
        height: digitHeight,
        overflow: 'hidden',
        position: 'relative',
        // 保证数字不因字体差异而宽度不稳定
        width: digitHeight * 0.65,
      }}
    >
      {/*
        内层：竖排 0-9，总高度 = digitHeight × 10
        通过向上偏移 digit × digitHeight 使目标数字居于窗口
        ⚠️ animate.y 必须为负值：列向上 → 窗口露出更大数字
      */}
      <motion.div
        animate={{ y: -digit * digitHeight }}
        transition={{
          type: 'spring',
          stiffness: spring.stiffness,
          damping:   spring.damping,
          mass:      spring.mass,
        }}
        style={{
          display: 'flex',
          flexDirection: 'column',
          // 初始 y=0 时，窗口露出数字 0
          willChange: 'transform',
        }}
      >
        {DIGITS.map((d) => (
          <div
            key={d}
            style={{
              height: digitHeight,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: "'Bebas Neue', sans-serif",
              fontSize: digitHeight * 1.05,   // 略大于容器高度，数字饱满
              lineHeight: 1,
              color: 'var(--gold-primary)',
              // 每一列的数字继承外部的 text-glow-gold（通过 CSS 类传入）
            }}
          >
            {d}
          </div>
        ))}
      </motion.div>
    </div>
  );
});

// ——————————————————————————————————————————
// 主组件
// ——————————————————————————————————————————

interface PriceOdometerProps {
  /** 价格字符串，元，必须两位小数格式（如 "1250.00"） */
  price: string;
  /** 单个数字容器高度（px），默认 72（移动端适配） */
  digitHeight?: number;
  className?: string;
}

/**
 * 价格里程表组件
 *
 * 渲染一个机械里程表风格的价格显示：
 * - 整数每一位独立弹簧动画滚动
 * - 小数部分静态展示（".00"）
 * - 货币符号 ¥ 用 Cinzel 字体
 */
export const PriceOdometer = memo(function PriceOdometer({
  price,
  digitHeight = 72,
  className = '',
}: PriceOdometerProps) {
  // 解析价格字符串（如 "1250.00" → 整数 "1250" + 小数 "00"）
  const { integerPart, decimalPart } = useMemo(() => {
    const safe = price.includes('.') ? price : `${price}.00`;
    const [intStr = '0', decStr = '00'] = safe.split('.');
    return {
      integerPart: intStr,
      decimalPart: decStr.padEnd(2, '0').slice(0, 2), // 保证恰好两位
    };
  }, [price]);

  // 将整数部分转为数字数组（如 "1250" → [1, 2, 5, 0]）
  const intDigits = useMemo(
    () => integerPart.split('').map(Number),
    [integerPart],
  );

  // 计算每一位的 springIndex（从右往左：最后一位 index=0）
  // intDigits = [1, 2, 5, 0]：'0' → springIndex 0，'5' → 1，'2' → 2，'1' → 3
  const totalDigits = intDigits.length;

  // ── 自适应字体缩放（缺陷 3 修复）──
  // 计算实际渲染的 digitHeight：位数越多，字号等比缩小，防止千万级价格溢出屏幕
  // 基准：6 位以内不缩放；7 位缩 15%；8 位缩 25%；9 位缩 35%
  const scaleForDigits = (n: number): number => {
    if (n <= 6) return 1;
    if (n <= 7) return 0.85;
    if (n <= 8) return 0.75;
    return 0.65; // 9 位（千万级上限）
  };
  const adaptiveDigitH = Math.round(digitHeight * scaleForDigits(totalDigits));

  return (
    <div className={`flex flex-col items-center ${className}`}>
      {/* 货币符号行 */}
      <div
        style={{
          fontFamily: "'Cinzel', serif",
          fontSize: adaptiveDigitH * 0.38,
          color: 'var(--gold-dim)',
          letterSpacing: '0.2em',
          marginBottom: adaptiveDigitH * 0.1,
          textTransform: 'uppercase',
        }}
      >
        当前最高价
      </div>

      {/* 主价格行：¥ + 整数滚轮 + 静态小数 */}
      {/* overflow-hidden + max-w-full 作为布局崩溃的最后防线 */}
      <div
        className="flex items-end justify-center text-glow-gold"
        style={{ gap: 1, maxWidth: '100%', overflow: 'hidden' }}
      >
        {/* 货币符号 ¥ */}
        <span
          style={{
            fontFamily: "'Cinzel', serif",
            fontSize: adaptiveDigitH * 0.55,
            color: 'var(--gold-primary)',
            marginBottom: adaptiveDigitH * 0.08,
            marginRight: adaptiveDigitH * 0.04,
            lineHeight: 1,
          }}
        >
          ¥
        </span>

        {/* 整数位：每一位单独滚轮 */}
        {intDigits.map((digit, i) => {
          // 从右到左计算 springIndex（个位最快）
          const springIndex = totalDigits - 1 - i;
          return (
            <DigitRoller
              key={i}
              digit={digit}
              springIndex={springIndex}
              digitHeight={adaptiveDigitH}
            />
          );
        })}

        {/* 小数点（静态，略小，用于视觉分隔） */}
        <span
          style={{
            fontFamily: "'Bebas Neue', sans-serif",
            fontSize: adaptiveDigitH * 0.65,
            color: 'var(--gold-primary)',
            opacity: 0.55,
            lineHeight: 1,
            marginBottom: adaptiveDigitH * 0.04,
            alignSelf: 'flex-end',
          }}
        >
          .
        </span>

        {/* 小数位（静态，略小） */}
        <span
          style={{
            fontFamily: "'Bebas Neue', sans-serif",
            fontSize: adaptiveDigitH * 0.65,
            color: 'var(--gold-primary)',
            opacity: 0.55,
            lineHeight: 1,
            alignSelf: 'flex-end',
            marginBottom: adaptiveDigitH * 0.04,
            letterSpacing: '0.05em',
          }}
        >
          {decimalPart}
        </span>
      </div>
    </div>
  );
});
