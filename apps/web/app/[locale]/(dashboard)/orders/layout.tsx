/**
 * `panel` shows an order's details over the list when opened from it, so the
 * list keeps its tab, scroll and loaded pages. Opened directly (a shared link,
 * a refresh), the same URL renders `[id]` as a full page instead.
 */
export default function OrdersLayout({
  children,
  panel,
}: {
  children: React.ReactNode;
  panel: React.ReactNode;
}) {
  return (
    <>
      {children}
      {/* The panel itself is a sheet, drawn outside this div. Inline here is only
          the section's loading skeleton, which Next gives every slot: hidden, or
          the list would show two. */}
      <div className="[&_[role=status]]:hidden">{panel}</div>
    </>
  );
}
