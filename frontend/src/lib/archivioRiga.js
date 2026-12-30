/* La riga dell'archivio: cosa mostrare di un documento storico.

   Le consegne archiviate sono documenti, non solo promemoria: chi cerca una
   consegna di due mesi fa vuole sapere quanto è stata pagata, come è stata
   pagata e chi l'ha portata. Prima la scheda mostrava solo indirizzo, telefono
   e note, quindi il dato economico andava cercato altrove.
*/

import { paymentLabels } from './customers';

const VUOTO = '—';

/** L'importo come numero, se c'è: 0 è un importo valido, null no. */
export function importoConsegna(consegna) {
  const valore = consegna?.amount;
  if (valore === null || valore === undefined || valore === '') return null;
  const numero = Number(valore);
  return Number.isFinite(numero) ? numero : null;
}

/** "Contanti", "POS", "Altro"; senza metodo non si inventa niente. */
export function metodoPagamento(consegna) {
  const metodo = consegna?.payment_method;
  if (!metodo) return VUOTO;
  return paymentLabels[metodo] || 'Altro';
}

/** Il nome del fattorino: quello scritto nella consegna, altrimenti l'anagrafica. */
export function nomeFattorino(consegna, fattorini) {
  const scritto = consegna?.driver_name;
  if (scritto) return scritto;
  const id = consegna?.driver_id;
  if (!id) return VUOTO;
  const trovato = (fattorini || []).find((fattorino) => fattorino?.driver_id === id);
  return trovato?.name || VUOTO;
}

/**
 * Il totale incassato in una pagina di archivio: serve a dare un senso ai
 * filtri ("questo mese, contanti, 12 consegne, 148,50 €").
 */
export function totalePagina(consegne) {
  return (consegne || []).reduce((somma, consegna) => {
    const importo = importoConsegna(consegna);
    return somma + (importo || 0);
  }, 0);
}
