import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { isWorkspaceAdmin, requireUser } from '@/lib/session';
import { listProducts } from '@/lib/crm-products';
import { getCrmSettings } from '@/lib/crm-currency';
import ProductQuickCreate from '@/components/crm/ProductQuickCreate';
import ProductsTable from '@/components/crm/ProductsTable';
import { ProductFolderBar, ProductFolderNav } from '@/components/crm/ProductFolders';
import { listProductFolders, productFolderCounts } from '@/lib/crm-product-folders';

export const dynamic = 'force-dynamic';

interface ProductsPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function one(v: string | string[] | undefined): string {
  return typeof v === 'string' ? v : '';
}

/** Catálogo de productos: lo que se agrega como line item a los deals. */
export default async function ProductsPage(props: ProductsPageProps) {
  const { locale } = await props.params;
  const sp = await props.searchParams;
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm' });

  const q = one(sp.q).trim();
  const showArchived = one(sp.archived) === '1';
  const active = showArchived ? undefined : true;
  const folders = await listProductFolders(user.id);
  // Carpeta abierta: `none` = sin carpeta; un id que no es del workspace vuelve a Todos.
  const folderParam = one(sp.folder);
  const openFolder = folders.find((f) => f.id === folderParam) ?? null;
  const folderKey = folderParam === 'none' ? 'none' : openFolder ? openFolder.id : 'all';
  const [{ rows, total }, counts, { baseCurrency }] = await Promise.all([
    listProducts(user.id, {
      q: q || undefined,
      active,
      folder: folderKey === 'all' ? undefined : folderKey,
      pageSize: 200,
    }),
    productFolderCounts(user.id, { active }),
    getCrmSettings(user.id),
  ]);
  const allCount = [...counts.values()].reduce((a, b) => a + b, 0);
  const folderName = new Map(folders.map((f) => [f.id, f.name]));
  // El catálogo es de todo el workspace: lo editan el dueño y los admins; el resto lo consulta.
  const canEdit = isWorkspaceAdmin(user);

  return (
    <div className="app-page">
      <div className="page-head">
        <div>
          <h1 className="app-title">{t('products.title')}</h1>
          <p className="muted app-sub">{t('products.subtitle')}</p>
        </div>
        {canEdit && (
          <ProductQuickCreate
            defaultCurrency={baseCurrency}
            folders={folders.map((f) => ({ id: f.id, name: f.name }))}
            defaultFolderId={openFolder?.id ?? null}
          />
        )}
      </div>

      <div className="crm-lists-layout">
        <ProductFolderNav
          folders={folders.map((f) => ({
            id: f.id,
            name: f.name,
            count: counts.get(f.id) ?? 0,
          }))}
          active={folderKey}
          allCount={allCount}
          unfiledCount={counts.get(null) ?? 0}
          canEdit={canEdit}
          q={q}
          showArchived={showArchived}
        />
        <div className="crm-lists-main">
          {folderKey !== 'all' && (
            <ProductFolderBar
              key={folderKey}
              folder={openFolder ? { id: openFolder.id, name: openFolder.name } : null}
              canEdit={canEdit}
              q={q}
              showArchived={showArchived}
            />
          )}
          <form className="prod-toolbar" method="get">
            <input
              className="input"
              type="search"
              name="q"
              defaultValue={q}
              placeholder={t('products.search')}
              aria-label={t('products.search')}
            />
            {showArchived && <input type="hidden" name="archived" value="1" />}
            {folderKey !== 'all' && <input type="hidden" name="folder" value={folderKey} />}
            <Link
              href={{
                pathname: '/app/crm/products',
                query: {
                  ...(q ? { q } : {}),
                  ...(folderKey !== 'all' ? { folder: folderKey } : {}),
                  ...(showArchived ? {} : { archived: '1' }),
                },
              }}
              className="link-btn"
            >
              {showArchived ? t('products.hideArchived') : t('products.showArchived')}
            </Link>
            <span className="mono muted prod-count">{t('common.results', { count: total })}</span>
          </form>

          {rows.length === 0 ? (
            <div className="empty-state">
              <p className="empty-zeros mono" aria-hidden>
                0 0 0 0 0 0 0
              </p>
              <h2>
                {q
                  ? t('products.emptySearch')
                  : folderKey !== 'all' && allCount > 0
                    ? t('products.folders.emptyTitle')
                    : t('products.emptyTitle')}
              </h2>
              <p className="muted">
                {folderKey !== 'all' && allCount > 0 && !q
                  ? canEdit && folderKey !== 'none'
                    ? t('products.folders.emptyBody')
                    : t('products.folders.emptyBodyView')
                  : t('products.emptySub')}
              </p>
            </div>
          ) : (
            <ProductsTable
              rows={rows.map((p) => ({
                id: p.id,
                name: p.name,
                sku: p.sku,
                description: p.description,
                price: p.price,
                currency: p.currency,
                prices: p.prices,
                recurring: p.recurring,
                tax_pct: p.tax_pct,
                unit_cost: p.unit_cost,
                folder_id: p.folder_id && folderName.has(p.folder_id) ? p.folder_id : null,
                folder_name: (p.folder_id && folderName.get(p.folder_id)) || null,
                active: p.active,
              }))}
              folders={folders.map((f) => ({ id: f.id, name: f.name }))}
              showFolder={folderKey === 'all'}
              locale={locale}
              defaultCurrency={baseCurrency}
              canEdit={canEdit}
            />
          )}
        </div>
      </div>
    </div>
  );
}
