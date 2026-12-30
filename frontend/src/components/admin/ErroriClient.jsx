import React, { useState } from 'react'
import axios from 'axios'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { API } from '@/lib/config'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Badge } from '../ui/badge'
import { AlertTriangle, CheckCircle2, EyeOff, RefreshCw, Wrench } from 'lucide-react'
import { useAdminErroriQuery } from '@/hooks/queries'
import { formatDateTimeLong } from '@/lib/format'
import { ensureArray } from '@/lib/collections'

/**
 * Errori arrivati dalle applicazioni: si prendono in carico, si chiudono, si
 * annota cosa è stato fatto.
 *
 * Un errore chiuso resta consultabile: cambia stato, non sparisce. Chi risponde
 * al telefono deve poter dire "questo lo abbiamo già visto e risolto il ...".
 */

const STATI = [
  { valore: 'aperto', etichetta: 'Aperti', icona: AlertTriangle },
  { valore: 'in_lavorazione', etichetta: 'In lavorazione', icona: Wrench },
  { valore: 'risolto', etichetta: 'Risolti', icona: CheckCircle2 },
  { valore: 'ignorato', etichetta: 'Ignorati', icona: EyeOff },
]

export default function ErroriClient() {
  const queryClient = useQueryClient()
  const [stato, setStato] = useState('aperto')
  const [cerca, setCerca] = useState('')
  const [note, setNote] = useState({})
  const [inCorso, setInCorso] = useState(null)

  const { data, isLoading, isFetching } = useAdminErroriQuery({ stato, q: cerca.trim(), limit: 50 })
  const errori = ensureArray(data?.items)
  const conteggi = data?.conteggi || {}

  const cambiaStato = async (errore, nuovoStato) => {
    setInCorso(errore.error_id)
    try {
      await axios.put(
        `${API}/admin/errors/${errore.error_id}`,
        { stato: nuovoStato, nota: note[errore.error_id] || '' },
        { withCredentials: true },
      )
      toast.success(nuovoStato === 'risolto' ? 'Errore chiuso' : 'Stato aggiornato')
      await queryClient.invalidateQueries({ queryKey: ['admin'] })
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Non sono riuscito ad aggiornare l\'errore')
    } finally {
      setInCorso(null)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-primary" /> Errori delle applicazioni
          </CardTitle>
          <CardDescription>
            Schermate bianche ed errori non gestiti segnalati dai browser, con pagina e dettaglio tecnico.
          </CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={() => queryClient.invalidateQueries({ queryKey: ['admin'] })}>
          <RefreshCw className={`w-4 h-4 mr-1.5 ${isFetching ? 'animate-spin' : ''}`} /> Aggiorna
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {STATI.map((voce) => (
            <Button
              key={voce.valore}
              size="sm"
              variant={stato === voce.valore ? 'default' : 'outline'}
              onClick={() => setStato(voce.valore)}
              data-testid={`errori-${voce.valore}`}
            >
              <voce.icona className="w-3.5 h-3.5 mr-1.5" />
              {voce.etichetta}
              <span className="ml-1.5 text-xs opacity-70">{conteggi[voce.valore] ?? 0}</span>
            </Button>
          ))}
          <Input
            value={cerca}
            onChange={(evento) => setCerca(evento.target.value)}
            placeholder="Cerca nel messaggio…"
            className="w-full sm:w-64"
            data-testid="errori-cerca"
          />
        </div>

        {isLoading ? (
          <p className="text-sm text-muted-foreground py-6 text-center">Carico gli errori…</p>
        ) : errori.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center" data-testid="errori-vuoto">
            Nessun errore in questo stato.
          </p>
        ) : (
          <div className="space-y-3">
            {errori.map((errore) => (
              <div key={errore.error_id} className="rounded-xl border border-border p-3 space-y-2" data-testid="errore-riga">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="text-[11px]">{errore.level || 'error'}</Badge>
                  <span className="text-sm font-medium break-all">{errore.message}</span>
                  <span className="ml-auto text-xs text-muted-foreground">{formatDateTimeLong(errore.created_at)}</span>
                </div>
                {errore.url && <p className="text-xs text-muted-foreground font-mono break-all">{errore.url}</p>}
                {errore.nota_assistenza && (
                  <p className="text-xs text-muted-foreground">Nota assistenza: {errore.nota_assistenza}</p>
                )}
                {errore.stack && (
                  <details className="text-xs">
                    <summary className="cursor-pointer text-muted-foreground">Dettaglio tecnico</summary>
                    <pre className="mt-1 max-h-40 overflow-auto rounded-lg bg-secondary/50 p-2 text-[11px] whitespace-pre-wrap break-all">
                      {errore.stack}
                    </pre>
                  </details>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    value={note[errore.error_id] || ''}
                    onChange={(evento) => setNote((precedente) => ({ ...precedente, [errore.error_id]: evento.target.value }))}
                    placeholder="Cosa hai fatto (facoltativo)"
                    className="w-full sm:w-64 h-8 text-sm"
                  />
                  <Button size="sm" variant="outline" disabled={inCorso === errore.error_id}
                    onClick={() => cambiaStato(errore, 'in_lavorazione')}>
                    Prendi in carico
                  </Button>
                  <Button size="sm" disabled={inCorso === errore.error_id} onClick={() => cambiaStato(errore, 'risolto')}>
                    <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" /> Risolto
                  </Button>
                  <Button size="sm" variant="ghost" disabled={inCorso === errore.error_id}
                    onClick={() => cambiaStato(errore, 'ignorato')}>
                    Ignora
                  </Button>
                  {errore.stato && errore.stato !== 'aperto' && (
                    <Button size="sm" variant="ghost" disabled={inCorso === errore.error_id}
                      onClick={() => cambiaStato(errore, 'aperto')}>
                      Riapri
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
