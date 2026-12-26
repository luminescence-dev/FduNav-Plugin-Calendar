import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'vite'

const [{output}] = await build({
    configFile: false, logLevel: 'silent',
    build: {write: false, minify: false, lib: {entry: 'src/api.ts', formats: ['es']}}
})
const {createCalendarAPI} = await import('data:text/javascript;base64,' + Buffer.from(output[0].code).toString('base64'))
const success = data => ({ok: true, data})
const account = {status: 'signed-in', username: 'fixture', lastLogin: '2026-12-01'}
const key = JSON.stringify([account.username, account.lastLogin])
const draft = {backgroundColor: null, opacity: 72, weatherCampus: 'fenglin'}

function fixture() {
    const widget = {id: 'calendar', visible: true, locked: false}
    return {
        ui: {state: {widget}},
        window: {widgets: {getState: async () => success(widget)}},
        storage: {get: async () => success(null), set: async () => success(undefined)},
        model: {status: async () => success(false)},
        host: {
            accounts: {getState: async () => success(account), getTheme: async () => success('auto')},
            notificationSettings: {get: async () => success({calendarDefaultReminder: -1})},
            weather: {forecast: async () => ({ok: false, error: 'offline'})},
            todos: {list: async () => success([])},
            calendar: {list: async () => success([])}
        }
    }
}

test('锁定后仍可读取日历，不要求模型或天气可用', async () => {
    const ctx = fixture()
    ctx.ui.state.widget.locked = true
    ctx.window.widgets.getState = async () => ({ok: false, error: '已锁定'})
    const snapshot = await createCalendarAPI(ctx).snapshot()
    assert.equal(snapshot.ok, true)
    assert.equal(snapshot.data.settings.locked, true)
    assert.equal(snapshot.data.llmEnabled, false)
    assert.equal(snapshot.data.weather, null)
})

test('切换登录会话后不把上次写入的结果交给当前页面，也不重复提交', async () => {
    const ctx = fixture()
    let writes = 0
    ctx.host.todos.save = async input => {
        writes++
        ctx.host.accounts.getState = async () => success({...account, lastLogin: '2026-12-02'})
        return success(input)
    }
    const result = await createCalendarAPI(ctx).saveTodo(key, {title: '合成待办'})
    assert.equal(result.ok, false)
    assert.match(result.error, /账号已变化/)
    assert.equal(writes, 1)
})

test('日程整理等待提醒设置时切换账号，不返回旧账号的草稿', async () => {
    const ctx = fixture()
    ctx.model.complete = async () => success(JSON.stringify([{
        title: '合成日程', startDate: '2026-12-26', endDate: '2026-12-26',
        startTime: '00:00', endTime: '00:00', allDay: true, notes: '', location: ''
    }]))
    ctx.host.notificationSettings.get = async () => {
        ctx.host.accounts.getState = async () => success({...account, username: 'another'})
        return success({calendarDefaultReminder: -1})
    }
    const result = await createCalendarAPI(ctx).summarize(key, '合成日程', '2026-12-26')
    assert.equal(result.ok, false)
    assert.match(result.error, /账号已变化/)
})

test('外观回读校验天气校区，成功时返回刚刚核实的设置', async () => {
    const ctx = fixture()
    const api = createCalendarAPI(ctx)
    ctx.storage.get = async () => success({...draft, weatherCampus: 'handan'})
    assert.match((await api.setAppearance(draft)).error, /未能读回/)
    let reads = 0
    ctx.storage.get = async () => { reads++; return success(draft) }
    assert.deepEqual((await api.setAppearance(draft)).data.appearance, draft)
    assert.equal(reads, 1)
})

test('锁定和隐藏期间拒绝写入，不自动重试失败的保存', async () => {
    const ctx = fixture()
    const api = createCalendarAPI(ctx)
    let writes = 0
    ctx.host.calendar.save = async () => { writes++; return {ok: false, error: '结果未知'} }
    ctx.ui.state.widget.locked = true
    assert.equal((await api.saveEvent(key, {})).ok, false)
    ctx.ui.state.widget.locked = false
    ctx.ui.state.widget.visible = false
    assert.equal((await api.saveEvent(key, {})).ok, false)
    assert.equal(writes, 0)
    ctx.ui.state.widget.visible = true
    assert.equal((await api.saveEvent(key, {})).error, '结果未知')
    assert.equal(writes, 1)
})

test('账号变化单独通知，移除订阅后不再触发刷新', () => {
    const ctx = fixture()
    const handlers = new Map()
    ctx.events = {on(name, callback) {
        handlers.set(name, callback)
        return () => handlers.delete(name)
    }}
    const events = []
    const off = createCalendarAPI(ctx).onChanged(() => events.push('refresh'), () => events.push('reset'))
    handlers.get('host:account.changed')()
    handlers.get('host:agenda.changed')()
    assert.deepEqual(events, ['reset', 'refresh'])
    off()
    assert.equal(handlers.size, 0)
})
