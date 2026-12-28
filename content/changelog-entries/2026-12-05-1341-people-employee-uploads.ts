import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-1341-people-employee-uploads',
  date: '2026-12-05',
  title: {
    en: 'People: upload documents to your own profile',
    es: 'People: subí documentos a tu propia ficha',
    pt: 'People: envie documentos para o seu próprio perfil',
  },
  items: [
    {
      product: 'people',
      en: 'Anyone can now upload a document to the Documents tab of their own profile, like an ID, a tax form or a medical certificate (PDF, images or DOCX, up to 15 MB). Only that person and HR can open it. HR gets a notification and sees that the person uploaded it, and the person can delete what they uploaded. Deleting a document now asks for confirmation.',
      es: 'Ahora cualquiera puede subir un documento a la pestaña Documentos de su propia ficha, como un documento de identidad, un formulario de impuestos o un certificado médico (PDF, imágenes o DOCX, hasta 15 MB). Solo lo abren esa persona y HR. HR recibe un aviso y ve que lo subió la persona, y la persona puede borrar lo que subió. Borrar un documento ahora pide confirmación.',
      pt: 'Agora qualquer pessoa pode enviar um documento para a aba Documentos do próprio perfil, como um documento de identidade, um formulário de impostos ou um atestado médico (PDF, imagens ou DOCX, até 15 MB). Só essa pessoa e o RH podem abrir. O RH recebe um aviso e vê que a pessoa enviou, e a pessoa pode excluir o que enviou. Excluir um documento agora pede confirmação.',
    },
  ],
} satisfies ChangelogEntry;
