import React, { useMemo } from 'react';
import { Check } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { coloreEtichetta, etichetteDellaFarmacia } from '@/lib/etichetteConsegna';

// Le etichette decise in Impostazioni > Consegne.
const useEtichette = () => {
  const { user } = useAuth();
  return useMemo(() => etichetteDellaFarmacia(user?.settings), [user]);
};

export default function EtichetteSelettore({ scelte = [], onCambia }) {
  const etichette = useEtichette();
  if (!etichette.length) return null;
  const alterna = (id) => onCambia(scelte.includes(id) ? scelte.filter((x) => x !== id) : [...scelte, id]);
  return (
    <div className="flex flex-wrap gap-1.5" data-testid="etichette-selettore">
      {etichette.map((et) => {
        const attiva = scelte.includes(et.id);
        const colore = coloreEtichetta(et.colore);
        return (
          <button key={et.id} type="button" onClick={() => alterna(et.id)} aria-pressed={attiva}
            className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-full border text-xs font-medium transition-colors ${attiva ? colore.chip : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground'}`}
            data-testid={`etichetta-chip-${et.id}`}>
            {attiva ? <Check className="w-3 h-3" /> : <span className={`w-2 h-2 rounded-full ${colore.punto}`} />}
            {et.nome}
          </button>
        );
      })}
    </div>
  );
}

export function EtichetteBadge({ scelte = [] }) {
  const etichette = useEtichette();
  const mostrate = etichette.filter((et) => scelte.includes(et.id));
  if (!mostrate.length) return null;
  return (
    <div className="flex flex-wrap gap-1 mt-1.5" data-testid="etichette-consegna">
      {mostrate.map((et) => (
        <span key={et.id} className={`inline-flex items-center px-2 h-5 rounded-full border text-[11px] font-medium ${coloreEtichetta(et.colore).chip}`}>
          {et.nome}
        </span>
      ))}
    </div>
  );
}
