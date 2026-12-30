import React from 'react';
import { Navigation, Phone } from 'lucide-react';

/* La barra in fondo: naviga, chiama, e l'azione che chiude la consegna.

   Prima il pulsante che conferma la consegna stava in fondo alla scheda, sotto
   mappa, indirizzo, telefono, note e pagamento: con una mano sola, per strada,
   era l'ultima cosa raggiungibile. Qui resta sempre sotto il pollice, sopra la
   barra di navigazione dell'app, e i due gesti rapidi (mappa e telefono)
   diventano due tasti tondi.
*/

export default function BarraAzioneFissa({
  principale = null,
  indirizzo = '',
  telefono = '',
  disabilitata = false,
}) {
  const Icona = principale?.icona;
  // Senza niente da fare la barra non deve restare come striscia vuota in
  // fondo allo schermo: con zero consegne assegnate non c'e' nessun gesto.
  if (!principale && !indirizzo && !telefono) return null;
  return (
    <div
      className="fixed inset-x-0 z-30 border-t border-zinc-800 bg-[#09090B]/95 px-3 pt-2 backdrop-blur"
      style={{ bottom: 'calc(62px + env(safe-area-inset-bottom))' }}
      data-testid="barra-azione-fissa"
    >
      <div className="mx-auto flex max-w-3xl items-center gap-2 pb-2">
        {indirizzo && (
          <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(indirizzo)}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Naviga con Google Maps"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-zinc-700 text-zinc-200"
            data-testid="barra-naviga"
          >
            <Navigation className="h-5 w-5" />
          </a>
        )}
        {telefono && (
          <a
            href={`tel:${telefono}`}
            aria-label={`Chiama ${telefono}`}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-zinc-700 text-zinc-200"
            data-testid="barra-chiama"
          >
            <Phone className="h-5 w-5" />
          </a>
        )}
        {principale && (
          <button
            type="button"
            onClick={principale.onClick}
            disabled={disabilitata || principale.disabilitata}
            className="flex h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-2xl bg-teal-500 px-4 text-base font-bold text-black disabled:opacity-60"
            data-testid={principale.testid || 'barra-azione-principale'}
          >
            {Icona && <Icona className="h-5 w-5 shrink-0" />}
            <span className="truncate">{principale.etichetta}</span>
          </button>
        )}
      </div>
    </div>
  );
}
