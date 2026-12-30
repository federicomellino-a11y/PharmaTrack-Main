import React from 'react';
import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
import { Button } from './button';
import { Card, CardContent } from './card';

/* I tre stati che ogni elenco ha, scritti una volta sola.

   Prima ogni pagina se li inventava: chi uno spinner centrato, chi una card
   con l'icona grande, chi solo una riga di testo grigio. Chi usa il gestionale
   non deve capire ogni volta se sta guardando "sto caricando", "non c'è
   niente" o "è andata storta": la forma è la stessa, cambia il messaggio.

   Le dimensioni sono volutamente contenute: dentro un elenco vuoto una card
   alta mezza schermata sembra un errore, non un invito.
*/

export function Caricamento({ righe = 4, className = '' }) {
  return (
    <div className={`space-y-3 ${className}`} data-testid="stato-caricamento" role="status" aria-live="polite">
      {Array.from({ length: righe }).map((_, indice) => (
        <div key={indice} className="h-16 animate-pulse rounded-xl bg-secondary/50" />
      ))}
      <span className="sr-only">Caricamento in corso</span>
    </div>
  );
}

export function Vuoto({
  titolo,
  aiuto,
  azione = null,
  icona: Icona = Inbox,
  testid = 'stato-vuoto',
}) {
  return (
    <Card className="border-dashed" data-testid={testid}>
      <CardContent className="flex flex-col items-center px-4 py-8 text-center">
        <Icona className="mb-3 h-8 w-8 text-muted-foreground/60" aria-hidden="true" />
        <p className="text-base font-medium text-foreground">{titolo}</p>
        {aiuto && <p className="mt-1 max-w-md text-sm text-muted-foreground">{aiuto}</p>}
        {azione && <div className="mt-4">{azione}</div>}
      </CardContent>
    </Card>
  );
}

export function Errore({ titolo = 'Qualcosa non ha funzionato', aiuto, onRiprova, testid = 'stato-errore' }) {
  return (
    <Card className="border-destructive/30" data-testid={testid}>
      <CardContent className="flex flex-col items-center px-4 py-8 text-center">
        <AlertTriangle className="mb-3 h-8 w-8 text-destructive" aria-hidden="true" />
        <p className="text-base font-medium text-foreground">{titolo}</p>
        {aiuto && <p className="mt-1 max-w-md text-sm text-muted-foreground">{aiuto}</p>}
        {onRiprova && (
          <Button variant="outline" size="sm" className="mt-4 gap-2" onClick={onRiprova}>
            <RefreshCw className="h-4 w-4" />Riprova
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
