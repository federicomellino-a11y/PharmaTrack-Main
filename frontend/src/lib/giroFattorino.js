/* Il giro del fattorino: cosa fare adesso, cosa c'e' scritto, se il telefono
   ha davvero mandato tutto.

   Regole pure, senza React e senza rete: la dashboard e il dettaglio le
   usano, i test le provano una per una. Non e' un algoritmo di percorsi: e'
   la lettura delle fasce orarie che la farmacia ha gia' concordato.
*/

/** "09:30" o "09:30:00" -> minuti dalla mezzanotte. */
export function minutiDelGiorno(orario) {
  if (!orario) return Number.POSITIVE_INFINITY;
  const [ore, minuti] = String(orario).slice(0, 5).split(':').map(Number);
  if (!Number.isFinite(ore) || !Number.isFinite(minuti)) return Number.POSITIVE_INFINITY;
  return ore * 60 + minuti;
}

/** Il civico, per non far saltare la fila dentro la stessa via. */
function civicoDi(consegna) {
  const primo = String(consegna?.customer_address || '').split(',')[0];
  const trovato = primo.match(/(\d+)(?:\s*\/?\s*[a-zA-Z])?\s*$/);
  return trovato ? Number(trovato[1]) : null;
}

export const STATI_DA_FARE = ['assigned', 'picked_up', 'in_transit'];

/**
 * La consegna da fare adesso.
 *
 * Prima chi ha una fascia oraria (la piu' stretta vince), poi chi non ne ha;
 * a parita' di fascia il civico piu' basso, cosi' si cammina la via in fila.
 * Non guarda l'orologio: il fattorino puo' avere la fila gia' iniziata e deve
 * vedere lo stesso "prossima" anche se sono le 15.
 */
export function prossimaConsegna(consegne) {
  const daFare = (consegne || []).filter((consegna) => consegna && STATI_DA_FARE.includes(consegna.status));
  if (daFare.length === 0) return null;
  return [...daFare].sort((a, b) => {
    const fa = minutiDelGiorno(a.scheduled_time);
    const fb = minutiDelGiorno(b.scheduled_time);
    if (fa !== fb) return fa - fb;
    const ca = civicoDi(a);
    const cb = civicoDi(b);
    if (ca !== null && cb !== null && ca !== cb) return ca - cb;
    if (ca !== null && cb === null) return -1;
    if (ca === null && cb !== null) return 1;
    return String(a.delivery_id).localeCompare(String(b.delivery_id));
  })[0];
}

/**
 * Le note da leggere, una volta sola.
 *
 * La stessa indicazione puo' arrivare dal campo note della consegna e da una
 * nota del cliente: ripeterla due volte in schermo fa perdere tempo e fa
 * dubitare di aver letto bene.
 */
export function noteOperative(consegna) {
  const candidati = [consegna?.notes, consegna?.delivery_notes, consegna?.customer_notes, consegna?.note];
  const viste = new Set();
  const note = [];
  candidati.forEach((valore) => {
    if (valore === null || valore === undefined) return;
    String(valore)
      .split(/\r?\n/)
      .map((riga) => riga.trim())
      .filter((riga) => riga && riga !== '-' && riga.toLowerCase() !== 'nessuna nota')
      .forEach((riga) => {
        const chiave = riga.toLowerCase().replace(/\s+/g, ' ');
        if (viste.has(chiave)) return;
        viste.add(chiave);
        note.push(riga);
      });
  });
  return note;
}

/**
 * Lo stato della sincronizzazione, in tre parole: sincronizzato, in attesa,
 * errore. Il fattorino deve capire con un'occhiata se il telefono ha mandato
 * quello che ha fatto.
 */
export function statoDellaSincronizzazione({ online = true, inAttesa = 0, errore = null } = {}) {
  const quante = Number(inAttesa) || 0;
  if (errore) {
    return {
      chiave: 'errore',
      etichetta: 'Da riprovare',
      dettaglio: String(errore),
    };
  }
  if (!online) {
    return {
      chiave: 'attesa',
      etichetta: quante > 0 ? `In attesa · ${quante}` : 'Offline',
      dettaglio: 'Sei senza rete: le operazioni partono appena torna il segnale.',
    };
  }
  if (quante > 0) {
    return {
      chiave: 'attesa',
      etichetta: `In attesa · ${quante}`,
      dettaglio: quante === 1 ? '1 operazione da mandare' : `${quante} operazioni da mandare`,
    };
  }
  return {
    chiave: 'ok',
    etichetta: 'Sincronizzato',
    dettaglio: 'Tutto quello che hai fatto è arrivato in farmacia.',
  };
}
