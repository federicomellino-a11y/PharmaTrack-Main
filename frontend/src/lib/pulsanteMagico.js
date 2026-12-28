/* Gli extra della scheda del Consegna veloce. Tutti spenti finche' la farmacia
   non li accende da Impostazioni: vivono in user.settings.pulsante. */
export const OPZIONI_PULSANTE = [
  { chiave: 'farmaci', nome: 'Farmaci nel sacchetto', dove: 'Letti da Winfarm, si vedono aprendo la consegna' },
  { chiave: 'etichetta', nome: 'Stampa etichetta', dove: 'Pulsante dopo la conferma: stampi solo se vuoi' },
  { chiave: 'fattorino', nome: 'Scelta del fattorino', dove: 'Nella scheda, con il tuo fattorino predefinito già scelto' },
];

export const opzioniPulsante = (user) => {
  const salvate = (user && user.settings && user.settings.pulsante) || {};
  return OPZIONI_PULSANTE.reduce((tutte, { chiave }) => ({ ...tutte, [chiave]: salvate[chiave] === true }), {});
};

const due = (n) => String(n).padStart(2, '0');

/** Giorno della consegna come lo vuole il server: oggi non si scrive, domani si'. */
export const dataConsegna = (giorno, adesso = new Date()) => {
  if (giorno !== 'domani') return null;
  const d = new Date(adesso.getFullYear(), adesso.getMonth(), adesso.getDate() + 1);
  return `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`;
};

/** I farmaci letti da Winfarm arrivano su una riga ("A; 2x B"): qui uno per riga. */
export const righeProdotti = (testo) => (testo || '').split(/\s*;\s*|\n/).map((r) => r.trim()).filter(Boolean);
