// 修复：useRef + useEffect 强制触发 play() 绕过浏览器自动播放限制
// src/components/live/LiveBackground.tsx
// ============================================================
// 视频背景层 — 占据全屏的循环视频 + 渐变遮罩
// 使用本地 /bg-video.mp4 作为背景素材
// ============================================================

import { memo, useRef, useEffect } from 'react';

// ——————————————————————————————————————————
// 常量
// ——————————————————————————————————————————

/** 默认背景视频（部署时放置于 public/bg-video.mp4） */
const DEFAULT_VIDEO = '/bg-video.mp4';

// ——————————————————————————————————————————
// Props
// ——————————————————————————————————————————

interface LiveBackgroundProps {
  /** 视频源 URL，不传则使用默认视频 */
  videoSrc?: string;
}

// ——————————————————————————————————————————
// 组件
// ——————————————————————————————————————————

export const LiveBackground = memo(function LiveBackground({
  videoSrc,
}: LiveBackgroundProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  // 强制触发播放：现代浏览器要求 muted + 用户手势才允许 autoplay，
  // 但在页面加载后通过 JS 调用 play() 且视频已 muted 时通常可以绕过
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const attemptPlay = () => {
      video.play().catch(() => {
        // 浏览器拒绝自动播放（罕见：已 muted 通常不会被拒），静默重试一次
        setTimeout(() => video.play().catch(() => {}), 500);
      });
    };

    // 视频数据就绪后立即播放
    if (video.readyState >= 2) {
      attemptPlay();
    } else {
      video.addEventListener('canplay', attemptPlay, { once: true });
    }

    return () => {
      video.removeEventListener('canplay', attemptPlay);
    };
  }, [videoSrc]);

  return (
    <div
      className="absolute inset-0 overflow-hidden"
      style={{ background: 'linear-gradient(to bottom, #27272a 0%, #09090b 100%)' }}
    >
      {/* 视频 */}
      <video
        ref={videoRef}
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        src={videoSrc ?? DEFAULT_VIDEO}
        className="absolute inset-0 w-full h-full object-cover z-0"
        onError={(e) => {
          // 视频加载失败：隐藏 video 元素，渐变色占位背景接管
          (e.target as HTMLVideoElement).style.display = 'none';
        }}
      />

      {/* 渐变遮罩层 */}
      <div
        className="absolute inset-0 pointer-events-none z-[1]"
        style={{
          background: `
            linear-gradient(
              to bottom,
              rgba(0,0,0,0.3) 0%,
              rgba(0,0,0,0.1) 30%,
              rgba(0,0,0,0.4) 60%,
              rgba(0,0,0,0.85) 100%
            )
          `,
        }}
      />
    </div>
  );
});
