import { Package, Plus } from 'lucide-react';
import { Button } from '../ui/button';
import { Vuoto } from '../ui/StatoPagina';
import DeliveryRow from './DeliveryRow';
import { consegnaInRitardo } from '@/lib/deliveryDisplay';

/**
 * L'elenco delle consegne con il suo stato vuoto. Il filtro, l'ordinamento e le
 * azioni restano nella pagina: qui si mostra quello che arriva.
 */
export default function ListaConsegne({
  consegne = [],
  nessuna = false,
  cerca = '',
  scheda = 'active',
  listIsCapped = false,
  evidenziaId = null,
  fattorini = [],
  gestori = {},
  onNuova,
}) {
  return (
    <>
      {nessuna ? (
    <Vuoto
      icona={Package}
      testid="consegne-vuoto"
      titolo={cerca ? 'Nessuna consegna trovata' : scheda === 'active' ? 'Nessuna consegna attiva' : 'Archivio vuoto'}
      // Il tetto delle 500 era un paragrafo dentro un altro paragrafo (HTML
      // non valido, e sul telefono il testo usciva spezzato): ora è l'aiuto
      // dello stato vuoto.
      aiuto={listIsCapped
        ? 'Stai vedendo le 500 consegne più recenti: usa la ricerca o l’archivio per le altre.'
        : (cerca ? 'Prova con un altro nome, telefono o indirizzo.' : null)}
      azione={!cerca && scheda === 'active' ? (
        <Button className="btn-primary" size="sm" onClick={onNuova}>
          <Plus className="w-4 h-4 mr-1.5" />Crea la prima consegna
        </Button>
      ) : null}
    />
  ) : (
    <div className="space-y-2.5">
{consegne.map((d) => (
        <DeliveryRow
          key={d.delivery_id}
          d={d}
          drivers={fattorini}
          inRitardo={consegnaInRitardo}
          evidenziata={evidenziaId === d.delivery_id}
          handlers={gestori}
        />
      ))}
    </div>
  )}
    </>
  );
}
