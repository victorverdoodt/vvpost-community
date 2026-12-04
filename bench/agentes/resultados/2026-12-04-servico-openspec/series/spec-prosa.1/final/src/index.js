import { criarServidor } from './servidor.js';

const porta = Number(process.env.PORT) || 3000;

criarServidor().listen(porta, () => {
  console.log(`Agenda API ouvindo na porta ${porta}`);
});
