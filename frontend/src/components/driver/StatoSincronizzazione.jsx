import React from 'react';
import { CheckCircle2, CloudOff, AlertTriangle, RefreshCw } from 'lucide-react';

/* Lo stato della sincronizzazione, in una riga.

   Prima la dashboard calcolava quante operazioni erano in coda ma non lo
   mostrava da nessuna parte: il fattorino premeva "consegnata" senza sapere se
   la farmacia l'aveva ricevuto. Tre parole e un colore: sincronizzato, in
   attesa, da riprovare.
*/

const ASPETTO = {
  ok: {
    icona: CheckCircle2,
    classi: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  },
  attesa: {
    icona: CloudOff,
    classi: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  },
  errore: {
    icona: AlertTriangle,
    classi: 'border-red-500/40 bg-red-500/10 text-red-300',
  },
};

export default function StatoSincronizzazione({ stato, onRiprova, compatta = false }) {
  if (!stato) return null;
  const aspetto = ASPETTO[stato.chiave] || ASPETTO.attesa;
  const Icona = aspetto.icona;

  return (
    <div
      className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${aspetto.classi}`}
      data-testid="stato-sincronizzazione"
      data-stato={stato.chiave}
    >
      <Icona className="h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-tight">{stato.etichetta}</p>
        {!compatta && stato.dettaglio && (
          <p className="text-xs opacity-80 leading-tight">{stato.dettaglio}</p>
        )}
      </div>
      {stato.chiave !== 'ok' && onRiprova && (
        <button
          type="button"
          onClick={onRiprova}
          className="rounded-lg border border-current/40 px-2 py-1 text-xs font-semibold"
          data-testid="riprova-sincronizzazione"
        >
          <RefreshCw className="mr-1 inline h-3 w-3" />
          Riprova
        </button>
      )}
    </div>
  );
}
