// 修复：点赞按钮状态持久化 — toggle isLiked + count 增减 + whileTap 动画
// src/components/live/InteractionBar.tsx
// ============================================================
// 底部互动栏 — 右侧竖向图标栏 + 底部输入条
// 参考抖音直播右下角布局
// ============================================================

import { memo, useState } from 'react';
import { motion } from 'framer-motion';
import { Heart, ShoppingCart, Gift, MoreHorizontal, MessageCircle } from 'lucide-react';

// ——————————————————————————————————————————
// Props
// ——————————————————————————————————————————

interface InteractionBarProps {
  /** 点赞数 */
  likeCount?: number;
  /** 是否在竞拍面板打开时隐藏输入条 */
  hideInput?: boolean;
}

// ——————————————————————————————————————————
// 组件
// ——————————————————————————————————————————

export const InteractionBar = memo(function InteractionBar({
  likeCount: initialLikes = 1892,
  hideInput = false,
}: InteractionBarProps) {
  const [likes, setLikes] = useState(initialLikes);
  const [isLiked, setIsLiked] = useState(false);

  const handleLike = () => {
    setIsLiked(prev => {
      const next = !prev;
      setLikes(l => next ? l + 1 : l - 1);
      return next;
    });
  };

  const handleToast = (msg: string) => {
    window.dispatchEvent(
      new CustomEvent('auction-toast', { detail: { message: msg, type: 'info' } }),
    );
  };

  return (
    <>
      {/* ── 右侧竖向图标栏 ── */}
      <div className="absolute right-3 bottom-32 z-20 flex flex-col items-center gap-4">
        {/* 点赞 — 修复：持久化 toggle + whileTap 回弹动画 */}
        <motion.button
          onClick={handleLike}
          whileTap={{ scale: 0.8 }}
          className="flex flex-col items-center gap-0.5"
        >
          <Heart
            size={26}
            className={isLiked ? 'text-[#FF4B5C] fill-[#FF4B5C]' : 'text-white'}
          />
          <span
            className="text-white/80 text-[10px]"
            style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
          >
            {likes.toLocaleString()}
          </span>
        </motion.button>

        {/* 购物车 */}
        <button
          onClick={() => handleToast('购物车功能开发中')}
          className="flex flex-col items-center gap-0.5"
        >
          <ShoppingCart size={26} className="text-white" />
          <span className="text-white/80 text-[10px]" style={{ fontFamily: "'Noto Sans SC', sans-serif" }}>
            购物车
          </span>
        </button>

        {/* 礼物 */}
        <button
          onClick={() => handleToast('礼物功能开发中')}
          className="flex flex-col items-center gap-0.5"
        >
          <Gift size={26} className="text-white" />
          <span className="text-white/80 text-[10px]" style={{ fontFamily: "'Noto Sans SC', sans-serif" }}>
            礼物
          </span>
        </button>

        {/* 更多 */}
        <button className="flex flex-col items-center gap-0.5">
          <div className="w-[26px] h-[26px] rounded-full bg-white/20 flex items-center justify-center">
            <MoreHorizontal size={16} className="text-white" />
          </div>
        </button>
      </div>

      {/* ── 底部输入条 ── */}
      {!hideInput && (
        <div className="absolute bottom-20 left-3 right-16 z-20">
          <button
            onClick={() => handleToast('评论功能开发中')}
            className="w-full rounded-full px-4 py-2 text-left text-sm flex items-center gap-2 transition-colors"
            style={{
              background: 'rgba(0,0,0,0.2)',
              backdropFilter: 'blur(10px)',
              WebkitBackdropFilter: 'blur(10px)',
              fontFamily: "'Noto Sans SC', sans-serif",
            }}
          >
            <MessageCircle size={16} className="text-white/50" />
            <span className="text-white/60">说点什么...</span>
          </button>
        </div>
      )}
    </>
  );
});
