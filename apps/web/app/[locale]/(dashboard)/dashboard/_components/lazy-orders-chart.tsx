'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';

const OrdersChart = dynamic(() => import('./orders-chart').then((m) => m.OrdersChart), { ssr: false });

/** The chart library is the page's heaviest script: fetch and run it only once the chart is on screen. */
export function LazyOrdersChart(props: React.ComponentProps<typeof OrdersChart>) {
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      setSeen(true);
      observer.disconnect();
    });
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={box} className="min-h-[220px]">
      {seen && <OrdersChart {...props} />}
    </div>
  );
}
