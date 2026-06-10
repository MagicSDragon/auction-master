// frontend/src/utils/request.ts
// ============================================================
// 统一 HTTP 客户端（Axios 实例封装）
//
// 环境适配策略：
//   本地开发：VITE_API_URL 为空，baseURL 为 ''
//             所有请求走相对路径，配合 Vite 代理（/api → localhost:3000）
//   公网部署：VITE_API_URL 填写后端域名（如 https://api.yourdomain.com）
//             所有请求直接打到后端，绕过 Vite 代理（生产没有代理）
//
// 迁移说明：
//   新代码直接 import { request } from '../utils/request' 并调用
//   request.get/post 替换 axios.get/post（Admin.tsx 中的 makeAdminAxios 除外，
//   因为它需要动态携带 x-admin-secret 请求头）
// ============================================================

import axios from 'axios';

// ——————————————————————————————————————————
// 环境变量读取
// ——————————————————————————————————————————

/**
 * 后端 API 基础地址
 * - 本地：如果没有 VITE_API_URL，使用默认值 '/api'，配合 Vite proxy 转发到后端
 * - 生产：如有 VITE_API_URL 则使用该绝对路径（例如 "https://api.yourdomain.com"）
 */
const BASE_URL: string = (import.meta.env.VITE_API_URL as string | undefined) || '/api';

// ——————————————————————————————————————————
// Axios 实例
// ——————————————————————————————————————————

export const request = axios.create({
  baseURL: BASE_URL,
  timeout: 10_000,
  headers: { 'Content-Type': 'application/json' },
});

// ——————————————————————————————————————————
// 响应拦截器
// ——————————————————————————————————————————

/**
 * 成功响应：直接透传
 * 错误响应：保留原始 error 对象，由调用方自己解析 status 和 response.data
 */
request.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      window.dispatchEvent(new Event('auth_401'));
    }
    // ⚠️ 不要在这里 toString() 或抛出 new Error(message)
    // 原样抛出以保留 axios 的 response/status 结构
    return Promise.reject(error);
  },
);
