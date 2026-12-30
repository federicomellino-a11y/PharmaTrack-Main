/* Le cinque aree di Impostazioni, in un posto solo.

   Prima erano nove schede in fila (Farmacia, Consegne, Notifiche, Aspetto,
   Account, Piano, Integrazioni, Esporta, Altro): chi cercava "dove cambio la
   password" scorreva nove pillole. Le impostazioni non sono diminuite, sono
   state raccolte in cinque aree dal nome parlante.

   Questo file è l'elenco delle aree e di cosa contiene ognuna. Il test
   components/settings/__tests__/AreeImpostazioni.test.jsx controlla che ogni
   scheda presente in components/settings/ compaia qui: così una scheda nuova
   non può restare fuori e una vecchia non può sparire per sbaglio.
*/

export const AREE_IMPOSTAZIONI = [
  {
    valore: 'operativita',
    etichetta: 'Farmacia e operatività',
    descrizione: 'Dati della farmacia, orari e fasce di consegna, etichette, funzioni del banco.',
    schede: ['DatiFarmaciaCard', 'OrariConsegnaCard', 'EtichetteConsegnaCard', 'FunzioniCard'],
  },
  {
    valore: 'aspetto',
    etichetta: 'Notifiche e aspetto',
    descrizione: 'Avvisi, preferenze della dashboard, voci del menu e tema.',
    schede: ['NotificheCard', 'PreferenzeCard', 'MenuCard', 'AspettoCard'],
  },
  {
    valore: 'piano',
    etichetta: 'Piano e servizi',
    descrizione: 'Piano attivo, limiti e funzioni comprese.',
    schede: ['PianoCard', 'FunzioniProCard'],
  },
  {
    valore: 'dati',
    etichetta: 'Integrazioni e dati',
    descrizione: 'Consegna veloce, Winfarm ed esportazioni.',
    // PulsanteMagicoCard non sta qui: le impostazioni del programma vivono
    // nella pagina Integrazioni, accanto al programma che configurano.
    schede: ['EsportaCard'],
    schedeAltrove: [{ scheda: 'PulsanteMagicoCard', dove: '/integrations' }],
  },
  {
    valore: 'account',
    etichetta: 'Account e sicurezza',
    descrizione: 'Nome, contatti di assistenza e cancellazione dell’account.',
    schede: ['AccountCard'],
  },
];

/** Tutte le schede nominate nelle aree, in qualunque posto vivano. */
export function schedeDelleAree() {
  return AREE_IMPOSTAZIONI.flatMap((area) => [
    ...area.schede,
    ...(area.schedeAltrove || []).map((voce) => voce.scheda),
  ]);
}
