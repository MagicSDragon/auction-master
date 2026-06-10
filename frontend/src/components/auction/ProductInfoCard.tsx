// 修复：商品图片渲染 — onError降级占位 + 无图渐变背景
// src/components/auction/ProductInfoCard.tsx
// ============================================================
// 商品信息卡 — 左图右文布局
// 展示商品缩略图、名称、当前价（里程表动画）、领先者、我的出价
// ============================================================

import { memo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { PriceOdometer } from '../PriceOdometer';
import { getDisplayName } from '../../utils/priceFormat';

// ——————————————————————————————————————————
// Props
// ——————————————————————————————————————————

interface ProductInfoCardProps {
  /** 商品名称 */
  productName: string;
  /** 商品图片 URL（空字符串表示无图） */
  productImage: string;
  /** 当前最高出价，元字符串 */
  currentPrice: string;
  /** 当前最高出价者 ID */
  winnerId: string;
  /** 当前用户 ID */
  currentUserId: string;
  /** 我的出价金额（纯数字），没有则为 null */
  myBidAmount: number | null;
  /** 是否只读态（竞拍结束后的成交价展示） */
  readOnly?: boolean;
  /** 只读态标签文字，如 "成交价" */
  readOnlyLabel?: string;
}

// ——————————————————————————————————————————
// 组件
// ——————————————————————————————————————————

export const ProductInfoCard = memo(function ProductInfoCard({
  productName,
  productImage,
  currentPrice,
  winnerId,
  currentUserId,
  myBidAmount,
  readOnly = false,
  readOnlyLabel = '成交价',
}: ProductInfoCardProps) {
  const isMeLeading = winnerId === currentUserId && winnerId !== '';
  const winnerDisplay = winnerId ? getDisplayName(winnerId, currentUserId) : '暂无';

  return (
    <div className="flex gap-3 px-4 py-3">
      {/* ── 左侧：商品图 ── */}
      <div className="relative w-16 h-16 flex-shrink-0">
        {productImage ? (
          <img
            src={productImage}
            alt={productName}
            className="w-full h-full object-cover rounded-[8px]"
            onError={(e) => {
              // 图片加载失败时显示占位图
              (e.target as HTMLImageElement).src =
                'https://via.placeholder.com/64x64/f5f5f5/999?text=%E5%95%86%E5%93%81';
            }}
          />
        ) : (
          // 无图时显示渐变占位
          <div className="w-full h-full rounded-[8px] bg-gradient-to-br from-gray-100 to-gray-200 flex items-center justify-center">
            <span
              className="text-gray-400 text-xs"
              style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
            >
              暂无图
            </span>
          </div>
        )}

        {/* 排名角标 */}
        <span className="absolute top-0 left-0 bg-black/50 text-white text-[10px] px-1.5 py-0.5 rounded-br-lg rounded-tl-[8px]"
          style={{ fontFamily: "'Bebas Neue', sans-serif" }}
        >
          1
        </span>
      </div>

      {/* ── 右侧：商品信息 ── */}
      <div className="flex-1 min-w-0">
        {/* 商品名 */}
        <p
          className="text-sm font-medium text-[#222222] leading-tight line-clamp-2 mb-2"
          style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
        >
          {productName || '加载中...'}
        </p>

        {/* 底部两列 */}
        <div className="flex gap-2">
          {/* 左列：当前价 */}
          <div className="flex-1 min-w-0">
            <p
              className="text-xs text-[#999999] mb-0.5"
              style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
            >
              {readOnly ? readOnlyLabel : '当前价'}
            </p>

            {/* 领先者信息（非只读时显示） */}
            {!readOnly && (
              <div className="flex items-center gap-1 mb-0.5">
                {winnerId && (
                  <img
                    src={`https://api.dicebear.com/7.x/thumbs/svg?seed=${winnerId}`}
                    alt=""
                    className="w-4 h-4 rounded-full"
                  />
                )}
                <span
                  className="text-xs text-[#999999] truncate max-w-[80px]"
                  style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
                >
                  {winnerDisplay}
                  {winnerId && <span className="text-[#999999]"> 领先</span>}
                </span>
              </div>
            )}

            {/* 价格（里程表）— 修复：flex centering + origin-center 确保居中对齐 */}
            <div className="flex flex-col items-center justify-center w-full">
              <div className="scale-75 origin-center">
                <PriceOdometer price={currentPrice || '0.00'} digitHeight={32} />
              </div>
            </div>
          </div>

          {/* 右列：我的出价 */}
          <div className="flex-shrink-0 text-right">
            <p
              className="text-xs text-[#999999] mb-0.5"
              style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
            >
              我的出价
            </p>
            <AnimatePresence mode="wait">
              <motion.p
                key={myBidAmount !== null ? `bid-${myBidAmount}` : 'no-bid'}
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.2 }}
                className={`text-lg font-medium ${isMeLeading ? 'text-[#FF4B5C]' : 'text-[#222222]'}`}
                style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
              >
                {myBidAmount !== null ? `¥${myBidAmount.toFixed(2)}` : '暂无出价'}
              </motion.p>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
});