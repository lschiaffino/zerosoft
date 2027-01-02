import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-crm-data-quality-alerts',
  date: '2027-01-02',
  title: {
    en: 'CRM: alerts when new data quality issues appear',
    es: 'CRM: avisos cuando aparecen problemas nuevos de calidad de datos',
    pt: 'CRM: avisos quando aparecem problemas novos de qualidade de dados',
  },
  items: [
    {
      product: 'crm',
      en: 'In CRM › Data quality, admins can turn on Alert me about new issues. Once an hour, if a kind of issue (extra spaces, emails in capitals, phones without country code, deals past their close date and the rest) or the duplicate contacts and companies grow, you get a notification with how many are new and a link to the list. It starts off, and you can add email in CRM settings › Notifications.',
      es: 'En CRM › Calidad de datos, los admins pueden prender Avisarme de problemas nuevos. Una vez por hora, si crece un tipo de problema (espacios de más, emails en mayúsculas, teléfonos sin código de país, deals con la fecha de cierre pasada y los demás) o los contactos y empresas duplicados, te llega un aviso con cuántos son nuevos y el link a la lista. Empieza apagado, y el email se suma en Ajustes del CRM › Avisos.',
      pt: 'Em CRM › Qualidade de dados, os admins podem ativar Me avisar de problemas novos. Uma vez por hora, se crescer um tipo de problema (espaços a mais, emails em maiúsculas, telefones sem código do país, negócios com a data de fechamento vencida e os demais) ou os contatos e empresas duplicados, você recebe um aviso com quantos são novos e o link para a lista. Começa desativado, e o email se ativa em Configurações do CRM › Avisos.',
    },
  ],
} satisfies ChangelogEntry;
