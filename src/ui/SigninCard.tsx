import type { SignInPart } from '../core/client'

/** 单个签到结果卡片（社区签到 / 游戏签到通用） */
export default function SigninCard({ title, part }: { title: string; part?: SignInPart }) {
  if (!part) return null
  const tone = !part.ok ? 'warn' : part.signed === true ? 'ok' : 'warn'
  return (
    <div className={`signin-result signin-card ${tone}`}>
      <div className="signin-card-head">
        <span className="signin-card-name">{title}</span>
        {part.signed === true && <span className="signin-tag signed">已签</span>}
        {part.signed === false && <span className="signin-tag pending">未签</span>}
      </div>
      <div className="signin-result-title">{part.message}</div>
      <div className="signin-result-detail">
        {part.reward && <span>奖励 <strong>{part.reward}</strong></span>}
        {part.days !== undefined && <span>本月已签 <strong>{part.days}</strong> 天</span>}
        {part.todayReward && <span>今日奖励 {part.todayReward.name} ×{part.todayReward.quantity}</span>}
        {part.makeUp ? <span>补签机会 {part.makeUp} 次</span> : null}
      </div>
    </div>
  )
}
