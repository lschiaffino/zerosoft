import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-0515-lines-recurring-leap-day',
  date: '2027-01-02',
  title: {
    en: 'Lines: a recurring message on February 29 keeps repeating',
    es: 'Lines: un mensaje recurrente del 29 de febrero se sigue repitiendo',
    pt: 'Lines: uma mensagem recorrente de 29 de fevereiro continua se repetindo',
  },
  items: [
    {
      product: 'groups',
      en: 'A custom (cron) recurring message set for February 29 could not be saved ("it never runs"), and one that had already run on a leap day stopped for good. Now it waits for the next leap year, and the form shows those dates as the next runs.',
      es: 'Un mensaje recurrente personalizado (cron) para el 29 de febrero no se podía guardar ("no corre nunca"), y uno que ya había corrido un 29 de febrero se terminaba para siempre. Ahora espera al próximo año bisiesto, y el formulario muestra esas fechas como próximas corridas.',
      pt: 'Uma mensagem recorrente personalizada (cron) para 29 de fevereiro não podia ser salva ("nunca roda"), e uma que já tinha rodado num 29 de fevereiro acabava de vez. Agora ela espera o próximo ano bissexto, e o formulário mostra essas datas como próximas execuções.',
    },
  ],
} satisfies ChangelogEntry;
