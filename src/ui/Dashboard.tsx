import { useMemo, useState } from 'react'
import type { AccountSnapshot, Character, TeamPreset } from '../core/types'
import { doSignIn, type SignInResult } from '../core/client'
import Select from './Select'
import SigninCard from './SigninCard'

interface Props {
  snapshot: AccountSnapshot | null
  demo?: boolean
}

type SortKey = 'level' | 'chain' | 'star' | 'skill' | 'name'

const ELEMENT_COLORS: Record<string, string> = {
  热熔: '#ff7043', 冷凝: '#4fc3f7', 导电: '#b388ff',
  气动: '#66d9a5', 湮灭: '#ef6ea8', 衍射: '#ffd166',
}
const elementColor = (el: string) => ELEMENT_COLORS[el] || '#9aa4b2'

const TEAM_KEY = 'wuwa-teams'

function loadTeams(roleId: string): TeamPreset[] {
  try {
    const all = JSON.parse(localStorage.getItem(TEAM_KEY) || '{}')
    return Array.isArray(all[roleId]) ? all[roleId] : []
  } catch { return [] }
}
function saveTeams(roleId: string, teams: TeamPreset[]) {
  try {
    const all = JSON.parse(localStorage.getItem(TEAM_KEY) || '{}')
    all[roleId] = teams
    localStorage.setItem(TEAM_KEY, JSON.stringify(all))
  } catch { /* ignore */ }
}

function StatBar({ label, cur, total, fullAt }: { label: string; cur: number; total: number; fullAt?: number }) {
  const percent = total > 0 ? Math.min(100, (cur / total) * 100) : 0
  const remain = fullAt ? fullAt - Math.floor(Date.now() / 1000) : 0
  const fullText = remain > 0
    ? `${Math.floor(remain / 3600)}小时${Math.floor((remain % 3600) / 60)}分后回满`
    : ''
  return (
    <div className="stat-bar">
      <div className="stat-bar-label"><span>{label}</span><span>{cur} / {total}</span></div>
      <div className="stat-bar-track"><div className="stat-bar-fill" style={{ width: `${percent}%` }} /></div>
      {fullText && <span className="stat-bar-hint">{fullText}</span>}
    </div>
  )
}

function ChainDots({ chain }: { chain: number }) {
  return (
    <span className="chain-dots" title={`共鸣链 ${chain}/6`}>
      {Array.from({ length: 6 }, (_, i) => (
        <span key={i} className={i < chain ? 'chain-dot active' : 'chain-dot'} />
      ))}
    </span>
  )
}

/** 养成进度：等级/突破/技能/共鸣链/声骸等级 的综合百分比（用于横向对比） */
function progressOf(c: Character): number {
  const parts = [
    Math.min(1, c.level / 90),
    Math.min(1, c.chain / 6),
    Math.min(1, (c.skillTotal || c.skills.reduce((s, k) => s + k.level, 0)) / 75),
    c.weapon ? Math.min(1, c.weapon.level / 90) * 0.5 + Math.min(1, c.weapon.resonance / 5) * 0.5 : 0,
    c.echoes.length ? c.echoes.reduce((s, e) => s + Math.min(1, e.level / 25), 0) / 5 : 0,
  ]
  return Math.round((parts.reduce((s, v) => s + v, 0) / parts.length) * 100)
}

