// src/components/BidControls.tsx
// 修改说明：UX 重构 — 按钮改为显示「出价 ¥总额」而非「+¥增量」；
//           重新配色为紫色边框 + 金色策略按钮；超额警告；新的折叠输入区样式。
// Bug Fix：新增 bidCount prop 实现首单逻辑 + 动态阶梯加价
// Bug Fix：自定义输入增加 maxLength 防止符号化数字导致后端校验失败

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown, ChevronUp } from 'lucide-react';

// ——————————————————————————————————————————
// 动画常量
// ——————————————————————————————————————————

const EXPAND_TRANSITION = { duration: 0.25, ease: [0.4, 0, 0.2, 1] as const };
const EXPAND_INITIAL    = { height: 0, opacity: 0 };
const EXPAND_ANIMATE    = { height: 'auto', opacity: 1 };
const EXPAND_EXIT       = { height: 0, opacity: 0 };

const BTN_TAP = { scale: 0.97 } as const;

/**
 * 自定义输入最大整数位数（不含小数点）
 * 11 位 = 最大 99,999,999,999 元（進一千亿级）
 * 保安全边界：JS Number 对 < 2^53 的整数精确无损，11 位远小于该限制
 */
const MAX_CUSTOM_INT_DIGITS = 11;

// ——————————————————————————————————————————
// 内联 CSS Spinner（不引入图标库）
// ——————————————————————————————————————————

function Spinner() {
  return (
    <div
      className="w-5 h-5 border-2 border-current border-t-transparent rounded-full mx-auto"
      style={{ animation: 'spin 0.75s linear infinite' }}
    />
  );
}

// ——————————————————————————————————————————
// Props（与 useAuction 返回值保持兼容，不得修改）
// ——————————————————————————————————————————

interface BidControlsProps {
  /** 当前最高出价，字符串，元（如 "100.00"）—— 来自 useAuction，勿修改 */
  currentPrice: string;
  /** 最低加价幅度，数字，元（App.tsx 已从 string 转换） */
  minIncrement: number;
  /**
   * 本场竞拍总出价次数（新增）
   * bidCount === 0：未有任何出价，第一个用户直接以底价（起拍价）参与
   * bidCount > 0：已有人出过价，新出价必须 > 当前最高价 + minIncrement
   */
  bidCount: number;
  isBidding: boolean;
  isEnded: boolean;
  onBid: (amountYuan: number) => Promise<void>;
}

// ——————————————————————————————————————————
// 组件
// ——————————————————————————————————————————

