/**
 * A flat initials square standing in for a carrier's logo, which we don't ship.
 * `sm` sits on a text line, beside a tracking number.
 */
export function CarrierMark({ name, size = 'md' }: { name: string; size?: 'md' | 'sm' }) {
  const initials =
    name
      .split(/[\s-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0])
      .join('')
      .toUpperCase() || '?';
  return (
    <span
      aria-hidden
      className={
        size === 'sm'
          ? 'flex h-4 min-w-4 shrink-0 items-center justify-center rounded-sm border border-border bg-muted px-0.5 text-[11px] leading-none font-semibold text-foreground'
          : 'flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-[11px] font-semibold text-foreground'
      }
    >
      {initials}
    </span>
  );
}
