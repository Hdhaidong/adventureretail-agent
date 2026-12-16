import type { ReactNode } from 'react'

interface PageShellProps {
  title: string
  description?: string
  children?: ReactNode
}

/** 通用页面骨架：标题区 + 内容区 */
export function PageShell({ title, description, children }: PageShellProps) {
  return (
    <section className="page">
      <header className="page-header">
        <h1 className="page-title">{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </header>
      <div className="page-body">{children ?? <div className="page-placeholder">建设中</div>}</div>
    </section>
  )
}
