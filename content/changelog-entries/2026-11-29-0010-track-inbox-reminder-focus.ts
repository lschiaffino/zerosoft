import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-track-inbox-reminder-focus',
  date: '2026-11-29',
  title: {
    en: 'Track: update reminders in the inbox panel keep J and K working',
    es: 'Track: los recordatorios de update en el panel de la bandeja no frenan J y K',
    pt: 'Track: lembretes de update no painel da caixa de entrada não travam J e K',
  },
  items: [
    {
      product: 'track',
      en: 'A reminder to post a project update opens the same way in the inbox panel whether you click it or reach it with J or K: the panel shows the Updates tab and scrolls to the composer without putting the cursor in it, so J and K keep moving through the inbox. Click the text box or Write update to write. Write update now also focuses the composer when the Updates tab is already open. On the project page the reminder still focuses the composer.',
      es: 'Un recordatorio para publicar el update de un project se abre igual en el panel de la bandeja si le hacés clic o llegás con J o K: el panel muestra la pestaña Updates y baja hasta el composer sin poner el cursor ahí, así J y K siguen moviéndose por la bandeja. Para escribir, hacé clic en el cuadro de texto o en Escribir update. Escribir update ahora también enfoca el composer cuando la pestaña Updates ya está abierta. En la página del project el recordatorio sigue enfocando el composer.',
      pt: 'Um lembrete para publicar o update de um project abre do mesmo jeito no painel da caixa de entrada, seja com clique ou com J ou K: o painel mostra a aba Updates e desce até o composer sem colocar o cursor nele, então J e K continuam navegando pela caixa de entrada. Para escrever, clique na caixa de texto ou em Escrever update. Escrever update agora também foca o composer quando a aba Updates já está aberta. Na página do project o lembrete continua focando o composer.',
    },
  ],
} satisfies ChangelogEntry;