export function BidControls({
  currentPrice,
  minIncrement,
  bidCount,
  isBidding,
  isEnded,
  onBid,
}: BidControlsProps) {
  const [isCustomOpen, setIsCustomOpen] = useState(false);
  const [customInput,  setCustomInput]  = useState('');

  // ——————————————————————————————————————
  // 金额计算（类型安全，避免浮点误差）
  //
  // UX 设计说明：按钮显示出价总额而非加价增量（「出价 ¥110.00」而非「+¥ 10」）
  // 原因：用户在竞拍倒计时的压迫感下，需要一眼确认自己将要支付的确切金额，
  //       「+¥10」要求用户脑算「100 + 10 = 110」——这在高压场景下是糟糕的 UX，
  //       显示总价让决策路径从「计算→确认」缩短为「看到→确认」。
  // ——————————————————————————————————————

  const currentPriceNum = Math.round(parseFloat(currentPrice) * 100) / 100;

  // Step 1：首单逻辑
  // bidCount === 0：没有任何出价，第一个用户应该直接以底价（起拍价）参与，不加 minIncrement
  // bidCount > 0：已有人出过价，新出价必须至少加 minIncrement
  const leftBidAmount = bidCount === 0
    ? currentPriceNum                                 // 首单：直接出底价
    : +(currentPriceNum + minIncrement).toFixed(2);   // 非首单：底价 + 最低加价

  // Step 2：动态阶梯加价策略（右侧策略按钮）
  // 设计原则：价格越高，每次加价的绝对额越大，引导用户大幅超越，同时保持与商品价值的合理比例
  const getDynamicIncrement = (price: number, base: number): number => {
    if (price < 1000)  return base * 5;   // 低价阶段：5倍加价（如底价 100，加50）
    if (price < 10000) return base * 10;  // 中价阶段：10倍加价（如底价 1000，加100）
    return base * 50;                      // 高价阶段：50倍加价（如底价 10000，加500）
  };

  const dynamicIncrement = getDynamicIncrement(currentPriceNum, minIncrement);
  const rightBidAmount   = +(currentPriceNum + dynamicIncrement).toFixed(2);

  const customNum       = parseFloat(customInput);
  const isCustomDirty   = customInput.trim() !== '';
  // 自定义出价的最低限制：与左侧按钮保持一致
  const minCustomBid    = leftBidAmount;
  // >= 而非 >: 首单场景下 leftBidAmount = currentPriceNum，允许直接出底价
  const isCustomValid   = isCustomDirty && !isNaN(customNum) && customNum >= minCustomBid;
  // 超高价格警告阈值：超过右侧策略按钮的 3 倍时提示
  const isCustomTooHigh = isCustomDirty && !isNaN(customNum) && customNum > rightBidAmount * 3;

  // ——————————————————————————————————————
  // 竞拍已结束
  // ——————————————————————————————————————

  if (isEnded) {
    return (
      <div className="rounded-2xl p-4 text-center"
           style={{ background: 'rgba(24,24,27,0.5)' }}>
        <p className="text-sm" style={{ color: '#71717a', fontFamily: "'Noto Sans SC'" }}>
          🏁 本场竞拍已结束
        </p>
      </div>
    );
  }

  // ——————————————————————————————————————
  // 正常出价态
  // ——————————————————————————————————————

  return (
    <div className="flex flex-col gap-2">

      {/* ── 主操作行：最低出价 + 策略出价 ── */}
      <div className="flex gap-3 w-full">

        {/* 左：最低出价按钮（flex-1） */}
        <motion.button
          id="bid-btn-min"
          whileTap={isBidding ? {} : BTN_TAP}
          onClick={() => !isBidding && onBid(leftBidAmount)}
          disabled={isBidding}
          className="flex-1 rounded-2xl h-14 flex flex-col items-center justify-center gap-0.5 border transition-all duration-200"
          style={{
            background: 'rgb(39,39,42)',       // zinc-800
            borderColor: isBidding ? 'rgba(120,60,200,0.15)' : 'rgba(120,60,200,0.3)',
            cursor: isBidding ? 'not-allowed' : 'pointer',
            opacity: isBidding ? 0.5 : 1,
          }}
          onMouseEnter={e => { if (!isBidding) (e.currentTarget as HTMLButtonElement).style.background = 'rgb(63,63,70)'; }}
          onMouseLeave={e => { if (!isBidding) (e.currentTarget as HTMLButtonElement).style.background = 'rgb(39,39,42)'; }}
        >
          {isBidding ? (
            <Spinner />
          ) : (
            <>
              <span className="text-[10px] tracking-wider" style={{ color: '#71717a', fontFamily: "'Noto Sans SC'" }}>
                {bidCount === 0 ? '起拍价' : '最低出价'}
              </span>
              <span className="text-lg font-bold" style={{ color: '#f4f4f5', fontFamily: "'Bebas Neue', sans-serif", letterSpacing: '0.03em' }}>
                ¥{leftBidAmount.toFixed(2)}
              </span>
            </>
          )}
        </motion.button>

        {/* 右：策略出价按钮（flex-[1.6]，更宽更醒目） */}
        <motion.button
          id="bid-btn-strategy"
          whileTap={isBidding ? {} : BTN_TAP}
          onClick={() => !isBidding && onBid(rightBidAmount)}
          disabled={isBidding}
          className="flex-[1.6] rounded-2xl h-14 relative overflow-hidden flex flex-col items-center justify-center gap-0.5 transition-all duration-200"
          style={{
            background: isBidding
              ? 'rgb(39,39,42)'
              : 'linear-gradient(135deg, #f59e0b 0%, #fbbf24 50%, #d97706 100%)',
            cursor: isBidding ? 'not-allowed' : 'pointer',
            opacity: isBidding ? 0.5 : 1,
            boxShadow: isBidding ? 'none' : '0 4px 20px rgba(251,191,36,0.3)',
            border: 'none',
          }}
          onMouseEnter={e => {
            if (!isBidding) {
              (e.currentTarget as HTMLButtonElement).style.background = 'linear-gradient(135deg, #fbbf24 0%, #fcd34d 50%, #f59e0b 100%)';
              (e.currentTarget as HTMLButtonElement).style.boxShadow = '0 4px 30px rgba(251,191,36,0.5)';
            }
          }}
          onMouseLeave={e => {
            if (!isBidding) {
              (e.currentTarget as HTMLButtonElement).style.background = 'linear-gradient(135deg, #f59e0b 0%, #fbbf24 50%, #d97706 100%)';
              (e.currentTarget as HTMLButtonElement).style.boxShadow = '0 4px 20px rgba(251,191,36,0.3)';
            }
          }}
        >
          {/* 🔥 热门角标 */}
          {!isBidding && (
            <span
              className="absolute top-1.5 right-2 text-white font-medium tracking-wide px-1.5 py-0.5 rounded-full"
              style={{ fontSize: '9px', background: 'rgba(239,68,68,0.85)', fontFamily: "'Noto Sans SC'" }}
            >
              🔥 热门
            </span>
          )}

          {isBidding ? (
            <Spinner />
          ) : (
            <>
              <span className="text-[10px] tracking-wider" style={{ color: 'rgba(120,53,15,0.8)', fontFamily: "'Noto Sans SC'" }}>
                推荐出价
              </span>
              <span className="text-lg font-bold" style={{ color: '#0c0a09', fontFamily: "'Bebas Neue', sans-serif", letterSpacing: '0.03em' }}>
                ¥{rightBidAmount.toFixed(2)}
              </span>
            </>
          )}
        </motion.button>
      </div>

      {/* ── 自定义出价折叠切换 ── */}
      <button
        id="bid-custom-toggle"
        onClick={() => setIsCustomOpen(v => !v)}
        className="flex items-center justify-center gap-1 text-xs py-0.5"
        style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontFamily: "'Noto Sans SC'" }}
      >
        自定义金额
        {isCustomOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
      </button>

      {/* ── 自定义出价展开区 ── */}
      <AnimatePresence initial={false}>
        {isCustomOpen && (
          <motion.div
            key="custom-bid-area"
            initial={EXPAND_INITIAL}
            animate={EXPAND_ANIMATE}
            exit={EXPAND_EXIT}
            transition={EXPAND_TRANSITION}
            style={{ overflow: 'hidden' }}
          >
            <div className="flex flex-col gap-2 pt-1">
              {/* 输入框 + 确认按钮 */}
              <div className="flex gap-2">
                <input
                  id="bid-custom-input"
                  type="number"
                  inputMode="decimal"
                  value={customInput}
                  onChange={e => {
                    let val = e.target.value;
                    // 步骤 1：只保留数字和小数点（去除字母、符号、多余小数点）
                    val = val.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1');
                    // 步骤 2：限制整数位数不超过 MAX_CUSTOM_INT_DIGITS
                    const [intPart = '', decPart] = val.split('.');
                    if (intPart.length > MAX_CUSTOM_INT_DIGITS) return; // 超长则拒绝输入
                    // 步骤 3：重组并限制小数点后最多两位
                    val = decPart !== undefined ? `${intPart}.${decPart.slice(0, 2)}` : intPart;
                    setCustomInput(val);
                  }}
                  placeholder={`输入出价金额（元）`}
                  min={minCustomBid}
                  step={minIncrement}
                  className="flex-1 rounded-xl px-4 py-2.5 text-sm border outline-none transition-colors"
                  style={{
                    background: 'rgb(9,9,11)',      // zinc-950
                    borderColor: isCustomDirty && !isCustomValid ? '#f87171' : 'rgb(63,63,70)',
                    color: '#f4f4f5',
                    fontFamily: "'Noto Sans SC'",
                  }}
                  onFocus={e => (e.currentTarget.style.borderColor = 'rgba(192,132,252,0.6)')}
                  onBlur={e => {
                    e.currentTarget.style.borderColor =
                      isCustomDirty && !isCustomValid ? '#f87171' : 'rgb(63,63,70)';
                  }}
                />
                <motion.button
                  id="bid-custom-confirm"
                  whileTap={isCustomValid && !isBidding ? BTN_TAP : {}}
                  onClick={() => {
                    if (!isCustomValid || isBidding) return;
                    onBid(customNum);
                    setCustomInput('');
                    setIsCustomOpen(false);
                  }}
                  disabled={!isCustomValid || isBidding}
                  className="rounded-xl px-4 py-2.5 text-sm font-bold whitespace-nowrap transition-all"
                  style={{
                    background: isCustomValid && !isBidding ? 'rgb(147,51,234)' : 'rgb(39,39,42)',
                    color: isCustomValid && !isBidding ? '#fff' : '#71717a',
                    border: 'none',
                    cursor: isCustomValid && !isBidding ? 'pointer' : 'not-allowed',
                    fontFamily: "'Noto Sans SC'",
                    opacity: isCustomValid && !isBidding ? 1 : 0.4,
                  }}
                  onMouseEnter={e => {
                    if (isCustomValid && !isBidding)
                      (e.currentTarget as HTMLButtonElement).style.background = 'rgb(126,34,206)';
                  }}
                  onMouseLeave={e => {
                    if (isCustomValid && !isBidding)
                      (e.currentTarget as HTMLButtonElement).style.background = 'rgb(147,51,234)';
                  }}
                >
                  确认出价
                </motion.button>
              </div>

              {/* 校验提示 */}
              {isCustomDirty && !isCustomValid && (
                <p className="text-xs" style={{ color: '#f87171', fontFamily: "'Noto Sans SC'", margin: 0 }}>
                  最低出价 ¥{minCustomBid.toFixed(2)}
                </p>
              )}

              {/* 超额警告（出价 > 当前价 × 3） */}
              {isCustomTooHigh && isCustomValid && (
                <p className="text-xs" style={{ color: '#fb923c', fontFamily: "'Noto Sans SC'", margin: 0 }}>
                  ⚠️ 出价较高，请确认金额
                </p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ⚠️ 使用提示：本组件新增了 bidCount prop
// 请在 App.tsx 中更新调用方式（约第 169 行 <BidControls ... /> 处）：
//
// <BidControls
//   bidCount={bidCount}   ← 新增这一行（useAuction 已返回 bidCount，直接透传）
//   currentPrice={currentPrice}
//   minIncrement={minIncNum}
//   isBidding={isBidding}
//   isEnded={isEnded}
//   onBid={placeBid}
// />
