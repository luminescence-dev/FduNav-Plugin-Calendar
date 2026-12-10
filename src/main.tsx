import {createRoot} from 'react-dom/client'
import {connectPlugin, type WidgetState} from '../vendor/plugin-sdk'
import {DesktopCalendar} from './DesktopCalendar'
import {createCalendarAPI} from './api'
import './ui/styles/base.css'

// 本插件不提供独立页面：唯一入口是插件市场/插件管理里的「打开日历」，
// 显示、隐藏、锁定、置顶与外观全部在桌面日历窗口内完成。
void connectPlugin().then(client => {
    const root = createRoot(document.getElementById('root')!)
    if (!client.surface.startsWith('widget.')) {
        root.render(<main className="calendar-plugin-hint">
            <h2>桌面日历</h2>
            <p>请在 FduNav 的「设置 → 插件」中点击「打开日历」。</p>
        </main>)
        client.ready()
        return
    }
    document.documentElement.classList.add('desktop-calendar-root')
    const api = createCalendarAPI(client)
    root.render(<DesktopCalendar api={api}/>)
    const regions = () => void client.widgets.setDragRegions([{
        x: 52, y: 0, width: Math.max(1, window.innerWidth - 220), height: 46
    }]).catch(() => undefined)
    const update = (state: WidgetState) => {
        if (state.id === 'calendar' && !state.locked && state.visible) regions()
    }
    void client.widgets.onChanged(update)
    void client.widgets.getState('calendar').then(update)
    window.addEventListener('resize', regions)
    client.ready()
})
