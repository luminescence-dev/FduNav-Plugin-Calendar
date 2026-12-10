# FduNav Plugin Calendar

# 桌面日历

通过通用 Widgets API 创建半透明桌面窗口；支持日历、待办拖拽、外观自定义及 AI 日程整理。
安装并启用后使用插件管理中的“显示 桌面日历”，或打开插件页面。锁定后的组件可从 FduNav 托盘菜单解锁。

## Build and package

Requires Node.js ^22.13.0 or >=24.0.0.

```sh
npm ci
npm run package
```

Install `package.zip` or `dist/` from FduNav plugin management and enable the requested permissions. Requires a FduNav host supporting the Widgets and LLM APIs.
