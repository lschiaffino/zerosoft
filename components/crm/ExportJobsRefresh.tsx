'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** CRM › Exports: mientras haya un export en cola o armándose, vuelve a pedir la página cada 4 segundos. */
export default function ExportJobsRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, 4000);
    return () => window.clearInterval(id);
  }, [active, router]);
  return null;
}
