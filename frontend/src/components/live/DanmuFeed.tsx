// src/components/live/DanmuFeed.tsx
// ============================================================
// 弹幕滚动区 — 左下角固定高度弹幕列表
// Mock 数据循环播放，每秒加入一条新弹幕
// framer-motion 驱动：新弹幕从底部淡入，旧弹幕自然上推
// ============================================================

import { memo, useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

// ——————————————————————————————————————————
// Mock 弹幕数据
// ——————————————————————————————————————————

const MOCK_DANMU = [
  { user: '观众2', color: '#4FC3F7', text: '还有10秒啊' },
  { user: '观众3', color: '#81C784', text: '我出价' },
  { user: '观众4', color: '#FFB74D', text: '我的我的' },
  { user: '⚡37 🌙12 观众5', color: '#F48FB1', text: '别跟我抢' },
  { user: '观众6', color: '#CE93D8', text: '快点下一个' },
  { user: '⚡41 观众7', color: '#80CBC4', text: '快点下一个' },
  { user: '北京的马大瓜', color: '#FFF176', text: '来了' },
  { user: '古玩爱好者', color: '#FF8A65', text: '这个不错' },
  { user: '收藏家小王', color: '#AED581', text: '加价加价' },
  { user: '⚡99 路人甲', color: '#BA68C8', text: '太贵了吧' },
];

interface DanmuItem {
  id: string;
  user: string;
  color: string;
  text: string;
}

// ——————————————————————————————————————————
// 常量
// ——————————————————————————————————————————

const MAX_VISIBLE = 8;
const ADD_INTERVAL_MS = 800;

// ——————————————————————————————————————————
// Props
// ——————————————————————————————————————————

interface DanmuFeedProps {
  /** 是否暂停（竞拍结束时暂停） */
  paused?: boolean;
}

// ——————————————————————————————————————————
// 组件
// ——————————————————————————————————————————

export const DanmuFeed = memo(function DanmuFeed({ paused = false }: DanmuFeedProps) {
  const [items, setItems] = useState<DanmuItem[]>([]);
  const indexRef = useRef(0);

  const addDanmu = useCallback(() => {
    const danmu = MOCK_DANMU[indexRef.current % MOCK_DANMU.length]!;
    indexRef.current += 1;

    const item: DanmuItem = {
      id: `danmu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      user: danmu.user,
      color: danmu.color,
      text: danmu.text,
    };

    setItems(prev => [item, ...prev].slice(0, MAX_VISIBLE));
  }, []);

  useEffect(() => {
    if (paused) return;

    // 初始填充几条
    if (items.length === 0) {
      for (let i = 0; i < 4; i++) {
        setTimeout(() => addDanmu(), i * 200);
      }
    }

    const timer = setInterval(addDanmu, ADD_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [paused, addDanmu, items.length]);

  if (items.length === 0) return null;

  return (
    <div className="overflow-hidden" style={{ height: 150 }}>
      <div className="flex flex-col-reverse gap-1">
        <AnimatePresence initial={false}>
          {items.map((item) => (
            <motion.div
              key={item.id}
              initial={{ opacity: 0, y: 20, height: 0 }}
              animate={{ opacity: 1, y: 0, height: 'auto' }}
              exit={{ opacity: 0, height: 0, marginBottom: 0 }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
              className="flex items-center gap-1.5"
            >
              {/* 用户名 */}
              <span
                className="text-xs flex-shrink-0 max-w-[100px] truncate"
                style={{ color: item.color, fontFamily: "'Noto Sans SC', sans-serif" }}
              >
                {item.user}:
              </span>
              {/* 内容 */}
              <span
                className="text-xs text-white/90 truncate"
                style={{ fontFamily: "'Noto Sans SC', sans-serif" }}
              >
                {item.text}
              </span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
});