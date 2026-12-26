const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const {once} = require('node:events')
const {mkdtempSync, rmSync} = require('node:fs')
const {createRequire} = require('node:module')
const {tmpdir} = require('node:os')
const {join, resolve} = require('node:path')
const {setTimeout: delay} = require('node:timers/promises')
const {id, widgets, version, apiVersion} = require('../plugin.json')

const host = resolve(process.env.FDUNAV_HOST || join(__dirname, '../../FduNav-Desktop'))
if (!process.versions.electron) {
    const electron = createRequire(join(host, 'package.json'))('electron')
    const profile = mkdtempSync(join(tmpdir(), 'fdunav-calendar-'))
    const env = {...process.env, FDUNAV_USER_DATA_DIR: profile, FDUNAV_HOST: host}
    delete env.ELECTRON_RUN_AS_NODE
    try {
        execFileSync(electron, [__filename, '--user-data-dir=' + profile], {
            env, windowsHide: true, stdio: 'inherit', timeout: 60_000
        })
    } finally {
        rmSync(profile, {recursive: true, force: true, maxRetries: 10, retryDelay: 150})
    }
    return
}

const {app, dialog, Tray} = require('electron')
const profile = process.env.FDUNAV_USER_DATA_DIR
assert.ok(profile && profile.startsWith(join(tmpdir(), 'fdunav-calendar-')))
delete process.env.ELECTRON_RENDERER_URL
delete process.env.FDUNAV_CLI_PORT
delete process.env.FDUNAV_CLI_TOKEN
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND')
app.on('session-created', session => {
    session.webRequest.onBeforeRequest({urls: ['https://*/*', 'http://*/*']}, (_, reply) => reply({cancel: true}))
})
globalThis.fetch = async () => { throw new Error('离线测试') }
dialog.showOpenDialog = async (_, options) => {
    assert.equal(options.title, '选择插件压缩包')
    return {canceled: false, filePaths: [join(__dirname, '../package.zip')]}
}
dialog.showErrorBox = title => { console.error(title); app.exit(1) }
let tray
Tray.prototype.setContextMenu = menu => { tray = menu }

async function wait(check, label) {
    for (let i = 0; i < 150; i++) {
        const result = await check()
        if (result) return result
        await delay(60)
    }
    throw new Error('等待超时 ' + label)
}

async function exercise(main) {
    assert.equal(app.getPath('userData'), profile)
    const call = async method => {
        const result = await main.webContents.executeJavaScript('window.fdunav.host.plugins.' + method)
        assert.equal(result.ok, true, result.error)
        return result.data
    }
    const plugin = JSON.stringify(id)
    const widget = JSON.stringify(widgets[0].id)
    assert.deepEqual((await call('get()')).installed, [])
    const installed = (await call('installFromArchive()')).installed[0].manifest
    assert.equal(installed.id, id)
    assert.equal(installed.apiVersion, apiVersion)
    assert.equal(installed.version, version)
    const enabled = (await call('setEnabled(' + plugin + ', true)')).installed[0]
    assert.ok(enabled.enabled && !enabled.error)
    const created = once(app, 'browser-window-created')
    const state = await call('openWidget(' + plugin + ', ' + widget + ')')
    assert.ok(state.open && state.visible && !state.locked)
    const [, win] = await created
    const wc = win.webContents
    const frame = () => wc.mainFrame.frames.find(item => item.url.startsWith('fdunav-plugin://' + id + '/'))
    async function verify(locked) {
        const child = await wait(frame, '日历 iframe')
        await wait(() => child.executeJavaScript(`(() => {
            const root = document.querySelector('.desktop-calendar')
            const days = Array.from(document.querySelectorAll('.desktop-calendar-day-number'))
            const visible = root && root.getBoundingClientRect().height > 0 && days.length >= 28
            if (!visible || !root.innerText.includes('请先在 FduNav 主窗口登录。') || root.querySelector('[role=alert]')) return false
            return ${locked} ? root.classList.contains('is-locked') && root.innerText.includes('从托盘解锁') &&
                !root.querySelector('.desktop-calendar-quick') && days.every(day => day.disabled)
                : !root.classList.contains('is-locked') && !!root.querySelector('.desktop-calendar-appearance-trigger:enabled')
        })()`), locked ? '已锁定的只读日历' : '未锁定的日历')
        const context = await wc.executeJavaScript('window.fdunav.widgets.context()')
        assert.ok(context.ok && context.data.state.visible)
        assert.equal(context.data.state.locked, locked)
        assert.equal(await wc.executeJavaScript('document.querySelector("iframe.plugin-frame").inert'), locked)
        assert.equal(win.isVisible(), true)
        if (!locked) await wait(() => wc.executeJavaScript('!!document.querySelector(".plugin-drag-region")'), '恢复拖动区')
        return child
    }
    async function reload(locked) {
        const loaded = once(wc, 'did-finish-load')
        wc.reload()
        await loaded
        await verify(locked)
    }
    const unlocked = await verify(false)
    console.log('PASS 安装、启用、打开桌面日历与拖动区')
    await unlocked.executeJavaScript(`document.querySelector('.desktop-calendar-appearance-trigger').click()`)
    await wait(() => unlocked.executeJavaScript('!!document.querySelector("#desktop-calendar-campus")'), '打开设置')
    await unlocked.executeJavaScript(`(() => {
        const campus = document.querySelector('#desktop-calendar-campus')
        campus.value = 'fenglin'
        campus.dispatchEvent(new Event('change', {bubbles: true}))
        document.querySelector('.desktop-calendar-appearance-actions .primary-button').click()
    })()`)
    await wait(() => unlocked.executeJavaScript('!document.querySelector("#desktop-calendar-campus")'), '保存校区')
    await unlocked.executeJavaScript('document.querySelector(".desktop-calendar-window-actions .desktop-calendar-button").click()')
    await verify(true)
    await delay(5300)
    await verify(true)
    await reload(true)
    console.log('PASS 锁定、定时刷新、锁定状态重载仍显示日历')
    const group = tray.items.find(item => item.label === '桌面组件')
    const entry = group.submenu.items.find(item => item.label === widgets[0].title)
    const unlock = entry.submenu.items.find(item => item.label === '解锁')
    assert.ok(unlock?.enabled)
    unlock.click()
    await verify(false)
    await reload(false)
    console.log('PASS 托盘解锁、重新启用控件和拖动区、解锁状态重载')
    await frame().executeJavaScript(`document.querySelector('.desktop-calendar-appearance-trigger').click()`)
    await wait(() => frame().executeJavaScript('document.querySelector("#desktop-calendar-campus")?.value === "fenglin"'),
        '重载后读取已保存的校区')
    console.log('PASS 重载后保留天气校区')
}

app.on('browser-window-created', (_, win) => {
    win.setOpacity(0)
    win.setSkipTaskbar(true)
    win.show = () => win.showInactive()
    win.focus = () => {}
    win.webContents.setBackgroundThrottling(false)
})
app.once('browser-window-created', (_, main) => {
    main.hide()
    main.webContents.once('did-finish-load', () => {
        exercise(main).then(() => app.quit(), error => { console.error(error); app.exit(1) })
    })
})
require(join(host, 'out/main/index.js'))
