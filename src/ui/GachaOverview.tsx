import { useEffect, useMemo, useState } from 'react'
import {
  getGuideRoles,
  getWeaponIcons,
  type GachaRecord,
} from '../core/client'
import {
  computeFiveStarTimeline,
  computePoolStats,
  type PoolStats,
} from '../core/gacha-stats'

interface Props {
  records: GachaRecord[]
  onSelectPool: (type: number) => void
}

interface PoolDef {
  type: number
  name: string
  short: string
}

const NO_UP_POOLS = new Set([3, 4, 5, 6])
const WEAPON_POOLS = new Set([2, 9, 11, 13])

function grade(stats: PoolStats, type: number, upRate: number | null) {
  if (NO_UP_POOLS.has(type)) return { label: '欧非守恒', cls: 'steady' }
  const avg = stats.pity5.average
  if (avg === null) return { label: '暂无评级', cls: 'steady' }
  if (WEAPON_POOLS.has(type)) {
    if (avg <= 56) return { label: '尊贵欧皇', cls: 'legend' }
    if (avg <= 70) return { label: '小有欧气', cls: 'lucky' }
    if (avg >= 92) return { label: '非洲大酋', cls: 'unlucky' }
    return { label: '欧非守恒', cls: 'steady' }
  }
  if (avg <= 60 && (upRate ?? 0) >= 0.6) return { label: '大欧皇', cls: 'legend' }
  if (avg <= 66) return { label: '小有欧气', cls: 'lucky' }
  if (avg >= 95) return { label: '非洲大酋', cls: 'unlucky' }
  return { label: '欧非守恒', cls: 'steady' }
}

/** 头像格子：图片加载失败时回退为文字首字 */
function AvatarCell({ src, label, cls }: { src?: string; label: string; cls?: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <span className={`ov-avatar-inner ${cls || ''}`}>
      {src && !failed ? (
        <img src={src} alt={label} loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <span className="ov-avatar-fallback">{label.slice(0, 1)}</span>
      )}
    </span>
  )
}

function PoolCard({
  def,
  records,
  roleIcons,
  weaponIcons,
  onSelect,
}: {
  def: PoolDef
  records: GachaRecord[]
  roleIcons: Map<string, string>
  weaponIcons: Map<string, string>
  onSelect: () => void
}) {
  const stats = useMemo(() => computePoolStats(records, def.type), [records, def.type])
  const timeline = useMemo(() => computeFiveStarTimeline(records), [records])
  const up = timeline.filter((e) => e.offBanner === 'up').length
  const off = timeline.filter((e) => e.offBanner === 'off').length
  const upRate = up + off > 0 ? up / (up + off) : null
  const g = grade(stats, def.type, upRate)
  const isNoUp = NO_UP_POOLS.has(def.type)
  const isWeapon = WEAPON_POOLS.has(def.type)

  const perUp = up > 0 ? (stats.total / up).toFixed(1) : '—'
  const metric2Label = isNoUp ? '每金花费' : isWeapon ? '每UP武器' : '每UP角色'
  // 武器池 5★ 必为当期 UP，因此「每UP武器」= 平均出金抽数；
  // 角色池「每UP角色」= 总抽数 ÷ 不歪次数（含歪掉的沉没成本）。
  const metric2Value = isNoUp || isWeapon
    ? stats.pity5.average === null ? '暂无' : `${stats.pity5.average.toFixed(1)}抽`
    : perUp === '—' ? '暂无' : `${perUp}抽`
  const metric3Label = isNoUp ? '五星数' : isWeapon ? '五星数' : '不歪概率'
  const metric3Value = isNoUp
    ? String(stats.count5)
    : isWeapon
      ? String(stats.count5)
      : upRate === null ? '暂无' : `${Math.round(upRate * 100)}%`

  const iconFor = (resourceId: string, resourceType: string) =>
    resourceType === '武器' ? weaponIcons.get(resourceId) : roleIcons.get(resourceId)

  return (
    <section className={`ov-pool ov-pool-${def.type}`}>
      <div className="ov-pool-head">
        <div className="ov-pool-title">
          <span className={`ov-grade ov-grade-${g.cls}`}>{g.label}</span>
          <button className="ov-pool-name" onClick={onSelect} title={`查看${def.name}详情`}>{def.short}</button>
          <span className="ov-pool-type">{def.type <= 2 ? '活动' : def.type <= 6 ? '常驻/新手' : '其他'}</span>
        </div>
        <div className="ov-metrics">
          <div className="ov-metric">
            <strong>{stats.total}</strong>
            <span>总抽卡</span>
          </div>
          <div className="ov-metric">
            <strong>{metric2Value}</strong>
            <span>{metric2Label}</span>
          </div>
          <div className="ov-metric">
            <strong>{metric3Value}</strong>
            <span>{metric3Label}</span>
          </div>
        </div>
      </div>
      <div className="ov-grid">
        {stats.pity5.current > 0 && (
          <div className="ov-cell ov-cell-pending" title={`当前已垫 ${stats.pity5.current} 抽`}>
            <AvatarCell label="?" cls="ov-avatar-pending" />
            <span className="ov-cell-cost">{stats.pity5.current}</span>
          </div>
        )}
        {timeline.map((entry, i) => (
          <div className="ov-cell" key={`${entry.time}-${i}`} title={`${entry.name} · ${entry.time} · 花费 ${entry.cost} 抽`}>
            <AvatarCell
              src={iconFor(entry.resourceId, entry.resourceType)}
              label={entry.name}
              cls={entry.resourceType === '武器' ? 'ov-avatar-weapon' : ''}
            />
            <span className="ov-cell-cost">{entry.cost}</span>
            {entry.offBanner === 'off' && <span className="ov-cell-flag off">歪</span>}
          </div>
        ))}
        {!timeline.length && <p className="ov-empty">暂无五星出金记录</p>}
      </div>
    </section>
  )
}

