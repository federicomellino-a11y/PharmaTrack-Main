import React, { useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Badge } from '../ui/badge'
import { MapPin, Route } from 'lucide-react'
import { useAdminFattoriniQuery, useAdminPercorsoQuery } from '@/hooks/queries'
import { formatDateTimeLong } from '@/lib/format'
import { ensureArray } from '@/lib/collections'

/**
 * Percorso di un fattorino in un giorno.
 *
 * Il caso vero: "il pacco risultava consegnato alle 11 e il cliente dice che
 * nessuno è passato". Qui si rilegge dove il fattorino era, a che ora, e
 * quanta strada ha fatto. La storia dura 90 giorni, poi si cancella da sola.
 */

const oggi = () => new Date().toISOString().slice(0, 10)

const orario = (iso) => {
  if (!iso) return ''
  const data = new Date(iso)
  if (Number.isNaN(data.getTime())) return ''
  return data.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
}

export default function PercorsiFattorini() {
  const [giorno, setGiorno] = useState(oggi())
  const [driverId, setDriverId] = useState('')
  const { data: elenco, isLoading: caricoFattorini } = useAdminFattoriniQuery()
  const fattorini = ensureArray(elenco?.items)
  const { data: percorso, isLoading } = useAdminPercorsoQuery(driverId, giorno)
  const punti = ensureArray(percorso?.punti)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Route className="w-4 h-4 text-primary" /> Percorso di un fattorino
        </CardTitle>
        <CardDescription>
          Dove era e a che ora, giorno per giorno. Conservato 90 giorni, poi cancellato.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm">
            <span className="block text-xs text-muted-foreground mb-1">Fattorino</span>
            <select
              value={driverId}
              onChange={(evento) => setDriverId(evento.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm min-w-56"
              data-testid="percorso-fattorino"
            >
              <option value="">{caricoFattorini ? 'Carico…' : 'Scegli il fattorino'}</option>
              {fattorini.map((fattorino) => (
                <option key={fattorino.driver_id} value={fattorino.driver_id}>
                  {fattorino.name}{fattorino.pharmacy_name ? ` · ${fattorino.pharmacy_name}` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-xs text-muted-foreground mb-1">Giorno</span>
            <Input
              type="date"
              value={giorno}
              onChange={(evento) => setGiorno(evento.target.value)}
              className="w-44"
              data-testid="percorso-giorno"
            />
          </label>
        </div>

        {!driverId ? (
          <p className="text-sm text-muted-foreground py-6 text-center">
            Scegli un fattorino per vedere il percorso.
          </p>
        ) : isLoading ? (
          <p className="text-sm text-muted-foreground py-6 text-center">Carico il percorso…</p>
        ) : punti.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center" data-testid="percorso-vuoto">
            Nessuna posizione registrata in questo giorno.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-border p-3">
                <p className="text-xs text-muted-foreground">Punti</p>
                <p className="text-xl font-black tabular-nums">{percorso.totale_punti}</p>
              </div>
              <div className="rounded-xl border border-border p-3">
                <p className="text-xs text-muted-foreground">Strada</p>
                <p className="text-xl font-black tabular-nums">{percorso.distanza_km} km</p>
              </div>
              <div className="rounded-xl border border-border p-3">
                <p className="text-xs text-muted-foreground">Fascia</p>
                <p className="text-sm font-semibold">{orario(percorso.primo)} – {orario(percorso.ultimo)}</p>
              </div>
            </div>

            <div className="max-h-72 overflow-auto rounded-xl border border-border divide-y divide-border">
              {punti.map((punto, indice) => (
                <div key={`${punto.rilevato_il_iso}-${indice}`} className="flex items-center gap-3 p-2 text-sm">
                  <Badge variant="outline" className="tabular-nums">{orario(punto.rilevato_il_iso)}</Badge>
                  <span className="text-xs text-muted-foreground font-mono">
                    {Number(punto.lat).toFixed(5)}, {Number(punto.lng).toFixed(5)}
                  </span>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${punto.lat},${punto.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ml-auto inline-flex items-center gap-1 text-xs text-primary hover:underline"
                  >
                    <MapPin className="w-3 h-3" /> Apri
                  </a>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Primo punto {formatDateTimeLong(percorso.primo)} · ultimo {formatDateTimeLong(percorso.ultimo)}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
