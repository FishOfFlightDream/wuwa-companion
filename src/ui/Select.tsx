import { useEffect, useRef, useState } from 'react'

export interface SelectOption {
  value: string
  label: string
  dot?: string
}

interface Props {
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  icon?: string
  title?: string
  className?: string
}

/** 自定义下拉：解决原生 select 在浏览器里样式简陋的问题 */
export default function Select({ value, onChange, options, icon, title, className = '' }: Props) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const current = options.find((o) => o.value === value)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  return (
    <div className={`select ${open ? 'open' : ''} ${className}`} ref={ref} title={title}>
      <button type="button" className="select-trigger" onClick={() => setOpen((v) => !v)}>
        {icon && <span className="select-icon">{icon}</span>}
        <span className="select-label">{current?.label || '全部'}</span>
        <span className="select-caret">▾</span>
      </button>
      {open && (
        <div className="select-menu" role="listbox">
          {options.map((o) => (
            <button
              type="button"
              key={o.value}
              role="option"
              aria-selected={o.value === value}
              className={`select-option${o.value === value ? ' active' : ''}`}
              onClick={() => { onChange(o.value); setOpen(false) }}
            >
              {o.dot && <span className="select-dot" style={{ background: o.dot }} />}
              <span>{o.label}</span>
              {o.value === value && <span className="select-check">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
