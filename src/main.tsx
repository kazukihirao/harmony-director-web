import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './style.css'

// アプリ全体をReactルートにマウントし、開発時のみStrictModeの追加ライフサイクルを有効にします。
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><App /></React.StrictMode>
)