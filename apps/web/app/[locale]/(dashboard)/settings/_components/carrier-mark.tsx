/** A flat initials square standing in for a carrier's logo, which we don't ship. */
export function CarrierMark({ name }: { name: string }) {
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
      className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-[11px] font-semibold text-foreground"
    >
      {initials}
    </span>
  );
}
