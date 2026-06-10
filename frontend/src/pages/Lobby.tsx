// frontend/src/pages/Lobby.tsx
// ============================================================
// 拍卖大厅首页
// 功能：展示所有 active/pending 竞拍场次，10s 自动轮询刷新
// 点击拍品卡片跳转到对应竞拍房间 /auction/:id
// ============================================================

import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Gavel, RefreshCw } from 'lucide-react';
import { request } from '../utils/request';

// ——————————————————————————————————————————
// 类型定义
// ——————————————————————————————————————————

interface AuctionListItem {
  auctionId: string;
  productName: string;
  productImage: string;
  startingPrice: string;      // 元
  currentPrice: string;       // 元
  status: 'active' | 'pending';
  endTimeMs: number | null;
  bidCount: number;
}

// ——————————————————————————————————————————
// 主组件
// ——————————————————————————————————————————

export default function Lobby() {
  const navigate = useNavigate();
  const [items, setItems] = useState<AuctionListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const fetchAuctions = useCallback(async () => {
    try {
      const res = await request.get<{ code: number; data: AuctionListItem[] }>('/auctions');
      setItems(res.data.data ?? []);
      setError(null);
      setLastUpdated(new Date());
    } catch {
      setError('获取竞拍列表失败，稍后自动重试');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAuctions();
    const timer = setInterval(fetchAuctions, 10_000);
    return () => clearInterval(timer);
  }, [fetchAuctions]);

  const activeCount = items.filter(i => i.status === 'active').length;
  const pendingCount = items.filter(i => i.status === 'pending').length;

  return (
    <div className="min-h-screen" style={{ background: '#09090b' }}>

      {/* ── 背景光晕 ── */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-40 -left-20 w-[500px] h-[500px] rounded-full blur-[140px]"
          style={{ background: 'rgba(100,40,180,0.18)' }} />
        <div className="absolute top-1/2 right-0 w-80 h-80 rounded-full blur-[120px]"
          style={{ background: 'rgba(120,60,200,0.12)' }} />
        <div className="absolute bottom-0 left-1/3 w-96 h-48 rounded-full blur-[100px]"
          style={{ background: 'rgba(180,120,0,0.08)' }} />
      </div>

      <div className="relative z-10 max-w-4xl mx-auto px-4 pb-16">

        {/* ── 顶部导航 ── */}
        <header className="flex items-start justify-between pt-8 pb-6">
          <div>
            <h1
              className="text-3xl font-bold tracking-widest"
              style={{ fontFamily: "'Cinzel', serif", color: 'var(--gold-primary, #d4a843)' }}
            >
              🏛️字节电商竞拍大厅
            </h1>
            <p className="mt-1.5 text-sm" style={{ color: '#71717a', fontFamily: "'Noto Sans SC'" }}>
              {loading && !lastUpdated ? '加载中…' : (
                <>
                  {activeCount > 0 && (
                    <span>
                      <span style={{ color: '#4ade80' }}>●</span>
                      {' '}{activeCount} 场进行中
                      {pendingCount > 0 && <span style={{ color: '#71717a' }}> · </span>}
                    </span>
                  )}
                  {pendingCount > 0 && (
                    <span style={{ color: '#94a3b8' }}>
                      ○ {pendingCount} 场即将开始
                    </span>
                  )}
                  {activeCount === 0 && pendingCount === 0 && !loading && (
                    <span>当前暂无竞拍场次</span>
                  )}
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 mt-1">
            {/* 最后更新时间 */}
            {lastUpdated && (
              <span className="text-xs hidden sm:block" style={{ color: '#52525b', fontFamily: "'Noto Sans SC'" }}>
                {lastUpdated.toLocaleTimeString('zh-CN', { hour12: false })} 更新
              </span>
            )}

            {/* 手动刷新 */}
            <button
              onClick={() => { setLoading(true); fetchAuctions(); }}
              className="p-2 rounded-xl border transition-all"
              style={{ borderColor: 'rgba(120,60,200,0.3)', color: '#a1a1aa', background: 'rgba(24,24,27,0.5)' }}
              title="手动刷新"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>

            {/* 管理后台入口 */}
            <button
              onClick={() => navigate('/admin')}
              className="text-xs px-3 py-1.5 rounded-xl border transition-all"
              style={{
                borderColor: 'rgba(120,60,200,0.35)',
                color: '#c4b5fd',
                background: 'rgba(24,24,27,0.5)',
                fontFamily: "'Noto Sans SC'",
              }}
            >
              🔑 管理后台
            </button>
          </div>
        </header>

        {/* ── 错误提示 ── */}
        <AnimatePresence>
          {error && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="mb-4 px-4 py-3 rounded-xl text-sm border"
              style={{
                background: 'rgba(127,29,29,0.4)',
                borderColor: 'rgba(248,113,113,0.3)',
                color: '#fca5a5',
                fontFamily: "'Noto Sans SC'",
              }}
            >
              ⚠️ {error}
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── 卡片网格 ── */}
        {loading && items.length === 0 ? (
          <LoadingSkeleton />
        ) : items.length === 0 ? (
          <EmptyState />
        ) : (
          <motion.div
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
            initial="hidden"
            animate="visible"
            variants={{
              visible: { transition: { staggerChildren: 0.07 } },
              hidden: {},
            }}
          >
            {items.map((item) => (
              <AuctionCard
                key={item.auctionId}
                item={item}
                onClick={() => navigate(`/auction/${item.auctionId}`)}
              />
            ))}
          </motion.div>
        )}
      </div>
    </div>
  );
}

// ══════════════════════════════════════════
// AuctionCard 子组件
// ══════════════════════════════════════════

interface AuctionCardProps {
  item: AuctionListItem;
  onClick: () => void;
}

function AuctionCard({ item, onClick }: AuctionCardProps) {
  const [timeLabel, setTimeLabel] = useState(() => formatTimeLabel(item));

  // 每秒更新倒计时（仅大致精度，不做服务端校准）
  useEffect(() => {
    if (item.status !== 'active' || !item.endTimeMs) return;
    const timer = setInterval(() => setTimeLabel(formatTimeLabel(item)), 1000);
    return () => clearInterval(timer);
  }, [item]);

  const isActive = item.status === 'active';
  const remaining = item.endTimeMs ? item.endTimeMs - Date.now() : null;
  const isUrgent = remaining !== null && remaining > 0 && remaining <= 60_000;

  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 20 },
        visible: { opacity: 1, y: 0, transition: { duration: 0.35 } },
      }}
      whileHover={{ scale: 1.025 }}
      onClick={onClick}
      className="rounded-2xl overflow-hidden border cursor-pointer transition-all duration-300"
      style={{
        background: 'rgba(24,24,27,0.6)',
        borderColor: 'rgba(63,63,70,0.6)',
        boxShadow: 'none',
      }}
      onMouseEnter={e => {
        (e.currentTarget as HTMLDivElement).style.borderColor = 'rgba(120,60,200,0.35)';
        (e.currentTarget as HTMLDivElement).style.boxShadow = '0 8px 30px rgba(120,60,200,0.2)';
      }}
      onMouseLeave={e => {
        (e.currentTarget as HTMLDivElement).style.borderColor = 'rgba(63,63,70,0.6)';
        (e.currentTarget as HTMLDivElement).style.boxShadow = 'none';
      }}
    >
      {/* 商品图片区 */}
      <div className="relative w-full overflow-hidden" style={{ height: 180 }}>
        {item.productImage ? (
          <img
            src={item.productImage}
            alt={item.productName}
            className="w-full h-full object-cover"
            style={{ transition: 'transform 0.3s' }}
          />
        ) : (
          /* 无图时：渐变占位 */
          <div
            className="w-full h-full flex items-center justify-center"
            style={{ background: 'linear-gradient(135deg, #1c1c1f 0%, #27272a 50%, #1c1c1f 100%)' }}
          >
            <Gavel size={40} color="#3f3f46" />
          </div>
        )}

        {/* 状态 Badge（绝对定位在图片右上角） */}
        <div
          className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full text-[11px] font-medium border backdrop-blur-sm"
          style={isActive ? {
            background: 'rgba(34,197,94,0.15)',
            borderColor: 'rgba(74,222,128,0.3)',
            color: '#4ade80',
          } : {
            background: 'rgba(59,130,246,0.15)',
            borderColor: 'rgba(96,165,250,0.3)',
            color: '#93c5fd',
          }}
        >
          {isActive ? '● 进行中' : '○ 即将开始'}
        </div>
      </div>

      {/* 信息区 */}
      <div className="p-4">
        {/* 商品名 */}
        <p
          className="text-sm font-semibold truncate mb-2"
          style={{ fontFamily: "'Cinzel', serif", color: 'var(--gold-primary, #d4a843)' }}
          title={item.productName}
        >
          {item.productName}
        </p>

        {/* 价格展示 */}
        <div className="mb-3 flex items-end justify-between">
          <div>
            <p className="text-[10px] tracking-widest mb-0.5" style={{ color: '#52525b', fontFamily: "'Noto Sans SC'" }}>
              起拍价: ¥{item.startingPrice}
            </p>
            <p
              className="text-2xl font-bold leading-none"
              style={{
                fontFamily: "'Bebas Neue', sans-serif",
                background: 'linear-gradient(135deg, #d4a843 0%, #f5c842 50%, #c8962e 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                letterSpacing: '0.03em',
              }}
            >
              当前价: ¥{item.currentPrice}
            </p>
          </div>
        </div>

        {/* 底栏：出价次数 + 倒计时 */}
        <div className="flex items-center justify-between text-[11px]" style={{ color: '#71717a', fontFamily: "'Noto Sans SC'" }}>
          <span>{item.bidCount} 次出价</span>
          <span style={{ color: isUrgent ? '#f87171' : '#71717a' }}>
            {timeLabel}
          </span>
        </div>
      </div>
    </motion.div>
  );
}

