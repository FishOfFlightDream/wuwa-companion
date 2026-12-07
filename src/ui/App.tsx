import { useCallback, useEffect, useRef, useState } from 'react'
import type { AccountSnapshot } from '../core/types'
import {
  getSnapshot,
  syncSnapshot,
  listAccounts,
  setActiveAccount,
  removeAccount,
  TokenExpiredError,
  TOKEN_EXPIRED_EVENT,
  type PublicAccount,
} from '../core/client'
import { fetchSnapshot, loadCredentials } from '../core/api'
import Login from './Login'
import TeamPanel from './TeamPanel'
import GachaPanel from './GachaPanel'
import ToolsPanel from './ToolsPanel'
import Dashboard from './Dashboard'

type Tab = 'dashboard' | 'team' | 'gacha' | 'tools'

const TABS: { id: Tab; label: string }[] = [
  { id: 'dashboard', label: '总览' },
  { id: 'team', label: '配队' },
  { id: 'gacha', label: '抽卡' },
  { id: 'tools', label: '工具' },
]

export default function App() {
  const [accounts, setAccounts] = useState<PublicAccount[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [authed, setAuthed] = useState<boolean | null>(null)
  const [snapshot, setSnapshot] = useState<AccountSnapshot | null>(null)
  const [demoSnapshot, setDemoSnapshot] = useState<AccountSnapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [syncNote, setSyncNote] = useState('')
  const [error, setError] = useState('')
  const [tab, setTab] = useState<Tab>('dashboard')
  const [theme, setTheme] = useState<'dark' | 'light'>(() => (localStorage.getItem('wuwa-theme') as 'dark' | 'light') || 'dark')
  const [tokenExpiredOpen, setTokenExpiredOpen] = useState(false)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('wuwa-theme', theme)
  }, [theme])

  // 任意请求识别到 token 失效时，弹出重新登录提示
  useEffect(() => {
    const onExpired = () => setTokenExpiredOpen(true)
    window.addEventListener(TOKEN_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(TOKEN_EXPIRED_EVENT, onExpired)
  }, [])

  const loadAccounts = useCallback(async () => {
    try {
      const result = await listAccounts()
      setAccounts(result.accounts)
      setActiveId(result.activeId)
      setAuthed(result.accounts.length > 0)
    } catch {
      setAuthed(false)
    }
  }, [])

  useEffect(() => {
    loadAccounts()
  }, [loadAccounts])

  // 未登录时加载演示数据
  useEffect(() => {
    if (authed === false) {
      fetchSnapshot(loadCredentials())
        .then(setDemoSnapshot)
        .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
    }
  }, [authed])

  // 登录后从后端拉取真实账号数据
  const loadRealSnapshot = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await getSnapshot()
      if (result.error) throw new Error(result.error)
      setSnapshot(result)
    } catch (e) {
      if (e instanceof TokenExpiredError) return
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (authed === true) void loadRealSnapshot()
  }, [authed, loadRealSnapshot])

  // 强制同步：通知库洛刷新后再拉全量数据
  const handleSync = async () => {
    setSyncing(true)
    setSyncNote('')
    setError('')
    try {
      const result = await syncSnapshot()
      if (result.error) throw new Error(result.error)
      setSnapshot(result)
      setSyncNote(`已同步 · ${new Date(result.updatedAt).toLocaleTimeString('zh-CN')}`)
      setTimeout(() => setSyncNote(''), 5000)
    } catch (e) {
      if (e instanceof TokenExpiredError) return
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSyncing(false)
    }
  }

  // 自动同步：进入总览页时，若数据超过 30 分钟则静默同步一次
  const autoSynced = useRef(false)
  useEffect(() => {
    if (authed !== true || tab !== 'dashboard' || !snapshot || autoSynced.current) return
    const age = Date.now() - new Date(snapshot.updatedAt).getTime()
    if (age > 30 * 60 * 1000) {
      autoSynced.current = true
      void handleSync()
    }
  }, [authed, tab, snapshot])

  async function handleSwitch(id: string) {
    await setActiveAccount(id)
    await loadAccounts()
    setSnapshot(null)
    setLoading(true)
    try {
      const result = await getSnapshot()
      if (result.error) throw new Error(result.error)
      setSnapshot(result)
    } catch (e) {
      if (e instanceof TokenExpiredError) return
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  async function handleRemove(id: string) {
    await removeAccount(id)
    await loadAccounts()
    setSnapshot(null)
  }

  // token 失效：关闭弹窗并切换到登录页，清掉失效态的数据
  function handleTokenExpiredConfirm() {
    setTokenExpiredOpen(false)
    setAuthed(false)
    setSnapshot(null)
    setError('')
    setSyncNote('')
  }

  if (authed === null) {
    return <main className="container"><p className="muted">正在加载…</p></main>
  }

  return (
    <main className="container">
      {tokenExpiredOpen && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal-card" role="alertdialog" aria-modal="true" aria-labelledby="token-expired-title">
            <div className="modal-icon">⚠</div>
            <h2 id="token-expired-title">登录已失效</h2>
            <p className="muted">账号登录状态已过期或在其他设备被挤下线，请重新登录后继续使用。</p>
            <div className="modal-actions">
              <button className="primary full" onClick={handleTokenExpiredConfirm}>重新登录</button>
            </div>
          </div>
        </div>
      )}
      <header className="page-header">
        <div className="brand">
          <div className="brand-mark">◈</div>
          <div>
            <h1>鸣潮数据看板</h1>
            <p>Web 版 · 手机与电脑浏览器均可访问</p>
          </div>
        </div>
        <div className="header-actions">
          <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title="切换主题">
            {theme === 'dark' ? '☀' : '☾'}
          </button>
          {authed && (
            <>
              <button onClick={() => void loadRealSnapshot()} disabled={loading || syncing} title="重新读取已缓存的数据">
                {loading ? '读取中…' : '↻ 刷新'}
              </button>
              <button className="primary" onClick={() => void handleSync()} disabled={loading || syncing} title="通知库洛同步游戏数据后重新拉取（较慢）">
                {syncing ? '同步中…' : '⇅ 同步游戏数据'}
              </button>
            </>
          )}
          {authed && accounts.length > 0 && (
            <select value={activeId || ''} onChange={(e) => handleSwitch(e.target.value)}>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          )}
          {authed && activeId && (
            <button className="danger" onClick={() => handleRemove(activeId)}>退出登录</button>
          )}
        </div>
      </header>

      {!authed ? (
        <>
          <Login onSuccess={loadAccounts} />
          {error && <p className="error">{error}</p>}
          {demoSnapshot && <Dashboard snapshot={demoSnapshot} demo />}
        </>
      ) : (
        <>
          <nav className="tabs">
            {TABS.map((item) => (
              <button
                key={item.id}
                className={tab === item.id ? 'tab active' : 'tab'}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>
          {error && <p className="error">{error}</p>}
          {syncNote && <p className="sync-note">{syncNote}</p>}
          {syncing && <p className="muted">正在通知库洛同步游戏数据并重新拉取全部角色，约需十几秒…</p>}
          {tab === 'dashboard' && (
            loading && !snapshot
              ? <div className="panel"><p className="muted">正在从库街区拉取账号数据（首次需拉取全部角色详情，可能要十几秒）…</p></div>
              : <Dashboard snapshot={snapshot} />
          )}
          {tab === 'team' && <TeamPanel />}
          {tab === 'gacha' && <GachaPanel />}
          {tab === 'tools' && <ToolsPanel />}
        </>
      )}
    </main>
  )
}
