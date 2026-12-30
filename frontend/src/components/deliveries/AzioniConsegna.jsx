import React from 'react';
import { puoAnnullare } from '@/lib/deliveryActions';
import { printDeliveryLabel } from '@/lib/printLabel';
import { Button } from '../ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import {
  AlertTriangle, CheckCircle2, ChevronRight, ClipboardCheck, Euro, MoreVertical, Pencil, Printer, Share2, Tag, Trash2, Truck,
} from 'lucide-react';

const GRANDE = 'h-9 min-h-9 px-3 text-sm';

// Pulsanti principali sulla riga, il resto nel menu tre puntini (Elimina solo li').
export default function AzioniConsegna({ d, handlers }) {
  const { handleConfirmPayment, handleDisputePayment, handleAdvanceStatus, handleCancel, shareDelivery, onPrintSlip, apriModifica, apriPronta, apriAssegna } = handlers;
  const daPreparare = ['da_preparare', 'pending'].includes(d.status);
  const pronta = d.status === 'pronta';
  const id = d.delivery_id;

  return (
    <div className="delivery-card-actions flex items-center gap-2 flex-wrap justify-end">
      {d.status === 'delivered_pending_confirmation' && (
        <>
          <Button className={`${GRANDE} bg-emerald-600 hover:bg-emerald-700 text-white font-semibold`} onClick={() => handleConfirmPayment(d)} data-testid={`confirm-payment-${id}`}>
            <Euro className="w-4 h-4 mr-1" />Conferma incasso
          </Button>
          <Button variant="outline" className={`${GRANDE} text-amber-700 border-amber-500/40 hover:bg-amber-500/10`} onClick={() => handleDisputePayment(d)} title="Contesta" data-testid={`dispute-payment-${id}`}>
            <AlertTriangle className="w-4 h-4" />
          </Button>
        </>
      )}
      {d.status !== 'delivered_pending_confirmation' && (
        <Button variant="outline" className={GRANDE} onClick={() => apriModifica(d)} title="Modifica" data-testid={`edit-delivery-${id}`}>
          <Pencil className="w-4 h-4 mr-1.5" />Modifica
        </Button>
      )}
      {daPreparare && (
        <Button className={`${GRANDE} bg-amber-500 hover:bg-amber-600 text-white font-semibold`} onClick={() => apriPronta(d)} data-testid={`mark-pronta-${id}`}>
          <ClipboardCheck className="w-4 h-4 mr-1.5" />Pronta
        </Button>
      )}
      {pronta && (
        <Button className={`${GRANDE} btn-primary`} onClick={(e) => { e.stopPropagation(); printDeliveryLabel(d); }} data-testid={`print-label-${id}`}>
          <Tag className="w-4 h-4 mr-1.5" />Etichetta
        </Button>
      )}
      {['assigned', 'picked_up'].includes(d.status) && (
        <Button className={`${GRANDE} bg-primary hover:bg-primary/90 text-primary-foreground`} onClick={() => handleAdvanceStatus(d)} data-testid={`advance-${id}`}>
          <ChevronRight className="w-4 h-4 mr-1" />Avvia
        </Button>
      )}
      {d.status === 'in_transit' && (
        <Button className={`${GRANDE} bg-emerald-600 hover:bg-emerald-700 text-white`} onClick={() => handleAdvanceStatus(d)} data-testid={`advance-${id}`}>
          <CheckCircle2 className="w-4 h-4 mr-1" />Consegnata
        </Button>
      )}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="h-9 w-9 p-0" aria-label="Altre azioni" data-testid={`more-actions-${id}`}>
            <MoreVertical className="w-4 h-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="bottom" avoidCollisions collisionPadding={8} className="w-48">
          <DropdownMenuItem onSelect={() => shareDelivery(d)} data-testid={`share-delivery-${id}`}>
            <Share2 className="w-4 h-4 mr-2" />Condividi
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onPrintSlip(d)} data-testid={`print-slip-${id}`}>
            <Printer className="w-4 h-4 mr-2" />Stampa bolla
          </DropdownMenuItem>
          {!pronta && (
            <DropdownMenuItem onSelect={() => printDeliveryLabel(d)} data-testid={`menu-print-label-${id}`}>
              <Tag className="w-4 h-4 mr-2" />Stampa etichetta
            </DropdownMenuItem>
          )}
          {['pronta', 'assigned', 'picked_up'].includes(d.status) && (
            <DropdownMenuItem onSelect={() => apriAssegna(d)} data-testid={`assign-driver-${id}`}>
              <Truck className="w-4 h-4 mr-2" />Cambia fattorino
            </DropdownMenuItem>
          )}
          {puoAnnullare(d.status) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => handleCancel(id)} className="text-destructive focus:text-destructive focus:bg-destructive/10" data-testid={`cancel-delivery-${id}`}>
                <Trash2 className="w-4 h-4 mr-2" />Elimina
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
