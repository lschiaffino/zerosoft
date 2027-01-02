import { useTranslations } from 'next-intl';

/**
 * Groups (la lista de grupos) mientras llega del servidor. Sin esto, ir desde la bandeja (Ctrl+Alt+Shift+N o "Grupo
 * nuevo" del panel de chat nuevo) no cambiaba nada en pantalla ni en la barra de direcciones hasta tener la página
 * entera: con el servidor cargado, varios segundos sin respuesta. Ahora la página cambia en el momento.
 */
export default function GroupsListLoading() {
  const t = useTranslations('groups');
  return (
    <div className="ui-page" role="status" aria-label={t('common.loading')} data-testid="lines-list-loading">
      <div className="ui-loading-stack">
        <span className="ui-skeleton ui-skeleton-title" />
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className="ui-skeleton ui-skeleton-row" />
        ))}
      </div>
    </div>
  );
}
