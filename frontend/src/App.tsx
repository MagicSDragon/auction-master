// frontend/src/App.tsx
// ============================================================
// 路由容器
//   /                → Lobby（拍卖大厅首页）
//   /auction/:id     → AuctionRoom（竞拍房间，id 从 URL params 读取）
//   /admin           → Admin（商家后台）
// ============================================================

import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Lobby from './pages/Lobby';
import AuctionRoom from './pages/AuctionRoom';
import Admin from './pages/Admin';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* 大厅首页 */}
        <Route path="/" element={<Lobby />} />

        {/* 竞拍房间：路由参数 :id 传入组件 */}
        <Route path="/auction/:id" element={<AuctionRoom />} />

        {/* 管理后台 */}
        <Route path="/admin" element={<Admin />} />
      </Routes>
    </BrowserRouter>
  );
}
