import { useEffect, useState } from 'react'
import { getSignInInfo, doSignIn, getAutoSignSettings, setAutoSignSettings, type SignInResult, type AutoSignSettings } from '../core/client'
import Select from './Select'
import SigninCard from './SigninCard'

const MATERIALS: Record<string, { name: string; perCharacter: number }> = {
  '_group_boss': { name: '周本材料', perCharacter: 3 },
  'boss': { name: 'BOSS 掉落', perCharacter: 4 },
  'flower': { name: '区域特产', perCharacter: 4 },
  'credits': { name: '贝币', perCharacter: 100000 },
}

export default function ToolsPanel() {
  const [owned, setOwned] = useState(0)
  const [target, setTarget] = useState(0)
  const [signinInfo, setSigninInfo] = useState<SignInResult | null>(null)
  const [signinLoading, setSigninLoading] = useState(false)
  const [autoSign, setAutoSign] = useState<AutoSignSettings | null>(null)
  const [notice, setNotice] = useState('')
  const [reminder, setReminder] = useState(() => localStorage.getItem('wuwa-reminder') || 'off')
  const [reminderTime, setReminderTime] = useState(() => localStorage.getItem('wuwa-reminder-time') || '21:00')

  useEffect(() => {
    getAutoSignSettings().then(setAutoSign).catch(() => setAutoSign(null))
  }, [])

  async function toggleAutoSign() {
    if (!autoSign) return
    const next = !autoSign.enabled
    setAutoSign({ ...autoSign, enabled: next })
    try {
      setAutoSign(await setAutoSignSettings({ enabled: next }))
    } catch {
      setAutoSign({ ...autoSign }) // 回滚
    }
  }

  function updateReminder(value: string) {
    setReminder(value)
    localStorage.setItem('wuwa-reminder', value)
  }

  function updateReminderTime(value: string) {
    setReminderTime(value)
    localStorage.setItem('wuwa-reminder-time', value)
  }

  async function testNotification() {
    if (!('Notification' in window)) {
      setNotice('当前浏览器不支持通知')
      return
    }
    const permission = await Notification.requestPermission()
    if (permission === 'granted') {
      new Notification('鸣潮数据看板', { body: '体力提醒已启用' })
      setNotice('通知权限已授权')
    } else {
      setNotice('通知权限未授权')
    }
  }

  async function handleSignIn() {
    setSigninLoading(true)
    try {
      setSigninInfo(await doSignIn())
    } catch (error) {
      setSigninInfo({ ok: false, message: error instanceof Error ? error.message : String(error) })
    } finally {
      setSigninLoading(false)
    }
  }

  async function handleSignInInfo() {
    setSigninLoading(true)
    try {
      setSigninInfo(await getSignInInfo())
    } catch (error) {
      setSigninInfo({ ok: false, message: error instanceof Error ? error.message : String(error) })
    } finally {
      setSigninLoading(false)
    }
  }

  return (
    <div className="panel">
      <div className="panel-head"><h2>工具箱</h2><span className="badge">实用功能</span></div>

      <section className="section">
        <div className="section-title-row">
          <h3>自动签到</h3>
          <label className="toggle-wrap" title={autoSign ? `每天 ${autoSign.time} 自动签到` : '加载中…'}>
            <input type="checkbox" checked={autoSign?.enabled ?? false} onChange={toggleAutoSign} disabled={!autoSign} />
            <span className="toggle-track"><span className="toggle-thumb" /></span>
            <span className="toggle-label">自动</span>
          </label>
        </div>
        <p className="muted">
          同时完成「库街区社区签到」与「鸣潮游戏签到活动」，两项各自独立；仅调用库街区接口，不触碰游戏客户端。
          {autoSign && <> 开启后每天 <strong>{autoSign.time}</strong> 自动签到（服务需保持运行）。</>}
        </p>
        {autoSign?.lastRun && (
          <p className="muted tiny auto-sign-last">
            上次自动签到：{new Date(autoSign.lastRun).toLocaleString('zh-CN')}
            {autoSign.lastResult ? ` · ${autoSign.lastResult}` : ''}
          </p>
        )}
        <div className="control-row">
          <button onClick={handleSignInInfo} disabled={signinLoading}>查询签到状态</button>
          <button onClick={handleSignIn} disabled={signinLoading}>{signinLoading ? '请求中…' : '立即签到'}</button>
        </div>
        {signinInfo && (signinInfo.bbs || signinInfo.game) ? (
          <div className="signin-two">
            <SigninCard title="库街区社区签到" part={signinInfo.bbs} />
            <SigninCard title="鸣潮游戏签到活动" part={signinInfo.game} />
          </div>
        ) : signinInfo ? (
          <div className={`signin-result ${signinInfo.ok ? 'ok' : 'warn'}`}>
            <div className="signin-result-title">{signinInfo.message}</div>
          </div>
        ) : null}
      </section>

      <section className="section">
        <h3>养成材料缺口计算</h3>
        <p className="muted">输入当前持有与目标数量，估算升级所需材料。</p>
        <div className="control-row">
          <label>当前</label>
          <input value={owned} onChange={(e) => setOwned(Number(e.target.value) || 0)} inputMode="numeric" />
          <label>目标</label>
          <input value={target} onChange={(e) => setTarget(Number(e.target.value) || 0)} inputMode="numeric" />
        </div>
        <div className="material-list">
          {Object.values(MATERIALS).map((item) => (
            <div key={item.name}>
              {item.name}: <strong>{Math.max(0, target - owned) * item.perCharacter}</strong>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <h3>体力 / 活跃度提醒</h3>
        <div className="control-row">
          <label>提醒</label>
          <Select value={reminder} onChange={updateReminder}
            options={[{ value: 'off', label: '关闭' }, { value: 'on', label: '开启' }]} />
          <label>时间</label>
          <input type="time" value={reminderTime} onChange={(e) => updateReminderTime(e.target.value)} />
          <button onClick={testNotification}>测试通知</button>
        </div>
        {notice && <p className="muted tiny">{notice}</p>}
        <p className="muted tiny">提醒依赖浏览器通知权限；页面关闭时不会触发，长期提醒建议在服务端加定时任务。</p>
      </section>

      <section className="section">
        <h3>声骸毕业度对比</h3>
        <p className="muted">声骸评分与套装完整度基于当前接口返回的词条计算，评分规则为社区算法而非官方数值。</p>
        <p className="muted tiny">可在角色卡片中查看每个声骸的评分与套装。</p>
      </section>
    </div>
  )
}
