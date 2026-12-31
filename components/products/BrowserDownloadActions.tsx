import type { BrowserDownload } from '@/lib/browser-release';

/**
 * Botones de /app/browser. Con el zip del último release: "Descargar para Mac" y
 * "Todas las versiones". Si no se sabe cuál es el último (GitHub no respondió o
 * limitó la API anónima), los dos llevarían a la misma lista de releases: queda
 * un solo botón, "Todas las versiones", con una línea que dice por qué.
 */
export default function BrowserDownloadActions(props: {
  download: BrowserDownload;
  releasesUrl: string;
  labels: { download: string; releases: string; unavailable: string };
}) {
  const { download, releasesUrl, labels } = props;
  if (download.version === null) {
    return (
      <>
        <p className="wait-lead" data-testid="browser-download-unavailable">
          {labels.unavailable}
        </p>
        <div className="wait-actions">
          <a className="btn btn-primary" href={releasesUrl} data-testid="browser-releases" target="_blank" rel="noreferrer">
            {labels.releases}
          </a>
        </div>
      </>
    );
  }
  return (
    <div className="wait-actions">
      <a className="btn btn-primary" href={download.url} data-testid="browser-download" rel="noreferrer">
        {labels.download}
      </a>
      <a className="btn btn-secondary" href={releasesUrl} data-testid="browser-releases" target="_blank" rel="noreferrer">
        {labels.releases}
      </a>
    </div>
  );
}
