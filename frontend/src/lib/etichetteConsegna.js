// Le etichette rapide di una consegna: decise dalla farmacia in Impostazioni.
export const COLORI_ETICHETTA = {
  verde: { nome: 'Verde', chip: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400', punto: 'bg-emerald-500' },
  arancione: { nome: 'Arancione', chip: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400', punto: 'bg-amber-500' },
  rosso: { nome: 'Rosso', chip: 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-400', punto: 'bg-red-500' },
  blu: { nome: 'Blu', chip: 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-400', punto: 'bg-blue-500' },
  viola: { nome: 'Viola', chip: 'border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-400', punto: 'bg-violet-500' },
  grigio: { nome: 'Grigio', chip: 'border-slate-400/50 bg-slate-500/10 text-slate-700 dark:text-slate-300', punto: 'bg-slate-500' },
};

export const ETICHETTE_PREDEFINITE = [
  { id: 'ritirare-ricetta', nome: 'Ritirare ricetta', colore: 'verde' },
  { id: 'chiamare-arrivo', nome: "Chiamare all'arrivo", colore: 'arancione' },
  { id: 'solo-pomeriggio', nome: 'Solo pomeriggio', colore: 'viola' },
  { id: 'frigorifero', nome: 'Frigorifero', colore: 'blu' },
  { id: 'lasciare-portiere', nome: 'Lasciare al portiere', colore: 'grigio' },
];

export const etichetteDellaFarmacia = (settings) =>
  Array.isArray(settings?.etichette_consegna) ? settings.etichette_consegna : ETICHETTE_PREDEFINITE;

export const coloreEtichetta = (colore) => COLORI_ETICHETTA[colore] || COLORI_ETICHETTA.grigio;

export const nuovoIdEtichetta = () => `et_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
