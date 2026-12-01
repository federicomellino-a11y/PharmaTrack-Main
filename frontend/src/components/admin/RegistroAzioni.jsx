import React, { useMemo, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Badge } from '../ui/badge'
import { History, RefreshCw } from 'lucide-react'
import { useAdminAttivitaQuery } from '@/hooks/queries'
import { useQueryClient } from '@tanstack/react-query'
import { formatDateTimeLong } from '@/lib/format'
import { ensureArray } from '@/lib/collections'

/**
 * Registro delle azioni: chi ha fatto cosa, quando, con che esito.
 *
 * Serve all'assistenza quando qualcosa non torna ("il pacco risulta
 * consegnato", "la consegna è sparita"): si cerca la farmacia o il fattorino e
 * si rilegge la sequenza. Le letture non sono registrate, solo le azioni.
 */

const RUOLI = [
  { valore: '', etichetta: 'Tutti' },
  { valore: 'pharmacy', etichetta: 'Farmacie' },
  { valore: 'driver', etichetta: 'Fattorini' },
  { valore: 'super_admin', etichetta: 'Super admin' },
]

const ETICHETTE_AZIONE = {
  crea: 'ha creato',
  aggiorna: 'ha modificato',
  elimina: 'ha eliminato',
}

const coloreEsito = (esito) => (esito === 'errore'
  ? 'bg-destructive/10 text-destructive border-destructive/30'
  : 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30')

export default function RegistroAzioni() {
  const queryClient = useQueryClient()
  const [ruolo, setRuolo] = useState('')
  const [cerca, setCerca] = useState('')
  const [pagina, setPagina] = useState(1)

  const filtri = useMemo(() => ({ role: ruolo, q: cerca.trim(), page: pagina, limit: 25 }), [ruolo, cerca, pagina])
  const { data, isLoading, isFetching } = useAdminAttivitaQuery(filtri)
  const righe = ensureArray(data?.items)
  const totale = data?.total ?? 0
  const pagine = data?.pages ?? 1

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            <History className="w-4 h-4 text-primary" /> Registro azioni
          </CardTitle>
          <CardDescription>
            Ogni azione di farmacie e fattorini, con esito e indirizzo di rete. Conservato 24 mesi.
          </CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={() => queryClient.invalidateQueries({ queryKey: ['admin'] })}>
          <RefreshCw className={`w-4 h-4 mr-1.5 ${isFetching ? 'animate-spin' : ''}`} /> Aggiorna
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {RUOLI.map((voce) => (
            <Button
              key={voce.valore || 'tutti'}
              size="sm"
              variant={ruolo === voce.valore ? 'default' : 'outline'}
              onClick={() => { setRuolo(voce.valore); setPagina(1) }}
            >
              {voce.etichetta}
            </Button>
          ))}
          <Input
            value={cerca}
            onChange={(evento) => { setCerca(evento.target.value); setPagina(1) }}
            placeholder="Cerca farmacia, fattorino, entità…"
            className="w-full sm:w-72"
            data-testid="registro-cerca"
          />
          <span className="text-sm text-muted-foreground ml-auto">{totale} azioni</span>
        </div>

        {isLoading ? (
          <p className="text-sm text-muted-foreground py-6 text-center">Carico il registro…</p>
        ) : righe.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center" data-testid="registro-vuoto">
            Nessuna azione per questi filtri.
          </p>
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
            {righe.map((riga) => (
              <div key={riga.audit_id} className="p-3 hover:bg-secondary/40 transition-colors">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {riga.actor_role === 'driver' ? 'fattorino' : riga.actor_role === 'pharmacy' ? 'farmacia' : riga.actor_role}
                  </Badge>
                  <span className="font-medium text-sm">{riga.actor || 'anonimo'}</span>
                  <span className="text-sm text-muted-foreground">
                    {ETICHETTE_AZIONE[riga.action] || riga.action} {riga.entity}
                  </span>
                  {riga.entity_id && <span className="text-xs font-mono text-muted-foreground">{riga.entity_id}</span>}
                  <Badge variant="outline" className={`ml-auto text-[11px] ${coloreEsito(riga.esito || riga.detail?.stato >= 400 ? 'errore' : 'ok')}`}>
                    {riga.detail?.metodo} {riga.detail?.stato}
                  </Badge>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                  <span>{formatDateTimeLong(riga.created_at)}</span>
                  {riga.detail?.percorso && <span className="font-mono">{riga.detail.percorso}</span>}
                  {riga.detail?.ip && <span>IP {riga.detail.ip}</span>}
                  {riga.detail?.durata_ms != null && <span>{riga.detail.durata_ms} ms</span>}
                </div>
              </div>
            ))}
          </div>
        )}

        {pagine > 1 && (
          <div className="flex items-center justify-between">
            <Button variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>
              Precedenti
            </Button>
            <span className="text-sm text-muted-foreground">Pagina {pagina} di {pagine}</span>
            <Button variant="outline" size="sm" disabled={pagina >= pagine} onClick={() => setPagina((p) => p + 1)}>
              Successive
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
