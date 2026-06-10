// frontend/src/pages/Admin.tsx
// ============================================================
// 商家管理后台 — 竞拍发布控制台
// 功能：
//   · 输入 Admin 密钥后解锁所有操作
//   · 真实表单发布竞拍（商品名称、图片URL、起拍价、加价、时长）
//   · 发布成功后显示庆典 Modal + 复制直播间链接
//   · 底部当前进行中竞拍概览列表（前端本地时间修正状态）
//   · 取消竞拍 / 提前结束竞拍（危险区）
// ============================================================

import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { request } from '../utils/request';
import { motion, AnimatePresence } from 'framer-motion';

// ——————————————————————————————————————————
// 类型定义
// ——————————————————————————————————————————

interface AuctionFormData {
  name: string;
  imageUrl: string;
  startingPrice: string;   // 字符串，用于 input 绑定，提交前转 number
  minIncrement: string;
  durationSeconds: number;
}

interface CreateResult {
  auctionId:         string;
  productId:         string;
  productName:       string;
  startingPriceYuan: string;
  endTimeMs:         number;
}

interface AuctionListItem {
  auctionId:    string;
  productName:  string;
  productImage: string;
  currentPrice: string;
  status:       string;
  endTimeMs:    number | null;
  bidCount:     number;
}

type FeedbackType = 'success' | 'error' | 'info';
interface Feedback { message: string; type: FeedbackType }

// ——————————————————————————————————————————
// 常量
// ——————————————————————————————————————————

const SESSION_KEY     = 'admin_secret';
const POLL_INTERVAL_MS = 10_000;   // 大厅列表每 10s 轮询一次

const INITIAL_FORM: AuctionFormData = {
  name:             '',
  imageUrl:         '',
  startingPrice:    '',
  minIncrement:     '',
  durationSeconds:  300,
};

// ——————————————————————————————————————————
// 表单校验
// ——————————————————————————————————————————

function validateForm(data: AuctionFormData): string | null {
  if (!data.name.trim()) return '请填写商品名称';
  if (data.name.length > 50) return '商品名称不超过 50 字';
  const price = Number(data.startingPrice);
  if (!data.startingPrice || isNaN(price) || price <= 0) return '起拍价必须大于 0';
  const inc = Number(data.minIncrement);
  if (!data.minIncrement || isNaN(inc) || inc <= 0) return '加价幅度必须大于 0';
  if (inc > price) return '加价幅度不能超过起拍价';
  if (![60, 300, 600].includes(data.durationSeconds)) return '请选择竞拍时长';
  return null;
}

// ——————————————————————————————————————————
// 状态显示本地修正（前端修正层，不依赖 Redis 更新）
// ——————————————————————————————————————————

function getDisplayStatus(item: AuctionListItem): 'active' | 'ended' | 'pending' {
  if (item.status === 'pending') return 'pending';
  // 后端说是 active，但 endTimeMs 已过期 → 前端强制显示为已结束
  if (item.endTimeMs && Date.now() > item.endTimeMs) return 'ended';
  if (item.status === 'finished' || item.status === 'cancelled') return 'ended';
  return 'active';
}

const STATUS_BADGE: Record<'active' | 'ended' | 'pending', { label: string; bg: string; color: string; dot?: boolean }> = {
  active:  { label: '● 进行中', bg: 'rgba(74,222,128,0.1)',  color: '#4ade80', dot: true  },
  ended:   { label: '■ 已结束', bg: 'rgba(63,63,70,0.3)',    color: '#52525b', dot: false },
  pending: { label: '○ 未开始', bg: 'rgba(96,165,250,0.1)',  color: '#60a5fa', dot: false },
};

// ——————————————————————————————————————————
// 主组件
// ——————————————————————————————————————————