function CharacterCard({ character, expanded, onToggle }: { character: Character; expanded: boolean; onToggle: () => void }) {
  const color = elementColor(character.element)
  const progress = progressOf(character)
  return (
    <article className={`hero-card${expanded ? ' expanded' : ''}`} style={{ '--el': color } as React.CSSProperties}>
      <div className="hero-portrait" onClick={onToggle}>
        {character.pic && <img src={character.pic} alt="" loading="lazy" />}
        <div className="hero-portrait-shade" />
        <div className="hero-rarity">{'★'.repeat(character.star || 0)}</div>
        <div className="hero-progress" title="养成进度">
          <div className="hero-progress-ring" style={{ background: `conic-gradient(${color} ${progress}%, rgba(255,255,255,.18) 0)` }}>
            <span>{progress}</span>
          </div>
        </div>
        <div className="hero-quick">
          <span className="hero-lv">Lv.{character.level}</span>
          <ChainDots chain={character.chain} />
        </div>
      </div>
      <div className="hero-info" onClick={onToggle}>
        <div className="hero-name-row">
          <strong>{character.name}</strong>
          <span className="hero-elements">{character.element} · {character.weaponType}</span>
        </div>
        <div className="hero-summary">
          {character.weapon ? (
            <span className="hero-weapon" title={`${character.weapon.name} Lv.${character.weapon.level} · 共鸣${character.weapon.resonance}阶`}>
              {character.weapon.icon && <img src={character.weapon.icon} alt="" />}
              {character.weapon.name} <em>Lv.{character.weapon.level}</em>
            </span>
          ) : <span className="muted">无武器</span>}
          <span className="hero-echo-count" title="声骸">◈ {character.echoes.length}/5</span>
        </div>
      </div>
      {expanded && (
        <div className="hero-detail">
          <div className="detail-block">
            <h4>面板属性</h4>
            <div className="stat-grid">
              {character.stats.map((stat) => (
                <div key={stat.name} className="stat-item"><span className="muted">{stat.name}</span><strong>{stat.value}</strong></div>
              ))}
            </div>
          </div>
          <div className="detail-block">
            <h4>技能</h4>
            <div className="skill-list">
              {character.skills.map((skill) => (
                <div key={skill.name} className="skill"><span>{skill.name}</span><span className="muted">{skill.type} · Lv.{skill.level}</span></div>
              ))}
            </div>
          </div>
          <div className="detail-block">
            <h4>声骸</h4>
            {character.echoes.length === 0 ? <p className="muted">暂无声骸数据</p> : (
              <div className="echo-list">
                {character.echoes.map((echo) => (
                  <div key={echo.id} className="echo">
                    <div className="echo-top">
                      <strong>{echo.icon && <img className="echo-icon" src={echo.icon} alt="" />}{echo.name}
                        <span className="muted"> COST {echo.cost} · Lv.{echo.level}</span></strong>
                    </div>
                    <p className="muted">{echo.set} · {echo.mainStat}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </article>
  )
}

function CharacterRow({ character, onSelect, selected }: { character: Character; onSelect: () => void; selected: boolean }) {
  const color = elementColor(character.element)
  return (
    <div className={`char-row${selected ? ' selected' : ''}`} onClick={onSelect} style={{ '--el': color } as React.CSSProperties}>
      <span className="row-el-dot" />
      <span className="row-name">{character.star === 5 && <b className="row-star">★</b>}{character.name}</span>
      <span className="row-muted">{character.element}·{character.weaponType}</span>
      <span>Lv.{character.level}</span>
      <span><ChainDots chain={character.chain} /></span>
      <span className="row-muted">{character.weapon?.name || '—'}</span>
      <span className="row-progress"><i style={{ width: `${progressOf(character)}%` }} /></span>
    </div>
  )
}

export default function Dashboard({ snapshot, demo }: Props) {
  const [expanded, setExpanded] = useState<string | null>(null)
  const [view, setView] = useState<'card' | 'list'>('card')
  const [search, setSearch] = useState('')
  const [element, setElement] = useState('all')
  const [star, setStar] = useState('all')
  const [weapon, setWeapon] = useState('all')
  const [chainFilter, setChainFilter] = useState('all')
  const [sort, setSort] = useState<SortKey>('level')
  const [teamMode, setTeamMode] = useState(false)
  const [editingTeam, setEditingTeam] = useState<string | null>(null)
  const [signinResult, setSigninResult] = useState<SignInResult | null>(null)
  const [signinLoading, setSigninLoading] = useState(false)

  async function handleSignIn() {
    setSigninLoading(true)
    try {
      setSigninResult(await doSignIn())
    } catch (error) {
      setSigninResult({ ok: false, message: error instanceof Error ? error.message : String(error) })
    } finally {
      setSigninLoading(false)
    }
  }

  const characters = snapshot?.characters || []
  const roleId = snapshot?.roleId || 'demo'
  const [teams, setTeamsState] = useState<TeamPreset[]>(() => loadTeams(roleId))
  const updateTeams = (next: TeamPreset[]) => { setTeamsState(next); saveTeams(roleId, next) }

  const elements = useMemo(() => Array.from(new Set(characters.map((c) => c.element))).filter(Boolean), [characters])
  const weapons = useMemo(() => Array.from(new Set(characters.map((c) => c.weaponType))).filter(Boolean), [characters])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = characters.filter((c) => {
      if (q && !`${c.name}${c.acronym || ''}`.toLowerCase().includes(q)) return false
      if (element !== 'all' && c.element !== element) return false
      if (star !== 'all' && c.star !== Number(star)) return false
      if (weapon !== 'all' && c.weaponType !== weapon) return false
      if (chainFilter === 'max' && c.chain < 6) return false
      if (chainFilter === 'none' && c.chain > 0) return false
      if (chainFilter === 'some' && (c.chain === 0 || c.chain === 6)) return false
      return true
    })
    const sorters: Record<SortKey, (a: Character, b: Character) => number> = {
      level: (a, b) => b.level - a.level || (b.star || 0) - (a.star || 0),
      chain: (a, b) => b.chain - a.chain || b.level - a.level,
      star: (a, b) => (b.star || 0) - (a.star || 0) || b.level - a.level,
      skill: (a, b) => (b.skillTotal || 0) - (a.skillTotal || 0) || b.level - a.level,
      name: (a, b) => a.name.localeCompare(b.name, 'zh-CN'),
    }
    return [...list].sort(sorters[sort])
  }, [characters, search, element, star, weapon, chainFilter, sort])

  // 按队伍分组：队伍成员按队伍顺序靠前，其余归为“未编队”
  const grouped = useMemo(() => {
    if (!teamMode || teams.length === 0) return [{ id: '__all', name: '', ids: filtered.map((c) => c.id) }]
    const byId = new Map(filtered.map((c) => [c.id, c]))
    const groups = teams.map((t) => ({
      id: t.id,
      name: t.name,
      ids: t.memberIds.filter((id) => byId.has(id)),
    }))
    const used = new Set(groups.flatMap((g) => g.ids))
    groups.push({ id: '__rest', name: '未编队', ids: filtered.filter((c) => !used.has(c.id)).map((c) => c.id) })
    return groups.filter((g) => g.ids.length > 0)
  }, [teamMode, teams, filtered])

  const charMap = useMemo(() => new Map(characters.map((c) => [c.id, c])), [characters])
  const activeFilters = [search, element, star, weapon, chainFilter].filter((v) => v && v !== 'all').length

  if (!snapshot) return <div className="panel"><p className="muted">登录后点击「总览」标签加载账号数据。</p></div>

  const addTeam = () => {
    const t = { id: `t${Date.now()}`, name: `队伍 ${teams.length + 1}`, memberIds: [] as string[] }
    updateTeams([...teams, t]); setEditingTeam(t.id)
  }
  const toggleTeamMember = (teamId: string, charId: string) => {
    updateTeams(teams.map((t) => {
      if (t.id !== teamId) {
        // 一个角色只属于一个队伍
        return { ...t, memberIds: t.memberIds.filter((id) => id !== charId) }
      }
      const has = t.memberIds.includes(charId)
      const memberIds = has ? t.memberIds.filter((id) => id !== charId) : [...t.memberIds, charId].slice(0, 4)
      return { ...t, memberIds }
    }))
  }

  return (
    <div>
      {demo && <p className="badge inline">演示数据</p>}
      <section className="card overview">
        <div className="overview-title">
          <h2>账号概览 · <span>{snapshot.name}</span></h2>
          <button className="overview-signin" onClick={handleSignIn} disabled={signinLoading}>
            <span className="signin-btn-icon">◈</span>
            {signinLoading ? '签到中…' : '一键签到'}
          </button>
        </div>
        <div className="overview-meta">
          <span>角色 {snapshot.characters.length}</span>
          <span>成就 {snapshot.meta?.achievementCount ?? '—'}</span>
          <span>数据坞 Lv.{String(snapshot.meta?.calabash?.level ?? '—')}</span>
          <span>联觉 Lv.{snapshot.level}</span>
          <span>世界等级 {snapshot.worldLevel}</span>
        </div>
        {signinResult && (signinResult.bbs || signinResult.game) ? (
          <div className="signin-two overview-signin-result">
            <SigninCard title="库街区社区签到" part={signinResult.bbs} />
            <SigninCard title="鸣潮游戏签到活动" part={signinResult.game} />
          </div>
        ) : signinResult ? (
          <div className={`signin-result ${signinResult.ok ? 'ok' : 'warn'} overview-signin-result`}>
            <div className="signin-result-title">{signinResult.message}</div>
          </div>
        ) : null}
        <h3 className="subhead">日常数据</h3>
        <div className="overview-grid">
          <StatBar label="结晶波片" {...snapshot.daily.energy} />
          <StatBar label="活跃度" {...snapshot.daily.liveness} />
          {snapshot.daily.storeEnergy && snapshot.daily.storeEnergy.total > 0 && (
            <StatBar label="结晶单质" {...snapshot.daily.storeEnergy} />
          )}
          {snapshot.daily.battlePass.filter((bp) => bp.total > 0).map((bp) => (
            <StatBar key={bp.name} label={bp.name} cur={bp.cur} total={bp.total} />
          ))}
        </div>
        <p className="muted updated">更新于 {new Date(snapshot.updatedAt).toLocaleString('zh-CN')}</p>
      </section>

      <div className="section-heading">
        <h2>角色 · {filtered.length}{filtered.length !== characters.length ? ` / ${characters.length}` : ''}</h2>
        <span className="muted">全维度养成数据</span>
      </div>

      <div className="filter-bar">
        <input className="search-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="⌕ 搜索角色名 / 拼音缩写" />
        <Select value={element} onChange={setElement} icon="◈" title="属性"
          options={[{ value: 'all', label: '全部属性' }, ...elements.map((e) => ({ value: e, label: e, dot: elementColor(e) }))]} />
        <Select value={star} onChange={setStar} icon="★" title="星级"
          options={[{ value: 'all', label: '全部星级' }, { value: '5', label: '五星' }, { value: '4', label: '四星' }]} />
        <Select value={weapon} onChange={setWeapon} icon="⚔" title="武器类型"
          options={[{ value: 'all', label: '全部武器' }, ...weapons.map((w) => ({ value: w, label: w }))]} />
        <Select value={chainFilter} onChange={setChainFilter} icon="◉" title="共鸣链"
          options={[{ value: 'all', label: '全部共鸣链' }, { value: 'max', label: '已满链' }, { value: 'some', label: '部分链' }, { value: 'none', label: '零链' }]} />
        <Select value={sort} onChange={(v) => setSort(v as SortKey)} icon="↕" title="排序"
          options={[{ value: 'level', label: '按等级' }, { value: 'chain', label: '按共鸣链' }, { value: 'star', label: '按星级' }, { value: 'skill', label: '按技能总级' }, { value: 'name', label: '按名称' }]} />
        <div className="view-toggle">
          <button className={view === 'card' ? 'active' : ''} onClick={() => setView('card')} title="卡片视图">▦</button>
          <button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')} title="列表视图">☰</button>
        </div>
        <button className={teamMode ? 'primary' : ''} onClick={() => setTeamMode((v) => !v)} title="按自定义队伍分组">
          队伍{teams.length > 0 ? ` (${teams.length})` : ''}
        </button>
        {activeFilters > 0 && <button className="ghost" onClick={() => { setSearch(''); setElement('all'); setStar('all'); setWeapon('all'); setChainFilter('all') }}>清除 {activeFilters}</button>}
      </div>

      {teamMode && (
        <div className="team-editor">
          <div className="team-editor-head">
            <strong>队伍编排</strong>
            <span className="muted">每队最多 4 人，同一角色只属于一个队伍 · 配置保存在本机浏览器</span>
            <button onClick={addTeam}>+ 新建队伍</button>
          </div>
          {teams.length === 0 && <p className="muted">还没有队伍，点「新建队伍」开始编排。</p>}
          <div className="team-list">
            {teams.map((t) => (
              <div key={t.id} className="team-block">
                <div className="team-block-head">
                  <input value={t.name} onChange={(e) => updateTeams(teams.map((x) => x.id === t.id ? { ...x, name: e.target.value } : x))} />
                  <span className="muted">{t.memberIds.length}/4</span>
                  <button className="danger" onClick={() => updateTeams(teams.filter((x) => x.id !== t.id))}>删除</button>
                </div>
                <div className="team-slots">
                  {t.memberIds.map((id) => {
                    const c = charMap.get(id)
                    return c ? <button key={id} className="team-slot filled" onClick={() => toggleTeamMember(t.id, id)}>
                      {c.icon && <img src={c.icon} alt="" />}{c.name} ✕
                    </button> : null
                  })}
                  {t.memberIds.length < 4 && <button className="team-slot empty" onClick={() => setEditingTeam(editingTeam === t.id ? null : t.id)}>+ 添加成员</button>}
                </div>
                {editingTeam === t.id && (
                  <div className="team-picker">
                    {characters.map((c) => (
                      <button key={c.id} className={t.memberIds.includes(c.id) ? 'picked' : ''} onClick={() => toggleTeamMember(t.id, c.id)} title={c.element}>
                        {c.icon && <img src={c.icon} alt="" />}{c.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {filtered.length === 0 && <p className="muted">没有符合条件的角色。</p>}

      {view === 'card' ? (
        grouped.map((g) => (
          <div key={g.id} className="char-group">
            {g.name && <h3 className="group-title">{g.name} <span className="muted">{g.ids.length}</span></h3>}
            <div className="character-grid">
              {g.ids.map((id) => {
                const c = charMap.get(id)
                return c ? <CharacterCard key={id} character={c} expanded={expanded === id} onToggle={() => setExpanded(expanded === id ? null : id)} /> : null
              })}
            </div>
          </div>
        ))
      ) : (
        <div className="char-table">
          <div className="char-row header"><span /><span>角色</span><span>属性·武器</span><span>等级</span><span>共鸣链</span><span>武器</span><span>养成度</span></div>
          {grouped.map((g) => (
            <div key={g.id}>
              {g.name && <h3 className="group-title">{g.name} <span className="muted">{g.ids.length}</span></h3>}
              {g.ids.map((id) => {
                const c = charMap.get(id)
                return c ? <CharacterRow key={id} character={c} selected={expanded === id} onSelect={() => setExpanded(expanded === id ? null : id)} /> : null
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
