// 极验 v4 行为验证：库街区 H5 发送短信前要求通过此验证。
// captchaId 来自库街区官网前端资源，验证流程照其官网实现复刻。

export interface ValidateResult {
  lot_number: string
  captcha_output: string
  pass_token: string
  gen_time: string
  [key: string]: string
}

interface GeeTestInstance {
  onReady: (cb: () => void) => GeeTestInstance
  onSuccess: (cb: () => void) => GeeTestInstance
  onFail: (cb: (e?: unknown) => void) => GeeTestInstance
  onError: (cb: (e?: unknown) => void) => GeeTestInstance
  onClose: (cb: (e?: unknown) => void) => GeeTestInstance
  showCaptcha: () => void
  getValidate: () => ValidateResult
}

declare global {
  interface Window {
    initGeetest4?: (
      config: { captchaId: string; product: string },
      cb: (instance: GeeTestInstance) => void,
    ) => void
  }
}

let scriptPromise: Promise<void> | null = null

function loadGeetest(): Promise<void> {
  if (window.initGeetest4) return Promise.resolve()
  if (scriptPromise) return scriptPromise
  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://static.geetest.com/v4/gt4.js'
    script.onload = () => resolve()
    script.onerror = () => {
      scriptPromise = null
      reject(new Error('极验脚本加载失败，请检查网络后重试'))
    }
    document.body.appendChild(script)
  })
  return scriptPromise
}

export async function runCaptcha(captchaId: string): Promise<ValidateResult> {
  await loadGeetest()
  if (!window.initGeetest4) throw new Error('极验初始化失败')
  return new Promise((resolve, reject) => {
    window.initGeetest4!({ captchaId, product: 'bind' }, (captcha) => {
      let settled = false
      const finish = (fn: () => void) => {
        if (settled) return
        settled = true
        fn()
      }
      captcha
        .onReady(() => captcha.showCaptcha())
        .onSuccess(() => finish(() => resolve(captcha.getValidate())))
        .onFail(() => finish(() => reject(new Error('验证未通过，请重试'))))
        .onError(() => finish(() => reject(new Error('验证出错，请重试'))))
        .onClose(() => finish(() => reject(new Error('验证已取消'))))
    })
  })
}
