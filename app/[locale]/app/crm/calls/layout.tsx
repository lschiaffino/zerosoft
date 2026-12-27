import type { ReactNode } from 'react';
import TzDependent from '@/components/app/TzDependent';
import '@/styles/crm-meetings.css';

/** Llamadas del CRM: usan la tabla de Reuniones; "hoy", "esta semana" y las horas dependen de la zona horaria. */
export default function CallsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <TzDependent />
    </>
  );
}
