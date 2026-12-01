import React, { useState } from 'react'
import axios from 'axios'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { API } from '@/lib/config'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Badge } from '../ui/badge'
import { RotateCcw, Trash2 } from 'lucide-react'
import { useAdminConsegneEliminateQuery } from '@/hooks/queries'
import { formatDateTimeLong, formatCurrency } from '@/lib/format'
import { ensureArray } from '@/lib/collections'

/**
 * Consegne eliminate, con chi le ha eliminate.
 *
 * È la richiesta tipica al telefono: "mi è sparita una consegna". Qui si vede
 * chi l'ha cancellata, quando, e si può rimettere in elenco com'era.
 */

export default function ConsegneEliminate() {
  const queryClient = useQueryClient()
  const [cerca, setCerca] = useState('')
  const [inCorso, setInCorso] = useState(null)
  const { data, isLoading } = useAdminConsegneEliminateQuery({ q: cerca.trim(), limit: 50 })
  const righe = ensureArray(data?.items)

  const ripristina = async (riga) => {
    setInCorso(riga.delivery_id)
    try {
      await axios.post(
        `${API}/admin/deleted-deliveries/${riga.delivery_id}/restore`,
        {},
        { withCredentials: true },
      )
      toast.success('Consegna ripristinata')
      await queryClient.invalidateQueries({ queryKey: ['admin'] })
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Non sono riuscito a ripristinare la consegna')
    } finally {
      setInCorso(null)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Trash2 className="w-4 h-4 text-primary" /> Consegne eliminate
        </CardTitle>
        <CardDescription>
          Chi le ha cancellate e quando. Si possono rimettere in elenco come erano.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Input
          value={cerca}
          onChange={(evento) => setCerca(evento.target.value)}
          placeholder="Cerca cliente, identificativo o email di chi ha eliminato…"
          className="w-full sm:w-96"
          data-testid="eliminate-cerca"
        />

        {isLoading ? (
          <p className="text-sm text-muted-foreground py-6 text-center">Carico le consegne eliminate…</p>
        ) : righe.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center" data-testid="eliminate-vuoto">
            Nessuna consegna eliminata da recuperare.
          </p>
        ) : (
          <div className="space-y-2">
            {righe.map((riga) => (
              <div key={riga.delivery_id} className="rounded-xl border border-border p-3 space-y-1.5" data-testid="eliminata-riga">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">{riga.customer_name || 'Cliente'}</span>
                  {riga.amount != null && (
                    <span className="text-sm font-bold text-primary">{formatCurrency(riga.amount)}</span>
                  )}
                  <Badge variant="outline" className="text-[11px]">{riga.status || 'stato sconosciuto'}</Badge>
                  <span className="ml-auto text-xs text-muted-foreground">{formatDateTimeLong(riga.deleted_at)}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {riga.pharmacy_name || riga.pharmacy_id}
                  {riga.customer_address ? ` · ${riga.customer_address}` : ''}
                </p>
                <p className="text-xs text-muted-foreground">
                  Eliminata da {riga.deleted_by_email || riga.deleted_by_name || 'utente non registrato'}
                  {riga.scheduled_date ? ` · consegna del ${riga.scheduled_date}` : ''}
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    disabled={inCorso === riga.delivery_id}
                    onClick={() => ripristina(riga)}
                    data-testid={`ripristina-${riga.delivery_id}`}
                  >
                    <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> Ripristina
                  </Button>
                  <span className="text-[11px] font-mono text-muted-foreground">{riga.delivery_id}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
