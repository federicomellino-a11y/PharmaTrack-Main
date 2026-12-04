import React, { useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import { Archive, ChevronDown, ChevronUp, Route, Trash2 } from 'lucide-react'
import { useAdminAccountCancellatiQuery, useAdminAccountCancellatoQuery } from '@/hooks/queries'
import { formatDateTimeLong } from '@/lib/format'
import { ensureArray } from '@/lib/collections'

/**
 * Le farmacie che hanno chiuso l'account, con quello che resta da leggere.
 *
 * Quando una farmacia elimina l'account i dati di lavoro se ne vanno subito, ma
 * il registro azioni, i percorsi dei fattorini e le copie delle consegne
 * eliminate restano 90 giorni: servono a rispondere a "cosa e' successo" se poi
 * arriva una contestazione. Passati quei giorni spariscono da soli.
 */

const euro = (valore) => {
  const numero = Number(valore)
  if (!Number.isFinite(numero)) return ''
  return numero.toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })
}

export default function AccountCancellati() {
  const [aperto, setAperto] = useState(null)
  const { data: elenco, isLoading } = useAdminAccountCancellatiQuery()
  const voci = ensureArray(elenco?.items)
  const { data: dettaglio, isLoading: caricoDettaglio } = useAdminAccountCancellatoQuery(aperto)

  return (
    <Card data-testid="account-cancellati">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Archive className="w-4 h-4 text-primary" /> Account chiusi
        </CardTitle>
        <CardDescription>
          Farmacie che hanno eliminato l'account. I registri di assistenza restano 90 giorni, poi vengono
          cancellati da soli: qui si legge cosa c'è ancora.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {isLoading && <p className="text-sm text-muted-foreground">Carico…</p>}
        {!isLoading && voci.length === 0 && (
          <div className="py-10 text-center text-sm text-muted-foreground" data-testid="nessun-account-chiuso">
            Nessuna farmacia ha chiuso l'account.
          </div>
        )}

        {voci.map((voce) => {
          const isAperto = aperto === voce.pharmacy_id
          return (
            <div key={voce.pharmacy_id} className="rounded-2xl border border-border p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold truncate">{voce.nome || voce.email || voce.pharmacy_id}</p>
                  <p className="text-xs text-muted-foreground">
                    {voce.email || 'email non disponibile'} · chiuso il {formatDateTimeLong(voce.cancellato_il)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={voce.giorni_rimasti > 0 ? 'secondary' : 'outline'}>
                    {voce.giorni_rimasti > 0 ? `${voce.giorni_rimasti} giorni di archivio` : 'archivio scaduto'}
                  </Badge>
                  <Button size="sm" variant="outline" className="gap-1"
                    onClick={() => setAperto(isAperto ? null : voce.pharmacy_id)}
                    data-testid={`apri-account-${voce.pharmacy_id}`}>
                    {isAperto ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    {isAperto ? 'Chiudi' : 'Apri'}
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                <span>{voce.conservati?.consegne_eliminate ?? 0} consegne eliminate</span>
                <span>{voce.conservati?.posizioni ?? 0} punti GPS</span>
                <span>{voce.conservati?.azioni ?? 0} azioni registrate</span>
              </div>

              {isAperto && (
                <div className="border-t pt-3 space-y-3" data-testid={`dettaglio-account-${voce.pharmacy_id}`}>
                  {caricoDettaglio && <p className="text-sm text-muted-foreground">Carico…</p>}

                  {!caricoDettaglio && (
                    <>
                      <div>
                        <p className="text-xs font-semibold flex items-center gap-1 mb-1">
                          <Trash2 className="w-3.5 h-3.5" /> Consegne eliminate
                        </p>
                        {ensureArray(dettaglio?.consegne_eliminate).length === 0 ? (
                          <p className="text-xs text-muted-foreground">Nessuna consegna eliminata conservata.</p>
                        ) : (
                          <ul className="space-y-1 text-xs">
                            {ensureArray(dettaglio?.consegne_eliminate).map((riga) => (
                              <li key={riga.delivery_id} className="flex flex-wrap gap-2 text-muted-foreground">
                                <span className="text-foreground font-medium">{riga.delivery?.customer_name || '—'}</span>
                                <span>{euro(riga.delivery?.amount)}</span>
                                <span>eliminata il {formatDateTimeLong(riga.deleted_at)}</span>
                                {riga.deleted_by_email && <span>da {riga.deleted_by_email}</span>}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div>
                        <p className="text-xs font-semibold flex items-center gap-1 mb-1">
                          <Route className="w-3.5 h-3.5" /> Percorsi dei fattorini
                        </p>
                        {ensureArray(dettaglio?.percorsi).length === 0 ? (
                          <p className="text-xs text-muted-foreground">Nessun percorso conservato.</p>
                        ) : (
                          <ul className="space-y-1 text-xs">
                            {ensureArray(dettaglio?.percorsi).map((percorso) => (
                              <li key={`${percorso.driver_id}-${percorso.giorno}`} className="text-muted-foreground">
                                <span className="text-foreground font-medium">{percorso.giorno}</span>
                                {' · '}{percorso.punti} punti · {percorso.km} km · fattorino {percorso.driver_id}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
