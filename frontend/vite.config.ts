// frontend/vite.config.ts
// ============================================================
// Vite 构建配置
// 代理策略：
//   本地开发（VITE_API_URL 为空）：启用代理，将 /api 和 /socket.io 转发到 localhost:3000
//   公网部署（VITE_API_URL 有值）：禁用代理，前端直接请求后端域名
//
// 生产 Nginx 部署参考配置（写在注释中，供运维参考）：
//
//   location /api/ {
//     proxy_pass http://backend:3000;
//     proxy_set_header Host $host;
//     proxy_set_header X-Real-IP $remote_addr;
//   }
//
//   location /socket.io/ {
//     proxy_pass http://backend:3000;
//     proxy_http_version 1.1;
//     proxy_set_header Upgrade $http_upgrade;     ← 必须！否则 WS 握手失败
//     proxy_set_header Connection "upgrade";       ← 必须！
//     proxy_set_header Host $host;
//     proxy_cache_bypass $http_upgrade;
//   }
// ============================================================

import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // 加载当前模式的环境变量（.env / .env.local / .env.[mode]）
  // 第三个参数 '' 表示读取所有变量，不限于 VITE_ 前缀
  const env = loadEnv(mode, process.cwd(), '');

  // 是否启用代理：只有 VITE_API_URL 为空时才启用（本地开发）
  // 公网部署时 VITE_API_URL 有值，直接请求后端，无需代理
  const useProxy = !env['VITE_API_URL'];

  const proxyConfig = useProxy
    ? {
        // 将 /api 请求代理到后端（避免开发环境跨域）
        '/api': {
          target: 'http://localhost:3000',
          changeOrigin: true,
        },
        // 将 Socket.io 的握手和传输路径代理到后端
        // ⚠️ ws: true 必须开启，否则 WebSocket 升级握手失败，socket.io 退回 polling
        '/socket.io': {
          target: 'http://localhost:3000',
          changeOrigin: true,
          ws: true,
        },
      }
    : {};  // 公网部署：不走代理，前端直连后端

  return {
    plugins: [react()],

    server: {
      port: 5173,
      proxy: proxyConfig,
    },

    // 生产构建配置
    build: {
      target: 'es2020',
      sourcemap: true,
    },
  };
});
