import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-0240-crm-member-access',
  date: '2026-12-23',
  title: {
    en: 'CRM: access levels for one person',
    es: 'CRM: niveles de acceso para una persona',
    pt: 'CRM: níveis de acesso para uma pessoa',
  },
  items: [
    {
      product: 'crm',
      en: 'In CRM settings › Access, admins can now give one member other levels than everyone else, as HubSpot does with the permissions of a single user: for example, a sales lead who sees every record while the rest see only their own, or a new hire who sees everything but deletes nothing. Seeing, editing and deleting are set separately, anything not set follows the levels for everyone, and editing and deleting never go beyond what that person sees. It applies in lists, record pages, search, reports and the API keys that person creates, and each change is in the audit log.',
      es: 'En Ajustes del CRM › Acceso, los admins ahora pueden darle a un member otros niveles que al resto, como hace HubSpot con los permisos de un solo usuario: por ejemplo, un líder de ventas que ve todos los registros mientras los demás ven solo los suyos, o alguien que recién entra y ve todo pero no borra nada. Ver, editar y borrar se eligen por separado, lo que no se elige sigue los niveles de todos, y editar y borrar nunca pasan de lo que esa persona ve. Vale en listados, fichas, búsqueda, reportes y las API keys que crea esa persona, y cada cambio queda en el registro de auditoría.',
      pt: 'Em Configurações do CRM › Acesso, os admins agora podem dar a um member outros níveis que aos demais, como o HubSpot faz com as permissões de um só usuário: por exemplo, um líder de vendas que vê todos os registros enquanto os outros veem só os seus, ou alguém recém-chegado que vê tudo mas não exclui nada. Ver, editar e excluir são escolhidos separadamente, o que não for escolhido segue os níveis de todos, e editar e excluir nunca passam do que essa pessoa vê. Vale em listagens, páginas de registro, busca, relatórios e nas chaves de API que essa pessoa cria, e cada mudança fica no registro de auditoria.',
    },
  ],
} satisfies ChangelogEntry;
