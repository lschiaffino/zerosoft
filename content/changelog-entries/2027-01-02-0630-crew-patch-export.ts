import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-0630-crew-patch-export',
  date: '2027-01-02',
  title: {
    en: "Crew: take an agent's changes to your own computer",
    es: 'Crew: llevate los cambios de un agente a tu máquina',
    pt: 'Crew: leve as mudanças de um agente para o seu computador',
  },
  items: [
    {
      product: 'crew',
      en: 'Changes, in a task or a workspace, has a new "Use on your computer" button above the diff. It downloads the changes as a .patch file or copies them, and shows the git apply command to run from the repo\'s root folder. Once the pull request is open, it also shows the command that gets the branch from GitHub and switches to it. If the diff has binary files or hidden secrets, it tells you they won\'t come with the patch. Esc closes it.',
      es: 'Cambios, en una tarea o en un workspace, tiene un botón nuevo arriba del diff: "Usar en tu máquina". Baja los cambios como archivo .patch o los copia, y muestra el comando git apply para correr desde la carpeta raíz del repo. Con el pull request abierto, también muestra el comando que trae la rama de GitHub y te pasa a ella. Si el diff tiene archivos binarios o secretos tapados, te avisa que no vienen en el patch. Esc lo cierra.',
      pt: 'Alterações, numa tarefa ou num workspace, tem um botão novo acima do diff: "Usar no seu computador". Ele baixa as mudanças como arquivo .patch ou as copia, e mostra o comando git apply para rodar na pasta raiz do repo. Com o pull request aberto, mostra também o comando que traz o branch do GitHub e muda para ele. Se o diff tiver arquivos binários ou segredos ocultados, ele avisa que não vêm no patch. Esc fecha.',
    },
  ],
} satisfies ChangelogEntry;
