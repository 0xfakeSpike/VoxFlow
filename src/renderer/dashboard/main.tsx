import React from 'react';
import ReactDOM from 'react-dom/client';
import '../styles.css';
import { DashboardApp } from './DashboardApp';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {window.voxflow ? (
      <DashboardApp bridge={window.voxflow} />
    ) : (
      <p>请在项目根目录运行 <code>npm start</code> 启动 VoxFlow 桌面端。</p>
    )}
  </React.StrictMode>,
);
