import { useState } from 'react'
import { login, sendSmsCode } from '../core/client'
import { runCaptcha } from '../core/geetest'

interface Props {
  onSuccess: () => void
}

export default function Login({ onSuccess }: Props) {
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [countdown, setCountdown] = useState(0)

  async function handleSend() {
    if (!/^\d{11}$/.test(phone)) {
      setMessage('请输入 11 位手机号')
      return
    }
    setSending(true)
    setMessage('')
    try {
      setMessage('正在发送…')
      let result = await sendSmsCode(phone)
      if (result.needCaptcha) {
        setMessage('请完成人机验证')
        const validate = await runCaptcha(result.captchaId || '')
        result = await sendSmsCode(
          phone,
          JSON.stringify({ captcha_id: result.captchaId, ...validate }),
        )
      }
      if (result.sent) {
        setMessage('验证码已发送，请查看短信')
        setCountdown(60)
        const timer = setInterval(() => {
          setCountdown((value) => {
            if (value <= 1) {
              clearInterval(timer)
              return 0
            }
            return value - 1
          })
        }, 1000)
      } else if (result.code === 242) {
        setMessage('发送过于频繁，请稍后再试')
      } else if (result.needCaptcha) {
        setMessage('人机验证未通过服务端校验，短信未发送。请到库街区官网/App 获取验证码后填入登录')
      } else {
        setMessage(`发送失败（${result.code}）：${result.msg || '未知原因'}`)
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setSending(false)
    }
  }

  async function handleLogin() {
    if (!/^\d{11}$/.test(phone) || !code.trim()) {
      setMessage('请填写手机号和验证码')
      return
    }
    setSubmitting(true)
    setMessage('')
    try {
      const result = await login(phone, code.trim())
      if (result.code === 200) {
        onSuccess()
      } else {
        setMessage(result.msg || '登录失败')
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="login-page">
      <div className="login-card card">
        <h1>鸣潮数据看板</h1>
        <p className="muted">使用手机号验证码登录库街区，凭据只保存在本机后端，不会上传第三方。</p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void handleLogin()
          }}
        >
          <label>手机号</label>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="11 位手机号"
            inputMode="numeric"
            autoComplete="tel"
          />
          <label>验证码</label>
          <div className="code-row">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="短信验证码"
              inputMode="numeric"
              autoComplete="one-time-code"
            />
            <button type="button" onClick={handleSend} disabled={sending || countdown > 0}>
              {countdown > 0 ? `${countdown}s` : sending ? '发送中…' : '获取验证码'}
            </button>
          </div>
          {message && <p className="login-message">{message}</p>}
          <button type="submit" className="primary full" disabled={submitting}>
            {submitting ? '登录中…' : '登录'}
          </button>
        </form>
        <p className="muted tiny">
          获取验证码需完成一次极验人机验证。若本地验证后仍收不到短信（极验绑定官方域名，本地可能校验失败），请改用兜底方式：到{' '}
          <a href="https://www.kurobbs.com/" target="_blank" rel="noreferrer">库街区官网</a>
          {' '}或库街区 App 点“获取验证码”，收到后把验证码填到这里登录即可（验证码通用）。
        </p>
        <p className="muted tiny">
          登录前请先在库街区 App 中退出该账号，并打开数据终端的对外展示开关；登录后不要再在 App 中登录同一账号，否则 token 会失效。
        </p>
      </div>
    </div>
  )
}