export default function Admin() {
  const navigate = useNavigate();

  // ── 密钥状态 ──
  const [secret, setSecret] = useState<string>(
    () => sessionStorage.getItem(SESSION_KEY) ?? ''
  );
  const [secretInput, setSecretInput] = useState('');
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(
    () => !!sessionStorage.getItem(SESSION_KEY)
  );

  // ── 发布表单 ──
  const [form, setForm] = useState<AuctionFormData>(INITIAL_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successResult, setSuccessResult] = useState<CreateResult | null>(null);

  // ── 大厅列表 ──
  const [auctions, setAuctions] = useState<AuctionListItem[]>([]);
  const [listLoading, setListLoading] = useState(false);

  // ── 危险操作 ──
  const [cancelReason, setCancelReason] = useState('');
  const [isWorking, setIsWorking] = useState(false);
  const [dangerTarget, setDangerTarget] = useState<AuctionListItem | null>(null);

  // ── 复制链接状态 ──
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── 全局提示 ──
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const showFeedback = useCallback((message: string, type: FeedbackType = 'info') => {
    setFeedback({ message, type });
    setTimeout(() => setFeedback(null), 3500);
  }, []);

  // ──────────────────────────────────────────
  // 大厅列表拉取（复用 GET /api/auctions）
  // ──────────────────────────────────────────

  const fetchAuctions = useCallback(async () => {
    if (!isLoggedIn) return;
    setListLoading(true);
    try {
      const res = await request.get<{ code: number; data: AuctionListItem[] }>('/auctions');
      setAuctions(res.data.data ?? []);
    } catch {
      // 静默失败，不打扰主要操作流程
    } finally {
      setListLoading(false);
    }
  }, [isLoggedIn]);

  useEffect(() => {
    if (!isLoggedIn) return;
    void fetchAuctions();
    const timer = setInterval(fetchAuctions, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isLoggedIn, fetchAuctions]);

  // 全局 401 拦截处理
  useEffect(() => {
    const handle401 = () => {
      setIsLoggedIn(false);
      setSecret('');
      sessionStorage.removeItem(SESSION_KEY);
      showFeedback('登录已过期或密钥错误，请重新登录', 'error');
    };
    window.addEventListener('auth_401', handle401);
    return () => window.removeEventListener('auth_401', handle401);
  }, [showFeedback]);

  // ──────────────────────────────────────────
  // 登录
  // ──────────────────────────────────────────

  const [isLoggingIn, setIsLoggingIn] = useState(false);

  async function handleLogin() {
    const trimmed = secretInput.trim();
    if (!trimmed) { showFeedback('密钥不能为空', 'error'); return; }

    setIsLoggingIn(true);
    try {
      // 真实后端校验：随意请求一个需鉴权的接口
      await request.get('/admin/auctions/latest', {
        headers: { 'x-admin-secret': trimmed }
      });
      sessionStorage.setItem(SESSION_KEY, trimmed);
      setSecret(trimmed);
      setIsLoggedIn(true);
      setSecretInput('');
      showFeedback('登录成功', 'success');
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        showFeedback('管理员密钥错误，请重试！', 'error');
      } else {
        // 即便后台没数据(404)，也代表鉴权通过（404说明路由走到了业务层）
        if (axios.isAxiosError(err) && err.response?.status === 404) {
          sessionStorage.setItem(SESSION_KEY, trimmed);
          setSecret(trimmed);
          setIsLoggedIn(true);
          setSecretInput('');
          showFeedback('登录成功', 'success');
        } else {
          showFeedback('登录校验失败，请检查网络或后端状态', 'error');
        }
      }
    } finally {
      setIsLoggingIn(false);
    }
  }

  // ──────────────────────────────────────────
  // 发布竞拍（真实表单）
  // ──────────────────────────────────────────

  async function handleSubmit() {
    setFormError(null);

    const err = validateForm(form);
    if (err) { setFormError(err); return; }

    setIsSubmitting(true);
    try {
      const res = await request.post<{ code: number; data: CreateResult }>('/admin/auctions', {
        name:             form.name.trim(),
        imageUrl:         form.imageUrl.trim() || null,
        startingPrice:    Number(form.startingPrice),
        minIncrement:     Number(form.minIncrement),
        durationSeconds:  form.durationSeconds,
      }, {
        headers: { 'x-admin-secret': secret }
      });
      setSuccessResult(res.data.data);
    } catch (err: unknown) {
      let errorMessage = '发布失败，请重试';

      if (axios.isAxiosError(err)) {
        const status = err.response?.status;
        const serverMessage = err.response?.data?.message;

        if (status === 401) {
          errorMessage = '管理员密钥错误，请检查后重试';
        } else if (status === 400 && serverMessage) {
          errorMessage = serverMessage;  // Zod 校验错误，显示具体字段提示
        } else if (status === 500) {
          errorMessage = `服务器错误：${serverMessage ?? '请检查后端日志'}`;
        } else if (serverMessage) {
          errorMessage = serverMessage;
        } else {
          errorMessage = err.message;
        }
      }

      setFormError(errorMessage);
      console.error('[Admin] 发布失败完整信息：', err);
    } finally {
      setIsSubmitting(false);
    }
  }

  // 复制直播间链接
  function handleCopyLink(auctionId: string) {
    const url = `${window.location.origin}/auction/${auctionId}`;
    void navigator.clipboard.writeText(url);
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
  }

  // ──────────────────────────────────────────
  // 危险操作
  // ──────────────────────────────────────────

  async function handleCancel(item: AuctionListItem) {
    setIsWorking(true);
    try {
      await request.post(`/admin/auctions/${item.auctionId}/cancel`, {
        reason: cancelReason.trim() || '主播已取消本场竞拍',
      }, {
        headers: { 'x-admin-secret': secret }
      });
      showFeedback(`✅ 竞拍 #${item.auctionId} 已取消`, 'success');
      setCancelReason('');
      setDangerTarget(null);
      void fetchAuctions();
    } catch {
      showFeedback('取消操作失败，该竞拍可能不在进行中', 'error');
    } finally {
      setIsWorking(false);
    }
  }

  async function handleEndEarly(item: AuctionListItem) {
    setIsWorking(true);
    try {
      await request.post(`/admin/auctions/${item.auctionId}/end`, {}, {
        headers: { 'x-admin-secret': secret }
      });
      showFeedback(`✅ 竞拍 #${item.auctionId} 已提前结束`, 'success');
      setDangerTarget(null);
      void fetchAuctions();
    } catch {
      showFeedback('提前结束操作失败，该竞拍可能不在进行中', 'error');
    } finally {
      setIsWorking(false);
    }
  }

  // ──────────────────────────────────────────
  // 渲染
  // ──────────────────────────────────────────

  return (
    <div
      className="min-h-screen pb-16"
      style={{ background: '#09090b', fontFamily: "'Noto Sans SC', sans-serif" }}
    >
      {/* ── 全局背景光晕 ── */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-40 left-1/3 w-[500px] h-[500px] rounded-full blur-[140px]"
          style={{ background: 'rgba(120,60,200,0.12)' }} />
        <div className="absolute bottom-0 right-1/4 w-80 h-80 rounded-full blur-[100px]"
          style={{ background: 'rgba(180,120,20,0.08)' }} />
      </div>

      {/* ── 全局提示条 ── */}
      <AnimatePresence>
        {feedback && (
          <motion.div
            key="feedback"
            initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -20, opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-[9999] px-5 py-2.5 rounded-xl text-sm border backdrop-blur-md shadow-lg max-w-[90vw] text-center"
            style={{
              background:  feedback.type === 'error' ? 'rgba(127,29,29,0.95)' : feedback.type === 'success' ? 'rgba(5,46,22,0.95)' : 'rgba(15,23,42,0.95)',
              borderColor: feedback.type === 'error' ? '#f87171' : feedback.type === 'success' ? '#4ade80' : '#6366f1',
              color: '#fff',
            }}
          >
            {feedback.message}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="max-w-lg mx-auto pt-12 px-4 relative z-10">

        {/* ── 页面标题 ── */}
        <div className="flex items-center justify-between mb-2">
          <h1
            className="text-2xl font-bold tracking-widest"
            style={{
              fontFamily: "'Cinzel', serif",
              background: 'linear-gradient(135deg, #d4a843 0%, #f5c842 50%, #c8962e 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
            }}
          >
            🏛️ 商家管理后台
          </h1>
          {isLoggedIn && (
            <div className="flex gap-2">
              <button
                onClick={() => navigate('/')}
                className="text-xs px-3 py-1.5 rounded-lg border transition-colors"
                style={{ borderColor: 'rgba(120,60,200,0.3)', color: '#a1a1aa' }}
              >
                ← 大厅
              </button>
              <button
                onClick={() => {
                  sessionStorage.removeItem(SESSION_KEY);
                  setIsLoggedIn(false);
                  setSecret('');
                  setAuctions([]);
                  setSuccessResult(null);
                }}
                className="text-xs px-3 py-1.5 rounded-lg border transition-colors"
                style={{ borderColor: 'rgba(248,113,113,0.3)', color: '#f87171' }}
              >
                退出
              </button>
            </div>
          )}
        </div>
        <p className="text-sm mb-8" style={{ color: '#52525b' }}>
          {isLoggedIn ? '发布新的竞拍商品' : '请先输入管理员密钥'}
        </p>

        {/* ━━━ 登录区 ━━━ */}
        {!isLoggedIn ? (
          <motion.div
            initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}
            className="rounded-2xl border p-6 space-y-4"
            style={{ background: 'rgba(24,24,27,0.8)', borderColor: 'rgba(120,60,200,0.25)' }}
          >
            <p className="text-xs" style={{ color: '#71717a' }}>
              密钥保存在浏览器 Session 中，关闭标签页后自动清除。
            </p>
            <div className="flex gap-3">
              <input
                type="password"
                id="admin-secret-input"
                placeholder="x-admin-secret 密钥"
                value={secretInput}
                onChange={e => setSecretInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleLogin()}
                className="flex-1 rounded-xl px-4 py-2.5 text-sm border outline-none"
                style={{ background: '#09090b', borderColor: 'rgba(120,60,200,0.35)', color: '#f4f4f5' }}
              />
              <button
                id="admin-login-btn"
                onClick={handleLogin}
                disabled={isLoggingIn}
                className="px-5 py-2.5 rounded-xl text-sm font-bold"
                style={{ 
                  background: 'rgba(120,60,200,0.85)', 
                  color: '#fff',
                  opacity: isLoggingIn ? 0.6 : 1,
                  cursor: isLoggingIn ? 'not-allowed' : 'pointer'
                }}
              >
                {isLoggingIn ? '校验中...' : '进入'}
              </button>
            </div>
          </motion.div>
        ) : (
          <>
            {/* ━━━ 发布表单 ━━━ */}
            <motion.div
              initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}
              className="rounded-2xl border p-6 mt-0 space-y-5"
              style={{ background: 'rgba(24,24,27,0.6)', borderColor: 'rgba(63,63,70,0.6)' }}
            >
              {/* 表单错误提示 */}
              <AnimatePresence>
                {formError && (
                  <motion.div
                    key="form-error"
                    initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
                    className="rounded-xl px-4 py-2.5 text-sm border"
                    style={{ background: 'rgba(127,29,29,0.4)', borderColor: 'rgba(248,113,113,0.4)', color: '#fca5a5' }}
                  >
                    ⚠️ {formError}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* 商品名称 */}
              <div>
                <label className="block text-xs tracking-wider mb-1" style={{ color: '#71717a' }}>
                  商品名称 <span style={{ color: '#f87171' }}>*</span>
                </label>
                <input
                  id="form-name"
                  type="text"
                  placeholder="例：限量版 AirPods Pro 2 玫瑰金"
                  value={form.name}
                  onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  maxLength={50}
                  className="w-full rounded-xl px-4 py-3 text-sm border outline-none"
                  style={{
                    background: '#09090b', borderColor: 'rgba(63,63,70,0.7)', color: '#f4f4f5',
                    fontFamily: "'Noto Sans SC'",
                  }}
                />
              </div>

              {/* 图片 URL（选填） */}
              <div>
                <label className="block text-xs tracking-wider mb-1" style={{ color: '#71717a' }}>
                  商品图片 URL <span style={{ color: '#52525b' }}>（选填）</span>
                </label>
                <input
                  id="form-image-url"
                  type="url"
                  placeholder="https://..."
                  value={form.imageUrl}
                  onChange={e => setForm(f => ({ ...f, imageUrl: e.target.value }))}
                  className="w-full rounded-xl px-4 py-3 text-sm border outline-none"
                  style={{
                    background: '#09090b', borderColor: 'rgba(63,63,70,0.7)', color: '#f4f4f5',
                    fontFamily: "'Noto Sans SC'",
                  }}
                />
              </div>

              {/* 起拍价 + 加价幅度（两列） */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs tracking-wider mb-1" style={{ color: '#71717a' }}>
                    起拍价（元）<span style={{ color: '#f87171' }}>*</span>
                  </label>
                  <input
                    id="form-starting-price"
                    type="number"
                    min="0.01"
                    step="0.01"
                    placeholder="100"
                    value={form.startingPrice}
                    onChange={e => setForm(f => ({ ...f, startingPrice: e.target.value }))}
                    className="w-full rounded-xl px-4 py-3 text-sm border outline-none"
                    style={{ background: '#09090b', borderColor: 'rgba(63,63,70,0.7)', color: '#f4f4f5' }}
                  />
                </div>
                <div>
                  <label className="block text-xs tracking-wider mb-1" style={{ color: '#71717a' }}>
                    加价幅度（元）<span style={{ color: '#f87171' }}>*</span>
                  </label>
                  <input
                    id="form-min-increment"
                    type="number"
                    min="0.01"
                    step="0.01"
                    placeholder="10"
                    value={form.minIncrement}
                    onChange={e => setForm(f => ({ ...f, minIncrement: e.target.value }))}
                    className="w-full rounded-xl px-4 py-3 text-sm border outline-none"
                    style={{ background: '#09090b', borderColor: 'rgba(63,63,70,0.7)', color: '#f4f4f5' }}
                  />
                </div>
              </div>

              {/* 竞拍时长 */}
              <div>
                <label className="block text-xs tracking-wider mb-1" style={{ color: '#71717a' }}>
                  竞拍时长 <span style={{ color: '#f87171' }}>*</span>
                </label>
                <select
                  id="form-duration"
                  value={form.durationSeconds}
                  onChange={e => setForm(f => ({ ...f, durationSeconds: Number(e.target.value) }))}
                  className="w-full rounded-xl px-4 py-3 text-sm border outline-none"
                  style={{
                    background: '#09090b', borderColor: 'rgba(63,63,70,0.7)', color: '#f4f4f5',
                    fontFamily: "'Noto Sans SC'",
                  }}
                >
                  <option value={60}>1 分钟（测试用）</option>
                  <option value={300}>5 分钟</option>
                  <option value={600}>10 分钟</option>
                </select>
              </div>

              {/* 发布按钮 */}
              <button
                id="admin-publish-btn"
                onClick={() => void handleSubmit()}
                disabled={isSubmitting}
                className="w-full h-14 rounded-2xl text-base font-bold transition-all flex items-center justify-center gap-2"
                style={{
                  background: isSubmitting
                    ? 'rgba(39,39,42,0.8)'
                    : 'linear-gradient(135deg, #f59e0b 0%, #ca8a04 100%)',
                  color: isSubmitting ? '#52525b' : '#0c0a00',
                  cursor: isSubmitting ? 'not-allowed' : 'pointer',
                  opacity: isSubmitting ? 0.6 : 1,
                }}
              >
                {isSubmitting ? (
                  <>
                    <span className="inline-block w-4 h-4 border-2 border-zinc-600 border-t-zinc-400 rounded-full animate-spin" />
                    发布中...
                  </>
                ) : '🚀 发布竞拍'}
              </button>
            </motion.div>

            {/* ━━━ 当前竞拍概览列表（前端状态修正）━━━ */}
            <motion.div
              initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.1 }}
              className="mt-6 rounded-2xl border p-5"
              style={{ background: 'rgba(18,18,20,0.6)', borderColor: 'rgba(63,63,70,0.5)' }}
            >
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold" style={{ color: '#e4e4e7' }}>
                  📋 当前进行中的竞拍
                </h2>
                <button
                  id="admin-refresh-list-btn"
                  onClick={() => void fetchAuctions()}
                  disabled={listLoading}
                  className="text-xs px-3 py-1 rounded-lg border transition-colors"
                  style={{ borderColor: 'rgba(120,60,200,0.3)', color: listLoading ? '#52525b' : '#a1a1aa' }}
                >
                  {listLoading ? '刷新中…' : '刷新'}
                </button>
              </div>

              {auctions.length === 0 ? (
                <p className="text-sm py-4 text-center" style={{ color: '#52525b' }}>
                  {listLoading ? '加载中…' : '暂无进行中的竞拍'}
                </p>
              ) : (
                <div className="space-y-3">
                  {auctions.map(item => {
                    const displayStatus = getDisplayStatus(item);
                    const badge = STATUS_BADGE[displayStatus];
                    const remainSec = item.endTimeMs
                      ? Math.max(0, Math.round((item.endTimeMs - Date.now()) / 1000))
                      : null;

                    return (
                      <div
                        key={item.auctionId}
                        className="rounded-xl border p-4"
                        style={{ background: 'rgba(24,24,27,0.5)', borderColor: 'rgba(63,63,70,0.4)' }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              <span
                                className="text-xs px-2 py-0.5 rounded-full"
                                style={{ background: badge.bg, color: badge.color }}
                              >
                                {badge.label}
                              </span>
                              <span className="text-xs" style={{ color: '#52525b' }}>
                                #{item.auctionId}
                              </span>
                            </div>
                            <p className="text-sm font-medium truncate" style={{ color: '#e4e4e7' }}>
                              {item.productName || '—'}
                            </p>
                            <div className="flex gap-3 mt-1 text-xs" style={{ color: '#71717a' }}>
                              <span>¥{item.currentPrice}</span>
                              <span>·</span>
                              <span>{item.bidCount} 次出价</span>
                              {displayStatus === 'active' && remainSec !== null && (
                                <>
                                  <span>·</span>
                                  <span style={{ color: remainSec < 30 ? '#f87171' : '#71717a' }}>
                                    {remainSec}s
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-col gap-1.5">
                            <button
                              onClick={() => navigate(`/auction/${item.auctionId}`)}
                              className="text-xs px-3 py-1.5 rounded-lg border transition-colors whitespace-nowrap"
                              style={{ borderColor: 'rgba(120,60,200,0.3)', color: '#c4b5fd' }}
                            >
                              进入直播间
                            </button>
                            {displayStatus === 'active' && (
                              <button
                                onClick={() => setDangerTarget(item)}
                                className="text-xs px-3 py-1.5 rounded-lg border transition-colors whitespace-nowrap"
                                style={{ borderColor: 'rgba(248,113,113,0.3)', color: '#f87171' }}
                              >
                                危险操作
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          </>
        )}
      </div>

      {/* ━━━ 发布成功 Modal ━━━ */}
      <AnimatePresence>
        {successResult && (
          <motion.div
            key="success-overlay"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[200] flex items-center justify-center"
            style={{ background: 'rgba(0,0,0,0.88)', backdropFilter: 'blur(16px)' }}
          >
            <motion.div
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1,   opacity: 1 }}
              exit={{ scale: 0.85,   opacity: 0 }}
              transition={{ type: 'spring', stiffness: 280, damping: 24 }}
              className="mx-4 rounded-3xl p-8 flex flex-col items-center text-center max-w-sm w-full"
              style={{
                background: 'linear-gradient(160deg, rgba(24,24,27,0.99) 0%, rgba(10,8,4,0.99) 100%)',
                border: '1px solid rgba(212,168,67,0.35)',
                boxShadow: '0 0 60px rgba(212,168,67,0.2), 0 0 120px rgba(212,168,67,0.08)',
              }}
            >
              <div className="text-6xl mb-4" style={{ filter: 'drop-shadow(0 0 20px rgba(212,168,67,0.5))' }}>
                🎉
              </div>
              <h2
                className="text-xl font-bold mb-1"
                style={{
                  fontFamily: "'Cinzel', serif",
                  background: 'linear-gradient(135deg, #d4a843 0%, #f5c842 50%, #c8962e 100%)',
                  WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
                }}
              >
                竞拍发布成功！
              </h2>

              {/* 房间号 */}
              <p
                className="text-6xl font-bold my-3"
                style={{
                  fontFamily: "'Bebas Neue', sans-serif",
                  background: 'linear-gradient(135deg, #d4a843 0%, #f5c842 60%, #c8962e 100%)',
                  WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
                  letterSpacing: '0.04em',
                }}
              >
                #{successResult.auctionId}
              </p>

              <p className="text-sm mb-1" style={{ color: '#71717a' }}>
                {successResult.productName}
              </p>
              <p className="text-base mb-6" style={{ color: '#d4a843' }}>
                起拍价：¥{successResult.startingPriceYuan}
              </p>

              {/* 操作按钮组 */}
              <div className="w-full space-y-3">
                <button
                  id="modal-copy-link"
                  onClick={() => handleCopyLink(successResult.auctionId)}
                  className="w-full py-3 rounded-2xl text-sm font-bold border transition-all"
                  style={{
                    background: copied ? 'rgba(5,46,22,0.6)' : 'rgba(212,168,67,0.12)',
                    borderColor: copied ? '#4ade80' : 'rgba(212,168,67,0.4)',
                    color: copied ? '#4ade80' : '#d4a843',
                  }}
                >
                  {copied ? '✅ 已复制' : '📋 复制直播间链接'}
                </button>

                <button
                  id="modal-goto-room"
                  onClick={() => window.open(`/auction/${successResult.auctionId}`, '_blank')}
                  className="w-full py-3 rounded-2xl text-sm font-bold transition-all"
                  style={{
                    background: 'linear-gradient(135deg, #d4a843 0%, #f5c842 50%, #c8962e 100%)',
                    color: '#0a0800',
                  }}
                >
                  🚀 前往直播间
                </button>

                <button
                  id="modal-continue"
                  onClick={() => {
                    setSuccessResult(null);
                    setForm(INITIAL_FORM);
                    setFormError(null);
                    void fetchAuctions();
                  }}
                  className="w-full py-2.5 rounded-2xl text-sm border transition-all"
                  style={{ background: 'transparent', borderColor: 'rgba(63,63,70,0.5)', color: '#71717a' }}
                >
                  继续发布
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ━━━ 危险操作 Modal ━━━ */}
      <AnimatePresence>
        {dangerTarget && (
          <motion.div
            key="danger-overlay"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[200] flex items-center justify-center"
            style={{ background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(12px)' }}
            onClick={e => { if (e.target === e.currentTarget) setDangerTarget(null); }}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 280, damping: 24 }}
              className="mx-4 rounded-2xl border p-6 max-w-sm w-full"
              style={{ background: 'rgba(20,10,10,0.98)', borderColor: 'rgba(248,113,113,0.3)' }}
              onClick={e => e.stopPropagation()}
            >
              <h3 className="text-base font-semibold mb-1" style={{ color: '#fca5a5' }}>
                ⚠️ 危险操作
              </h3>
              <p className="text-sm mb-4" style={{ color: '#71717a' }}>
                对象：#{dangerTarget.auctionId}「{dangerTarget.productName}」
              </p>

              <label className="text-xs block mb-1" style={{ color: '#a1a1aa' }}>取消原因（可选）</label>
              <input
                type="text"
                placeholder="留空则使用默认文案"
                value={cancelReason}
                onChange={e => setCancelReason(e.target.value)}
                className="w-full rounded-xl px-4 py-2.5 text-sm border outline-none mb-4"
                style={{ background: '#09090b', borderColor: 'rgba(248,113,113,0.3)', color: '#f4f4f5' }}
              />

              <div className="space-y-2">
                <button
                  id="danger-cancel-btn"
                  onClick={() => void handleCancel(dangerTarget)}
                  disabled={isWorking}
                  className="w-full py-2.5 rounded-xl text-sm font-bold"
                  style={{ background: 'rgba(185,28,28,0.85)', color: '#fff', opacity: isWorking ? 0.5 : 1 }}
                >
                  🚫 取消竞拍
                </button>
                <button
                  id="danger-end-btn"
                  onClick={() => void handleEndEarly(dangerTarget)}
                  disabled={isWorking}
                  className="w-full py-2.5 rounded-xl text-sm font-bold"
                  style={{ background: 'rgba(180,83,9,0.85)', color: '#fff', opacity: isWorking ? 0.5 : 1 }}
                >
                  🏁 提前结束竞拍
                </button>
                <button
                  onClick={() => setDangerTarget(null)}
                  className="w-full py-2.5 rounded-xl text-sm border"
                  style={{ background: 'transparent', borderColor: 'rgba(63,63,70,0.4)', color: '#71717a' }}
                >
                  取消
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
