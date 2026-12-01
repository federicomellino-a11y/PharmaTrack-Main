import React from 'react';
import { CheckCircle2, Loader2, AlertTriangle, Save } from 'lucide-react';

/* Lo stato del salvataggio, sempre visibile.

   Prima l'esito di un salvataggio era solo un fumetto che scompariva dopo
   qualche secondo: chi chiudeva la scheda o non guardava in quel momento non
   sapeva se la modifica era salvata, in corso o persa. Qui i tre stati hanno
   un posto fisso in cima alla pagina, con l'ora dell'ultimo salvataggio
   riuscito.
*/

const ASPETTO = {
  ok: {
    icona: CheckCircle2,
    classi: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  inCorso: {
    icona: Loader2,
    classi: 'border-primary/40 bg-primary/10 text-primary',
    animazione: 'animate-spin',
  },
  errore: {
    icona: AlertTriangle,
    classi: 'border-destructive/40 bg-destructive/10 text-destructive',
  },
  idle: {
    icona: CheckCircle2,
    classi: 'border-border bg-secondary/40 text-muted-foreground',
  },
  modifiche: {
    icona: Save,
    classi: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
};

const ora = (data) => (data instanceof Date
  ? data.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
  : null);

export default function StatoSalvataggio({ stato = 'idle', messaggio = '', alle = null }) {
  const aspetto = ASPETTO[stato];
  if (!aspetto) return null;
  const Icona = aspetto.icona;

  const testo = {
    idle: 'Nessuna modifica da salvare',
    ok: alle ? `Salvato alle ${ora(alle)}` : 'Salvato',
    inCorso: 'Salvataggio in corso…',
    errore: messaggio || 'Non salvato: riprova',
    modifiche: messaggio || 'Ci sono modifiche da salvare',
  }[stato];

  return (
    <div
      className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-sm ${aspetto.classi}`}
      data-testid="stato-salvataggio"
      data-stato={stato}
      role="status"
      aria-live="polite"
    >
      <Icona className={`w-4 h-4 mt-0.5 shrink-0 ${aspetto.animazione || ''}`} aria-hidden="true" />
      <span className="leading-snug">{testo}</span>
    </div>
  );
}
