import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-0000-crm-audit-record-edits',
  date: '2026-12-20',
  title: {
    en: 'CRM: the audit log records single-record edits and workflow changes',
    es: 'CRM: el registro de auditoría anota las ediciones de un registro y los cambios de los workflows',
    pt: 'CRM: o registro de auditoria anota as edições de um registro e as mudanças dos workflows',
  },
  items: [
    {
      product: 'crm',
      en: 'CRM › Audit log now shows each edit to a contact, company or deal made from its page, the preview, the table, the board or the API: who did it, which properties changed (up to three by name, then how many more) and a link to the record. Saving without changing anything leaves no entry. Property changes made by workflows (update a property, copy a value, rotate the owner) appear with the workflow as the author and how many records it changed, only when a value actually changed. Both are under the Records tab.',
      es: 'CRM › Registro de auditoría ahora muestra cada edición de un contacto, una empresa o un deal hecha desde la ficha, la vista previa, la tabla, el tablero o la API: quién fue, qué propiedades cambiaron (hasta tres con su nombre y después cuántas más) y un link al registro. Guardar sin cambiar nada no deja fila. Los cambios de propiedades que hacen los workflows (actualizar una propiedad, copiar un valor, rotar el owner) aparecen con el workflow como autor y cuántos registros cambió, solo cuando un valor cambió de verdad. Los dos están en la pestaña Registros.',
      pt: 'CRM › Registro de auditoria agora mostra cada edição de um contato, uma empresa ou um negócio feita pela página do registro, a pré-visualização, a tabela, o quadro ou a API: quem fez, quais propriedades mudaram (até três pelo nome e depois quantas mais) e um link para o registro. Salvar sem mudar nada não deixa linha. As mudanças de propriedades que os workflows fazem (atualizar uma propriedade, copiar um valor, rodar o responsável) aparecem com o workflow como autor e quantos registros ele mudou, só quando um valor mudou de verdade. Os dois ficam na aba Registros.',
    },
  ],
} satisfies ChangelogEntry;
