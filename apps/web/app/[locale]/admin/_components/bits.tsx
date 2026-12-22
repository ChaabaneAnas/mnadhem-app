'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import type { Lifecycle } from '../_lib';

/** Each state's colours, from the status variables in globals.css. */
export const LIFECYCLE_TONE: Record<Lifecycle, string> = {
  TRIAL: 'border-info-line bg-info-soft text-info',
  ACTIVE: 'border-success-line bg-success-soft text-accent',
  ENDING: 'border-warning-line bg-warning-soft text-warning',
  GRACE: 'border-caution-line bg-caution-soft text-caution',
  READ_ONLY: 'border-danger-line bg-danger-soft text-danger',
};

export function StatePill({ state }: { state: Lifecycle }) {
  const t = useTranslations('admin.lifecycle');
  return (
    <Badge variant="outline" className={LIFECYCLE_TONE[state]}>
      {t(state)}
    </Badge>
  );
}

/** A payment the merchant declared, waiting for an admin. */
export function PendingPill({ label }: { label: string }) {
  return (
    <Badge variant="outline" className="border-border bg-secondary text-muted-foreground">
      {label}
    </Badge>
  );
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold text-foreground">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}
