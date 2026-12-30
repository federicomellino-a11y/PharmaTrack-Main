import React from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent } from '../ui/card';
import { Badge } from '../ui/badge';
import { Clock, MapPin, Navigation, Phone, ArrowRight } from 'lucide-react';
import { ETICHETTE_FATTORINO as statusLabels } from '@/lib/deliveryDisplay';
import { noteOperative } from '@/lib/giroFattorino';

/* Una consegna, come la vede il fattorino per strada.

   La prossima ha un trattamento diverso dalle altre: bordo acceso, indirizzo
   piu' grande, fascia oraria in evidenza e note subito sotto, perche' e' quella
   su cui sta per partire. Le note si leggono una volta sola (vedi
   noteOperative): prima potevano comparire due volte con lo stesso testo.
*/
export default function CartaConsegnaFattorino({ consegna, indice = 0, prossima = false }) {
  const delivery = consegna;
  const note = noteOperative(delivery);
  return (
    <Card
      className={`bg-zinc-900/50 transition-colors animate-slide-up stagger-${(indice % 3) + 1} ${
        prossima
          ? 'border-teal-500/60 ring-1 ring-teal-500/40 bg-teal-500/5'
          : 'border-zinc-800 hover:border-teal-500/30'
      }`}
      data-testid={`carta-consegna-${delivery.delivery_id}`}
      data-prossima={prossima ? 'si' : 'no'}
    >
      <CardContent className="p-4">
        <div className="flex items-start justify-between mb-3 gap-2">
          <div className="min-w-0">
            {prossima && (
              <p className="mb-1 text-xs font-bold uppercase tracking-wide text-teal-300" data-testid="etichetta-prossima">
                Prossima consegna
              </p>
            )}
            <h3 className={`font-semibold text-white ${prossima ? 'text-lg' : ''}`}>{delivery.customer_name}</h3>
            <div className="flex flex-wrap gap-2 mt-1">
              <Badge className={`status-${delivery.status}`}>
                {statusLabels[delivery.status]}
              </Badge>
              {delivery.slot && (
                <Badge
                  variant="outline"
                  className={`${delivery.slot_late ? 'border-red-500/60 text-red-400' : 'border-zinc-700 text-zinc-300'} ${
                    prossima ? 'text-sm font-bold' : ''
                  }`}
                  data-testid={`slot-${delivery.delivery_id}`}
                >
                  <Clock className="w-3 h-3 mr-1" />
                  {delivery.slot_late ? 'in ritardo · ' : 'entro le '}
                  {delivery.slot}
                </Badge>
              )}
            </div>
          </div>
          <a
            href={`tel:${delivery.customer_phone}`}
            aria-label={`Chiama ${delivery.customer_name}`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-zinc-700 text-teal-300"
          >
            <Phone className="h-5 w-5" />
          </a>
        </div>

        <div className="space-y-2 text-sm">
          <div className={`flex items-start gap-2 ${prossima ? 'text-zinc-100' : 'text-zinc-400'}`}>
            <MapPin className="w-4 h-4 mt-0.5 flex-shrink-0 text-teal-400" />
            <span className={prossima ? 'font-medium leading-snug' : ''}>{delivery.customer_address}</span>
          </div>
          {note.length > 0 && (
            <div className="rounded-lg bg-zinc-800/60 px-3 py-2 text-zinc-300" data-testid={`note-${delivery.delivery_id}`}>
              {note.map((riga, posizione) => (
                <p key={`${delivery.delivery_id}-nota-${posizione}`} className="leading-snug">
                  {riga}
                </p>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 flex gap-2">
          <Link
            to={`/driver/delivery/${delivery.delivery_id}`}
            className={`flex h-12 flex-1 items-center justify-center gap-2 rounded-xl font-semibold ${
              prossima ? 'bg-teal-500 text-black' : 'border border-zinc-700 text-zinc-100'
            }`}
            data-testid={`view-delivery-${delivery.delivery_id}`}
          >
            {prossima ? <Navigation className="w-5 h-5" /> : <ArrowRight className="w-5 h-5" />}
            {prossima ? 'Apri e parti' : 'Dettagli'}
          </Link>
          <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(delivery.customer_address)}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Naviga con Google Maps"
            className="flex h-12 w-12 items-center justify-center rounded-xl border border-zinc-700 text-teal-300"
            data-testid={`naviga-${delivery.delivery_id}`}
          >
            <MapPin className="w-5 h-5" />
          </a>
        </div>
      </CardContent>
    </Card>
  );
}
