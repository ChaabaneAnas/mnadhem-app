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
      {panel}
    </>
  );
}
