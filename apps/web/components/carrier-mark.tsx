/** Carriers with a logo in `public/carriers`, by file name: "First Delivery" is `first-delivery.webp`. */
const LOGOS = new Set([
  'adex',
  'aramex',
  'best-delivery',
  'ciblex',
  'colissimo',
  'droppex',
  'first-delivery',
  'intigo',
  'jax',
  'navex',
  'x-delivery',
]);

/**
 * A carrier's logo, or its initials when we have none.
 * `sm` sits on a text line beside a tracking number, too small for a logo, so it is always initials.
 */
export function CarrierMark({ name, size = 'md' }: { name: string; size?: 'md' | 'sm' }) {
  const file = name.trim().toLowerCase().replace(/\s+/g, '-');
  if (size === 'md' && LOGOS.has(file)) {
    return (
      // Most logos are wide words, so the box is wider than tall. White, as they are drawn for it.
      <span className="flex h-9 w-18 shrink-0 items-center justify-center rounded-md border border-border bg-white p-1">
        {/* The name is always beside it. A few KB each, already sized: next/image would add nothing. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/carriers/${file}.webp`} alt="" className="max-h-full max-w-full object-contain" />
      </span>
    );
  }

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
          : 'flex h-9 w-18 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-[11px] font-semibold text-foreground'
      }
    >
      {initials}
    </span>
  );
}
