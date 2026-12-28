import { getTranslations } from 'next-intl/server';
import { midSentence } from '@/lib/crm-object-text';
import { getRecord, listObjects, listRecords, recordsLinkedTo, type ObjectLinkEntity } from '@/lib/crm-objects';
import { assocLabelOptions, listAssociationLabels, objectLabelPair, objectLabelSide } from '@/lib/crm-assoc-labels';
import { filterByScope, type OwnerScope } from '@/lib/crm-visibility';
import AssociationPanel from './AssociationPanel';
import RecordCard from './RecordCard';
import { linkFromEntity, setLinkLabelsFromEntity, unlinkFromEntity } from './objectActions';

/**
 * Registros de objetos propios asociados a un contacto, empresa, deal, lead u
 * otro registro: una tarjeta plegable por objeto en la columna de
 * asociaciones. Sin objetos no muestra nada. Desde un registro, él mismo no se
 * ofrece para asociar. Con `readOnly` (sin permiso de edición sobre la ficha)
 * se ven los asociados pero no se ofrece agregar.
 */
export default async function RelatedObjectRecords({
  workspaceId,
  entity,
  entityId,
  scope,
  locale,
  readOnly = false,
}: {
  workspaceId: string;
  entity: ObjectLinkEntity;
  entityId: string;
  scope: OwnerScope;
  locale: string;
  readOnly?: boolean;
}) {
  const objects = await listObjects(workspaceId);
  if (!objects.length) return null;
  const t = await getTranslations({ locale, namespace: 'crm' });
  const [linkedAll, labels, self] = await Promise.all([
    recordsLinkedTo(workspaceId, entity, entityId),
    listAssociationLabels(workspaceId),
    entity === 'record' ? getRecord(workspaceId, entityId) : Promise.resolve(null),
  ]);
  const linked = filterByScope(linkedAll, scope);
  // Etiquetas de cada vínculo: las del objeto y, entre dos registros, también las del objeto de esta ficha.
  // Una pareada muestra el nombre de esta punta (objectLabelSide); entre dos registros del mismo objeto
  // depende de quién guardó el vínculo, así que cada fila lleva las suyas.
  const labelOptionsFor = (objectId: string, outgoing = false) =>
    [...new Set([objectId, ...(self ? [self.object_id] : [])])].flatMap((id) =>
      assocLabelOptions(objectLabelPair(id), labels, () => '', objectLabelSide(id, self?.object_id ?? null, objectId, outgoing)),
    );
  const blocks = await Promise.all(
    objects.map(async (o) => {
      const mine = linked.filter((r) => r.object_id === o.id);
      if (readOnly) return { o, mine, options: [] };
      const { rows } = await listRecords(workspaceId, o.id, { ownerScope: scope, sort: 'name', pageSize: 100 });
      return { o, mine, options: rows.filter((r) => r.id !== entityId && !mine.some((m) => m.id === r.id)) };
    }),
  );
  const labelProps = (objectId: string) => {
    const labelOptions = labelOptionsFor(objectId);
    return labelOptions.length ? { labelOptions, onSetLabel: setLinkLabelsFromEntity.bind(null, entity, entityId) } : {};
  };
  return (
    <>
      {blocks.map(({ o, mine, options }) => (
        <RecordCard
          key={o.id}
          id={`${entity}.object.${o.slug}`}
          label={t('objects.relatedTitle', { plural: o.plural })}
          count={mine.length}
          addLabel={options.length > 0 ? t('record.cards.add') : undefined}
          testId={`related-object-${o.slug}`}
        >
          <AssociationPanel
            records={mine.map((r) => ({
              id: r.id,
              name: r.name,
              href: `/app/crm/objects/${o.slug}/${r.id}`,
              labels: r.labels,
              ...(self && self.object_id === o.id && r.outgoing ? { labelOptions: labelOptionsFor(o.id, true) } : {}),
            }))}
            options={options.map((r) => ({ id: r.id, value: r.name }))}
            onAssociate={linkFromEntity.bind(null, entity, entityId)}
            onRemove={unlinkFromEntity.bind(null, entity, entityId)}
            {...labelProps(o.id)}
            addLabel={t('objects.pickRecord', { singular: midSentence(o.singular, locale) })}
            emptyLabel={t('objects.noRecords', { plural: midSentence(o.plural, locale) })}
            full={readOnly}
          />
        </RecordCard>
      ))}
    </>
  );
}
