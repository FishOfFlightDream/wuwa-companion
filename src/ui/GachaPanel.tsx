import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import {
  parseGachaLink,
  queryGacha,
  getClientGachaLink,
  saveGachaRecords,
  loadGachaRecords,
  type GachaRecord,
} from '../core/client'
import { parseGachaScreenshot, type GachaScreenshotSummary } from '../core/gacha-screenshot'
import GachaOverview from './GachaOverview'
import {
  GACHA_TYPES,
  assignRecordIds,
  computeFiveStarOverview,
  computeFiveStarTimeline,
  computeOffBannerSummary,
  computePoolStats,
  computeTypeDistribution,
  mergeGachaRecords,
} from '../core/gacha-stats'

const PAGE_SIZE = 20

function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

function fmtRate(rate: number) {
  return `${(rate * 100).toFixed(2)}%`
}

function fmtAvg(value: number | null) {
  return value === null ? '-' : value.toFixed(1)
}

export default function GachaPanel() {
  const [link, setLink] = useState('')
  const [records, setRecords] = useState<GachaRecord[]>([])
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const [localLoading, setLocalLoading] = useState(false)
  const [screenshotLoading, setScreenshotLoading] = useState(false)
  const [screenshot, setScreenshot] = useState<GachaScreenshotSummary | null>(null)
  const [activePool, setActivePool] = useState<number>(0)
  const [showDetail, setShowDetail] = useState(false)
  const [detailPage, setDetailPage] = useState(0)
  const [detailRank, setDetailRank] = useState<number>(0)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // 进入抽卡页时自动读取本地已保存的记录，刷新页面也能直接看到数据
  useEffect(() => {
    let cancelled = false
    loadGachaRecords('default')
      .then((result) => {
        if (!cancelled && result.list?.length) setRecords(result.list)
      })
      .catch(() => {
        // 本地无记录或读取失败时静默忽略，不影响后续导入
      })
    return () => { cancelled = true }
  }, [])

  const poolTypes = useMemo(() => {
    const present = new Set(records.map((r) => Number(r.cardPoolType)))
    return GACHA_TYPES.filter((g) => present.has(g.type))
  }, [records])

  const viewRecords = useMemo(
    () => (activePool === 0 ? records : records.filter((r) => Number(r.cardPoolType) === activePool)),
    [records, activePool],
  )

  const stats = useMemo(() => computePoolStats(viewRecords, activePool === 0 ? undefined : activePool), [viewRecords, activePool])
  const fiveOverview = useMemo(() => computeFiveStarOverview(viewRecords), [viewRecords])
  const timeline = useMemo(() => computeFiveStarTimeline(viewRecords), [viewRecords])
  const offSummary = useMemo(() => computeOffBannerSummary(timeline), [timeline])
  const typeDistribution = useMemo(() => computeTypeDistribution(viewRecords), [viewRecords])

  const fiveCharacters = useMemo(() => fiveOverview.filter((i) => i.resourceType === '角色'), [fiveOverview])
  const fiveWeapons = useMemo(() => fiveOverview.filter((i) => i.resourceType === '武器'), [fiveOverview])

  const dataRange = useMemo(() => {
    const times = records.map((r) => r.time || '').filter(Boolean).sort()
    return times.length ? { from: times[0], to: times[times.length - 1] } : null
  }, [records])

  const detailRecords = useMemo(() => {
    const filtered = detailRank
      ? viewRecords.filter((r) => Number(r.qualityLevel) === detailRank)
      : viewRecords
    return [...filtered].reverse()
  }, [viewRecords, detailRank])

  const pageCount = Math.max(1, Math.ceil(detailRecords.length / PAGE_SIZE))
  const pageItems = detailRecords.slice(detailPage * PAGE_SIZE, (detailPage + 1) * PAGE_SIZE)

  async function handleImport() {
    try {
      setLoading(true)
      setMessage('')
      const credentials = parseGachaLink(link)
      if (!credentials.recordId || !credentials.playerId || !credentials.serverId || !credentials.cardPoolId) {
        setMessage('链接中缺少必要参数，请在游戏内打开唤取记录后复制完整链接')
        return
      }

      setMessage('正在查询全部卡池记录…')
      const collected: GachaRecord[] = []
      let failed = 0

      for (const poolType of GACHA_TYPES) {
        const type = poolType.type
        const result = await queryGacha({ ...credentials, cardPoolType: type })
        if (result.code !== undefined && result.code !== 0 && result.code !== 200) {
          failed += 1
          continue
        }
        const payload = result.data
        const list: GachaRecord[] = Array.isArray(payload) ? payload : payload?.list || []
        if (list.length) {
          collected.push(...assignRecordIds(list, type))
        }
      }

      if (!collected.length) {
        setMessage(
          failed
            ? `查询失败 ${failed} 个卡池，链接可能已过期，请重新在游戏内打开唤取记录页`
            : '该链接未返回记录，可能已过期，请重新在游戏内打开唤取记录页后再试',
        )
        return
      }

      const local = await loadGachaRecords('default')
      const merged = mergeGachaRecords(local.list || [], collected)
      setRecords(merged)
      setActivePool(0)
      setDetailPage(0)
      const payload = { list: merged, updatedAt: Date.now() }
      await saveGachaRecords(credentials.playerId, payload)
      await saveGachaRecords('default', payload)
      const added = merged.length - (local.list?.length || 0)
      const pool1 = merged.filter((r) => Number(r.cardPoolType) === 1).length
      const pool2 = merged.filter((r) => Number(r.cardPoolType) === 2).length
      setMessage(
        `官方返回 ${collected.length} 条；本地累计 ${merged.length} 条（新增 ${added}）。角色活动 ${pool1} 抽 / 武器活动 ${pool2} 抽。十连同秒重复已保留，旧记录不会被覆盖。`,
      )
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setLoading(false)
    }
  }

  async function handleGetClientLink() {
    try {
      setLocalLoading(true)
      setMessage('')
      const result = await getClientGachaLink()
      if (!result.ok || !result.url) {
        setMessage(result.error || '未能从客户端日志中获取链接')
        return
      }
      setLink(result.url)
      setMessage(`已获取当前客户端的唤取记录链接（来源：${result.source || 'Client.log'}），点击「导入并分析」即可查询。`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setLocalLoading(false)
    }
  }

  async function handleScreenshot(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      setScreenshotLoading(true)
      setMessage('')
      const result = await parseGachaScreenshot(file)
      setScreenshot(result)
      setMessage(`已从截图识别 ${result.pools.length} 个卡池汇总，可在下方直接校对。`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setScreenshotLoading(false)
      event.target.value = ''
    }
  }

  function updateScreenshotPool(index: number, key: 'total' | 'average' | 'extra', raw: string) {
    setScreenshot((prev) => {
      if (!prev) return prev
      const value = raw.trim() === '' ? null : Number(raw)
      const pools = prev.pools.map((pool, i) =>
        i === index ? { ...pool, [key]: typeof value === 'number' && Number.isFinite(value) ? value : null } : pool,
      )
      return { ...prev, pools }
    })
  }

  function exportUigf() {
    const payload = {
      info: {
        uid: '132025124',
        lang: 'zh-cn',
        export_timestamp: Math.floor(Date.now() / 1000),
        export_app: 'wuwa-companion',
        wwgf_version: 'v0.1b',
        region_time_zone: 8,
      },
      list: records.map((record) => ({
        gacha_id: '0001',
        gacha_type: String(record.cardPoolType || ''),
        item_id: String(record.resourceId || ''),
        count: '1',
        time: record.time || '',
        name: record.name || '',
        item_type: record.resourceType || '',
        rank_type: String(record.qualityLevel || 0),
        id: record.id || '',
      })),
    }
    download('wuwa-gacha.uigf.json', JSON.stringify(payload, null, 2), 'application/json')
  }

  function exportCsv() {
    const rows = [
      ['时间', '卡池', '名称', '星级', '类型', 'ID'],
      ...records.map((r) => [
        r.time || '',
        String(r.cardPoolType || ''),
        r.name || '',
        String(r.qualityLevel || ''),
        r.resourceType || '',
        String(r.id || ''),
      ]),
    ]
    const csv = '\uFEFF' + rows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(',')).join('\n')
    download('wuwa-gacha.csv', csv, 'text/csv;charset=utf-8')
  }

  function exportHtml() {
    const poolsHtml = GACHA_TYPES.filter((g) => records.some((r) => Number(r.cardPoolType) === g.type))
      .map((g) => {
        const s = computePoolStats(records, g.type)
        return `<tr><td>${g.name}</td><td>${s.total}</td><td>${s.count5}</td><td>${fmtRate(s.rate5)}</td><td>${fmtAvg(s.pity5.average)}</td><td>${s.pity5.current}/${s.pity5.threshold}</td></tr>`
      })
      .join('')
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>鸣潮抽卡记录分析</title>
<style>body{font-family:system-ui;padding:24px;max-width:960px;margin:auto}table{width:100%;border-collapse:collapse;margin-bottom:20px}td,th{padding:8px;border-bottom:1px solid #ddd;text-align:left}.s5{color:#c2410c;font-weight:600}.s4{color:#7c3aed}h2{margin-top:28px}</style></head><body>
<h1>鸣潮抽卡记录分析</h1><p>共 ${stats.total} 抽 · 5★ ${stats.count5} · 4★ ${stats.count4} · 3★ ${stats.count3} · 5★率 ${fmtRate(stats.rate5)}</p>
<h2>各卡池统计</h2><table><tr><th>卡池</th><th>抽数</th><th>5★</th><th>5★率</th><th>平均出金</th><th>保底进度</th></tr>${poolsHtml}</table>
<h2>历史明细</h2><table><tr><th>时间</th><th>卡池</th><th>名称</th><th>星级</th><th>类型</th></tr>${records
      .slice()
      .reverse()
      .map(
        (r) =>
          `<tr class="s${r.qualityLevel || 0}"><td>${r.time || ''}</td><td>${r.cardPoolType || ''}</td><td>${r.name || ''}</td><td>${r.qualityLevel || ''}</td><td>${r.resourceType || ''}</td></tr>`,
      )
      .join('')}</table></body></html>`
    download('wuwa-gacha.html', html, 'text/html;charset=utf-8')
  }

  function renderFiveGrid(items: typeof fiveOverview, emptyText: string) {
    return (
      <div className="gacha-five-grid">
        {items.map((item) => (
          <div className="gacha-five-item" key={item.resourceId}>
            <span className="gacha-five-icon">{item.resourceType === '武器' ? '⚔' : '✦'}</span>
            <span className="gacha-five-name">{item.name}</span>
            <span className="gacha-five-count">×{item.count}</span>
          </div>
        ))}
        {!items.length && <p className="muted tiny">{emptyText}</p>}
      </div>
    )
  }

  return (
    <div className="panel">
      <div className="panel-head"><h2>抽卡分析</h2><span className="badge">唤取记录</span></div>
      <p className="muted">
        纯库街区 token 无法获取抽卡记录。请在游戏内打开「唤取 → 唤取记录」，复制链接后粘贴到下方；
        本机客户端已打开过唤取记录页时可直接点「获取链接」。导入的数据会保存在本地，下次打开页面自动读取；官方仅保留约 180 天记录。
      </p>
      <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={handleScreenshot} />
      <textarea
        value={link}
        onChange={(e) => setLink(e.target.value)}
        placeholder="粘贴唤取记录链接或 JSON 凭证"
        rows={3}
      />
      <div className="control-row">
        <button onClick={handleGetClientLink} disabled={localLoading || loading}>
          {localLoading ? '读取客户端日志中…' : '获取链接'}
        </button>
        <button onClick={() => fileInputRef.current?.click()} disabled={screenshotLoading || loading || localLoading}>
          {screenshotLoading ? '识别截图中…' : '截图导入统计'}
        </button>
        <button onClick={handleImport} disabled={loading || localLoading}>
          {loading ? '查询中…' : '导入并分析'}
        </button>
      </div>
      {message && <p className="login-message">{message}</p>}

      {screenshot && (
        <div className="screenshot-summary">
          <div className="panel-head">
            <h3>截图识别结果</h3>
            <span className="badge">可手动校对</span>
          </div>
          <p className="muted tiny">截图只能还原汇总数据，无法生成逐抽记录；识别不准可直接修改下面数字。</p>
          <div className="screenshot-grid">
            {screenshot.pools.map((pool, index) => (
              <div className="screenshot-pool" key={pool.name}>
                <strong>{pool.name}</strong>
                <label>
                  总抽数
                  <input type="number" value={pool.total ?? ''} onChange={(e) => updateScreenshotPool(index, 'total', e.target.value)} />
                </label>
                <label>
                  {pool.averageLabel}
                  <input type="number" step="0.1" value={pool.average ?? ''} onChange={(e) => updateScreenshotPool(index, 'average', e.target.value)} />
                </label>
                <label>
                  {pool.extraLabel}
                  <input type="number" step="0.1" value={pool.extra ?? ''} onChange={(e) => updateScreenshotPool(index, 'extra', e.target.value)} />
                </label>
              </div>
            ))}
          </div>
          <div className="control-row">
            <button onClick={() => download('wuwa-gacha-screenshot.json', JSON.stringify(screenshot, null, 2), 'application/json')}>导出截图摘要</button>
            <button className="ghost" onClick={() => setScreenshot(null)}>清除</button>
          </div>
        </div>
      )}

      {records.length > 0 && (
        <>
          <div className="gacha-tabs">
            <button className={activePool === 0 ? 'active' : ''} onClick={() => { setActivePool(0); setDetailPage(0) }}>
              综合
            </button>
            {poolTypes.map((pool) => (
              <button
                key={pool.type}
                className={activePool === pool.type ? 'active' : ''}
                onClick={() => { setActivePool(pool.type); setDetailPage(0) }}
              >
                {pool.short}
              </button>
            ))}
          </div>

          {dataRange && (
            <p className="muted tiny gacha-range">当前范围：{dataRange.from} ~ {dataRange.to}，共 {records.length} 条（本地累计）</p>
          )}

          <div className="gacha-stats">
            <div><span>总抽数</span><strong>{stats.total}</strong></div>
            <div><span>5★</span><strong className="s5">{stats.count5}</strong></div>
            <div><span>4★</span><strong className="s4">{stats.count4}</strong></div>
            <div><span>3★</span><strong>{stats.count3}</strong></div>
            <div><span>5★ 出率</span><strong>{fmtRate(stats.rate5)}</strong></div>
            <div><span>平均出金</span><strong>{fmtAvg(stats.pity5.average)}</strong></div>
          </div>

          {activePool === 0 && (
            <GachaOverview records={records} onSelectPool={(type) => { setActivePool(type); setDetailPage(0) }} />
          )}

          {activePool !== 0 && (<>
          <div className="gacha-pity-grid">
            <div className="gacha-pity-card">
              <div className="gacha-pity-head"><span>5★ 保底</span><strong>{stats.pity5.current} / {stats.pity5.threshold}</strong></div>
              <div className="gacha-pity-track"><div className="gacha-pity-fill s5" style={{ width: `${stats.pity5.progress * 100}%` }} /></div>
              <p className="muted tiny">距保底约 {stats.pity5.distance} 抽 · 已出 {stats.pity5.count} 次 · 平均 {fmtAvg(stats.pity5.average)} 抽/金</p>
            </div>
            <div className="gacha-pity-card">
              <div className="gacha-pity-head"><span>4★ 保底</span><strong>{stats.pity4.current} / {stats.pity4.threshold}</strong></div>
              <div className="gacha-pity-track"><div className="gacha-pity-fill s4" style={{ width: `${stats.pity4.progress * 100}%` }} /></div>
              <p className="muted tiny">距保底约 {stats.pity4.distance} 抽 · 已出 {stats.pity4.count} 次 · 平均 {fmtAvg(stats.pity4.average)} 抽/4★</p>
            </div>
          </div>

          <div className="gacha-two-col">
            <div className="gacha-section">
              <div className="panel-head"><h3>五星图鉴</h3><span className="badge">角色 {fiveCharacters.length} · 武器 {fiveWeapons.length}</span></div>
              <p className="muted tiny">角色</p>
              {renderFiveGrid(fiveCharacters, '该范围暂无五星角色')}
              <p className="muted tiny">武器</p>
              {renderFiveGrid(fiveWeapons, '该范围暂无五星武器')}
            </div>

            <div className="gacha-section">
              <div className="panel-head"><h3>歪 / 不歪</h3><span className="badge">角色活动池</span></div>
              <p className="muted tiny">武器活动池 5★ 必为当期 UP（无歪），不纳入此统计；常驻池不适用。</p>
              <div className="gacha-off-summary">
                <div><span>已判定</span><strong>{offSummary.total}</strong></div>
                <div><span>UP（不歪）</span><strong className="up">{offSummary.up}</strong></div>
                <div><span>歪</span><strong className="off">{offSummary.off}</strong></div>
                <div><span>歪率</span><strong>{fmtRate(offSummary.rate)}</strong></div>
              </div>
              <div className="gacha-dist" style={{ marginTop: 14 }}>
                <div className="gacha-dist-row">
                  <span>角色 / 武器</span>
                  <div className="gacha-dist-track">
                    <div className="gacha-dist-fill" style={{ width: `${stats.total ? (typeDistribution.find((d) => d.name === '角色')?.count || 0) / stats.total * 100 : 0}%` }} />
                  </div>
                  <strong>{typeDistribution.find((d) => d.name === '角色')?.count || 0}</strong>
                </div>
                <div className="gacha-dist-row">
                  <span>武器 / 其他</span>
                  <div className="gacha-dist-track">
                    <div className="gacha-dist-fill" style={{ width: `${stats.total ? (typeDistribution.find((d) => d.name === '武器')?.count || 0) / stats.total * 100 : 0}%` }} />
                  </div>
                  <strong>{typeDistribution.find((d) => d.name === '武器')?.count || 0}</strong>
                </div>
              </div>
            </div>
          </div>

          <div className="gacha-section">
            <div className="panel-head"><h3>五星出金顺序</h3><span className="badge">全部 {timeline.length} 金 · 由新到旧</span></div>
            <p className="muted tiny">「花费」为所属卡池内距上一次五星的抽数；角色活动池出常驻五星记为「歪」，出限定记为「UP」；武器活动池 5★ 必为 UP，无歪概念故记为「—」；常驻池同样不适用。顶部「?」为当前尚未出金的垫抽进度。</p>
            <div className="gacha-timeline">
              {stats.pity5.current > 0 && (
                <div className="gacha-timeline-item gacha-timeline-pending">
                  <span className="gacha-timeline-index">·</span>
                  <span className="gacha-timeline-dot pending" />
                  <span className="gacha-timeline-time">当前</span>
                  <strong className="gacha-timeline-name">?</strong>
                  <span className="gacha-timeline-pool muted tiny">{stats.name}</span>
                  <span className="gacha-timeline-cost">已垫 {stats.pity5.current} 抽</span>
                  <span className="gacha-timeline-badge na">进行中</span>
                </div>
              )}
              {timeline.map((item, index) => (
                <div className="gacha-timeline-item" key={`${item.time}-${index}`}>
                  <span className="gacha-timeline-index">{index + 1}</span>
                  <span className="gacha-timeline-dot" />
                  <span className="gacha-timeline-time">{item.time}</span>
                  <strong className="gacha-timeline-name">{item.name}</strong>
                  <span className="gacha-timeline-pool muted tiny">{item.poolName}</span>
                  <span className="gacha-timeline-cost">花费 {item.cost} 抽</span>
                  <span className={`gacha-timeline-badge ${item.offBanner === 'off' ? 'off' : item.offBanner === 'up' ? 'up' : 'na'}`}>
                    {item.offBanner === 'off' ? '歪' : item.offBanner === 'up' ? 'UP' : '—'}
                  </span>
                </div>
              ))}
              {!timeline.length && <p className="muted tiny">该范围暂无五星记录</p>}
            </div>
          </div>
          </>)}

          <div className="control-row">
            <button onClick={exportUigf} disabled={!records.length}>导出 UIGF</button>
            <button onClick={exportCsv} disabled={!records.length}>导出 CSV</button>
            <button onClick={exportHtml} disabled={!records.length}>导出 HTML 报告</button>
          </div>

          <div className="gacha-detail-toggle">
            <button onClick={() => setShowDetail((v) => !v)}>
              {showDetail ? '收起历史明细' : `展开历史明细（${viewRecords.length} 条）`}
            </button>
          </div>

          {showDetail && (
            <div className="gacha-detail">
              <div className="control-row">
                <button className={detailRank === 0 ? 'active' : ''} onClick={() => { setDetailRank(0); setDetailPage(0) }}>全部</button>
                <button className={detailRank === 5 ? 'active' : ''} onClick={() => { setDetailRank(5); setDetailPage(0) }}>5★</button>
                <button className={detailRank === 4 ? 'active' : ''} onClick={() => { setDetailRank(4); setDetailPage(0) }}>4★</button>
                <span className="muted tiny">共 {detailRecords.length} 条</span>
              </div>
              <div className="gacha-table">
                <table>
                  <thead><tr><th>时间</th><th>卡池</th><th>名称</th><th>星级</th><th>类型</th></tr></thead>
                  <tbody>
                    {pageItems.map((record, index) => (
                      <tr key={record.id || index} className={record.qualityLevel === 5 ? 's5' : record.qualityLevel === 4 ? 's4' : ''}>
                        <td>{record.time}</td>
                        <td>{record.cardPoolName || record.cardPoolType}</td>
                        <td>{record.name}</td>
                        <td>{record.qualityLevel}</td>
                        <td>{record.resourceType}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="gacha-pager">
                <button disabled={detailPage === 0} onClick={() => setDetailPage((p) => p - 1)}>上一页</button>
                <span>{detailPage + 1} / {pageCount}</span>
                <button disabled={detailPage >= pageCount - 1} onClick={() => setDetailPage((p) => p + 1)}>下一页</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
