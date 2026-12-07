import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-crm-pipeline-settings-admins',
  date: '2026-12-07',
  title: {
    en: 'CRM: only owners and admins change pipelines and stages',
    es: 'CRM: solo owners y admins cambian pipelines y etapas',
    pt: 'CRM: só owners e admins mudam pipelines e etapas',
  },
  items: [
    {
      product: 'crm',
      en: 'Creating and renaming deal pipelines, adding and reordering stages, and changing a stage (name, probability, won or lost, days to rot, required properties) is now for owners and admins, as in HubSpot. Members still see every pipeline and its stages in CRM Settings › Sales, with the controls turned off, and the board no longer offers them "Add stage" or "Add pipeline". The API answers the same way, so a member cannot change them from a script or the assistant either.',
      es: 'Crear y renombrar pipelines de deals, sumar y ordenar etapas, y cambiar una etapa (nombre, probabilidad, ganado o perdido, días para estancarse, propiedades obligatorias) ahora es de owners y admins, como en HubSpot. Los miembros siguen viendo cada pipeline y sus etapas en Ajustes del CRM › Ventas, con los controles apagados, y el board ya no les ofrece "Agregar etapa" ni "Agregar pipeline". La API responde igual, así que un miembro tampoco los cambia desde un script ni desde el asistente.',
      pt: 'Criar e renomear pipelines de negócios, adicionar e reordenar etapas, e mudar uma etapa (nome, probabilidade, ganho ou perdido, dias para estagnar, propriedades obrigatórias) agora é de owners e admins, como no HubSpot. Os membros continuam vendo cada pipeline e suas etapas em Configurações do CRM › Vendas, com os controles desligados, e o quadro não oferece mais "Adicionar etapa" nem "Adicionar pipeline". A API responde igual, então um membro também não os muda por um script nem pelo assistente.',
    },
  ],
} satisfies ChangelogEntry;