export default function GachaOverview({ records, onSelectPool }: Props) {
  const [roleIcons, setRoleIcons] = useState<Map<string, string>>(new Map())
  const [weaponIcons, setWeaponIcons] = useState<Map<string, string>>(new Map())

  useEffect(() => {
    let cancelled = false
    getGuideRoles()
      .then((res) => {
        if (cancelled) return
        const map = new Map<string, string>()
        for (const role of res.data || []) {
          const zh = role.texts?.find((t) => t.language === 'zh-Hans')?.name
          if (role.cardPictureUrl) {
            map.set(String(role.roleGbId), role.cardPictureUrl)
            if (zh) map.set(zh, role.cardPictureUrl)
          }
        }
        setRoleIcons(map)
      })
      .catch(() => {})
    getWeaponIcons()
      .then((res) => {
        if (cancelled) return
        const map = new Map<string, string>()
        for (const [id, info] of Object.entries(res.icons || {})) {
          if (info?.icon) map.set(id, info.icon)
        }
        setWeaponIcons(map)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  // 只展示有记录的池子，按 type 排序，常驻/新手排在活动池之后
  const poolDefs = useMemo<PoolDef[]>(() => {
    const order: PoolDef[] = [
      { type: 1, name: '角色活动唤取', short: '角色池' },
      { type: 2, name: '武器活动唤取', short: '武器池' },
      { type: 3, name: '角色常驻唤取', short: '常驻角色池' },
      { type: 4, name: '武器常驻唤取', short: '常驻武器池' },
      { type: 5, name: '新手唤取', short: '新手池' },
      { type: 6, name: '新手自选唤取', short: '新手自选' },
      { type: 8, name: '角色新旅唤取', short: '角色新旅' },
      { type: 9, name: '武器新旅唤取', short: '武器新旅' },
      { type: 10, name: '角色联动唤取', short: '角色联动' },
      { type: 11, name: '武器联动唤取', short: '武器联动' },
      { type: 12, name: '角色忆旅唤取', short: '角色忆旅' },
      { type: 13, name: '武器忆旅唤取', short: '武器忆旅' },
    ]
    const present = new Set(records.map((r) => Number(r.cardPoolType)))
    return order.filter((p) => present.has(p.type))
  }, [records])

  const byPool = useMemo(() => {
    const map = new Map<number, GachaRecord[]>()
    for (const r of records) {
      const t = Number(r.cardPoolType) || 0
      if (!map.has(t)) map.set(t, [])
      map.get(t)!.push(r)
    }
    return map
  }, [records])

  return (
    <div className="gacha-overview">
      <div className="panel-head">
        <h3>按卡池总览</h3>
        <span className="badge">综合视图</span>
      </div>
      <p className="muted tiny">每个卡池独立统计保底与花费；首格「?」为当前垫抽数，「歪」表示活动池抽到常驻五星。</p>
      <div className="ov-pool-list">
        {poolDefs.map((def) => (
          <PoolCard
            key={def.type}
            def={def}
            records={byPool.get(def.type) || []}
            roleIcons={roleIcons}
            weaponIcons={weaponIcons}
            onSelect={() => onSelectPool(def.type)}
          />
        ))}
        {!poolDefs.length && <p className="muted">暂无抽卡记录</p>}
      </div>
    </div>
  )
}
