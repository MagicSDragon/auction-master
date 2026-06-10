// src/components/live/LiveHeader.tsx
// ============================================================
// 直播间顶部 — 主播信息、关注按钮、在线人数、关闭按钮
// 参考抖音直播左上角布局
// ============================================================

import { memo, useState } from 'react';
import { motion } from 'framer-motion';
import { X, Heart } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

// ——————————————————————————————————————————
// Mock 数据
// ——————————————————————————————————————————

const MOCK_STREAMER = {
  name: '马大瓜瓜',
  followers: '6.8万',
  avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=streamer',
  onlineCount: 2333,
};

const MOCK_OTHER_STREAMERS = [
  'https://api.dicebear.com/7.x/avataaars/svg?seed=s1',
  'https://api.dicebear.com/7.x/avataaars/svg?seed=s2',
  'https://api.dicebear.com/7.x/avataaars/svg?seed=s3',
];

// ——————————————————————————————————————————
// Props
// ——————————————————————————————————————————

interface LiveHeaderProps {
  /** 覆盖默认主播名 */
  streamerName?: string;
  /** 覆盖默认在线人数 */
  onlineCount?: number;
}

// ——————————————————————————————————————————
// 组件
// ——————————————————————————————————————————

export const LiveHeader = memo(function LiveHeader({
  streamerName = MOCK_STREAMER.name,
  onlineCount = MOCK_STREAMER.onlineCount,
}: LiveHeaderProps) {
  const navigate = useNavigate();
  const [isFollowing, setIsFollowing] = useState(false);

  return (
    <div className="absolute top-0 left-0 right-0 z-20 flex items-start justify-between px-3 pt-3">
      {/* ── 左上角：主播信息 ── */}
      <div className="flex items-center gap-2">
        {/* 头像 */}
        <div className="relative flex-shrink-0">
          <img
            src={MOCK_STREAMER.avatar}
            alt={streamerName}
            className="w-8 h-8 rounded-full border border-white/30 object-cover"
          />
          {/* 直播中红点 */}
          <div className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-red-500 rounded-full border-2 border-black" />
        </div>

        {/* 名字 + 粉丝 */}
        <div className="min-w-0">
          <p
            className="text-white text-xs font-medium truncate max-w-[80px]"
            style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
          >
            {streamerName}
          </p>
          <p className="text-white/60 text-[10px]" style={{ fontFamily: "'Noto Sans SC', sans-serif" }}>
            {MOCK_STREAMER.followers} 粉丝
          </p>
        </div>

        {/* 关注按钮 */}
        <motion.button
          whileTap={{ scale: 0.93 }}
          onClick={() => setIsFollowing(f => !f)}
          className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
            isFollowing
              ? 'bg-gray-400 text-white'
              : 'bg-[#FF4B5C] text-white'
          }`}
          style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
        >
          {isFollowing ? '已关注' : '关注'}
        </motion.button>

        {/* 其他主播头像组 */}
        <div className="flex items-center -space-x-2 ml-1">
          {MOCK_OTHER_STREAMERS.map((avatar, i) => (
            <img
              key={i}
              src={avatar}
              alt=""
              className="w-5 h-5 rounded-full border border-white/40 object-cover"
            />
          ))}
        </div>

        {/* 在线人数 */}
        <span
          className="text-white/80 text-[10px] ml-0.5"
          style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
        >
          {onlineCount.toLocaleString()}
        </span>
      </div>

      {/* ── 右上角：关闭按钮 ── */}
      <button
        onClick={() => navigate('/')}
        className="w-7 h-7 rounded-full bg-black/30 backdrop-blur-sm flex items-center justify-center"
      >
        <X size={14} className="text-white/80" />
      </button>
    </div>
  );
});