// ——————————————————————————————————————————
// 倒计时文字格式化（大厅精度，无需服务端校准）
// ——————————————————————————————————————————
function formatTimeLabel(item: AuctionListItem): string {
  if (item.status === 'pending') return '待开始';
  if (!item.endTimeMs) return '—';
  const remaining = item.endTimeMs - Date.now();
  if (remaining <= 0) return '已结束';
  const sec = Math.ceil(remaining / 1000);
  if (sec > 3600) return `${Math.floor(sec / 3600)} 时后结束`;
  if (sec > 60) return `${Math.floor(sec / 60)} 分后结束`;
  return `${sec} 秒后结束`;
}

// ══════════════════════════════════════════
// 骨架屏（加载中）
// ══════════════════════════════════════════
function LoadingSkeleton() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {[1, 2, 3].map(i => (
        <div key={i} className="rounded-2xl overflow-hidden border" style={{ borderColor: 'rgba(63,63,70,0.4)' }}>
          <div className="w-full animate-pulse" style={{ height: 180, background: 'rgba(39,39,42,0.8)' }} />
          <div className="p-4 space-y-2.5">
            <div className="h-4 rounded animate-pulse" style={{ background: 'rgba(39,39,42,0.8)', width: '70%' }} />
            <div className="h-7 rounded animate-pulse" style={{ background: 'rgba(39,39,42,0.8)', width: '45%' }} />
            <div className="flex justify-between">
              <div className="h-3 rounded animate-pulse" style={{ background: 'rgba(39,39,42,0.8)', width: '30%' }} />
              <div className="h-3 rounded animate-pulse" style={{ background: 'rgba(39,39,42,0.8)', width: '30%' }} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ══════════════════════════════════════════
// 空状态
// ══════════════════════════════════════════
function EmptyState() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="flex flex-col items-center justify-center py-24 text-center"
    >
      <Gavel size={64} color="#3f3f46" className="mb-5" />
      <p className="text-lg mb-1" style={{ color: '#71717a', fontFamily: "'Cinzel', serif" }}>
        暂无进行中的竞拍
      </p>
      <p className="text-sm" style={{ color: '#52525b', fontFamily: "'Noto Sans SC'" }}>
        请稍后刷新页面查看最新场次
      </p>
    </motion.div>
  );
}
