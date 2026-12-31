import type { ReactNode } from 'react';

export function PageHeader({
  title,
  description,
  meta,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  /** عنوان کوچک بالای سرصفحه */
  eyebrow?: ReactNode;
}) {
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? <div className="eyebrow mb-1.5">{eyebrow}</div> : null}
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-[1.45rem] font-bold leading-tight text-ink-900">{title}</h1>
          {meta}
        </div>
        {description ? (
          <p className="mt-1.5 text-[0.82rem] leading-relaxed text-steel-500">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
