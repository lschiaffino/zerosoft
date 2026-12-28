import type { ReactNode } from 'react';
import TzDependent from '@/components/app/TzDependent';
import '@/styles/crm-meetings.css';

/** Reuniones del CRM: "hoy", "esta semana" y las horas dependen de la zona horaria. */
export default function MeetingsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <TzDependent />
    </>
  );
}
