import { useEffect, useState } from 'react'
import { getGuideDetail, getGuideIntroductions, getGuideRoles, type GuideRole } from '../core/client'
import Select from './Select'

function RoleChip({ role }: { role: GuideRole }) {
  const name = role.texts?.find((t) => t.language === 'zh-Hans')?.name || role.roleGbId
  return (
    <span className="role-chip">
      {role.cardPictureUrl && <img src={role.cardPictureUrl} alt="" />}
      {name}
      <span className="muted">{'★'.repeat(role.star)}</span>
    </span>
  )
}

export default function TeamPanel() {
  const [roles, setRoles] = useState<GuideRole[]>([])
  const [selectedRole, setSelectedRole] = useState('')
  const [introductions, setIntroductions] = useState<{ id: number; name: string; source: string }[]>([])
  const [selectedIntro, setSelectedIntro] = useState<number | null>(null)
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof getGuideDetail>>['data'] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    getGuideRoles()
      .then((result) => {
        if (result.code === 200) {
          setRoles(result.data)
          setSelectedRole(result.data[0]?.roleGbId || '')
        }
      })
      .catch((e: unknown) => setError(String(e)))
  }, [])

  useEffect(() => {
    if (!selectedRole) return
    getGuideIntroductions(selectedRole)
      .then((result) => {
        if (result.code === 200) {
          const list = result.data.map((item) => ({
            id: item.id,
            name: item.baseTexts?.find((t) => t.language === 'zh-Hans')?.introductionName || `攻略 ${item.id}`,
            source: item.baseTexts?.find((t) => t.language === 'zh-Hans')?.introductionSource || '',
          }))
          setIntroductions(list)
          setSelectedIntro(list[0]?.id || null)
        }
      })
      .catch((e: unknown) => setError(String(e)))
  }, [selectedRole])

  useEffect(() => {
    if (!selectedIntro) return
    getGuideDetail(selectedIntro)
      .then((result) => {
        if (result.code === 200) setDetail(result.data)
      })
      .catch((e: unknown) => setError(String(e)))
  }, [selectedIntro])

  const zh = (items?: { language: string; name: string }[]) =>
    items?.find((item) => item.language === 'zh-Hans')?.name || ''

  return (
    <div className="panel">
      <div className="panel-head"><h2>配队建议 · 官方攻略站</h2><span className="badge">官方数据</span></div>
      <p className="muted">数据来自《鸣潮》游戏内攻略站，按角色与攻略作者提供。</p>
      {error && <p className="error">{error}</p>}
      <div className="control-row">
        <label>角色</label>
        <Select value={selectedRole} onChange={setSelectedRole} icon="◈"
          options={roles.map((role) => ({ value: role.roleGbId, label: role.texts?.find((t) => t.language === 'zh-Hans')?.name || role.roleGbId }))} />
        <label>攻略</label>
        <Select value={String(selectedIntro ?? '')} onChange={(v) => setSelectedIntro(Number(v))} icon="📖"
          options={introductions.map((intro) => ({ value: String(intro.id), label: `${intro.name} · ${intro.source}` }))} />
      </div>

      {detail && (
        <div className="guide-detail">
          <section className="section">
            <h3>推荐队友</h3>
            {detail.teammate?.items?.length ? (
              detail.teammate.items.map((item, index) => (
                <div key={index} className="team-rec">
                  <div className="team-rec-main">
                    <span className="team-rec-label">核心</span>
                    <div className="role-chips">{item.main && <RoleChip role={item.main} />}</div>
                  </div>
                  <div className="team-rec-spares">
                    <span className="team-rec-label">备选队友</span>
                    <div className="role-chips">
                      {item.spares?.map((role) => <RoleChip key={role.roleGbId} role={role} />)}
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <p className="muted">该攻略未提供配队数据</p>
            )}
          </section>

          <section className="section">
            <h3>武器推荐</h3>
            <div className="role-chips">
              {detail.weapon?.items?.map((item) => (
                <span key={zh(item.texts)} className="role-chip">
                  {'★'.repeat(item.star)} {zh(item.texts)}
                </span>
              ))}
            </div>
          </section>

          {detail.baseTexts?.[0]?.introductionDescription && (
            <section className="section">
              <h3>攻略正文</h3>
              <div
                className="guide-html"
                dangerouslySetInnerHTML={{ __html: detail.baseTexts[0].introductionDescription }}
              />
            </section>
          )}
        </div>
      )}
    </div>
  )
}
