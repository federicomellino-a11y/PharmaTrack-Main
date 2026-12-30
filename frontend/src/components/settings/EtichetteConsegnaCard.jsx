import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { ArrowDown, ArrowUp, Plus, Save, Tags, Trash2 } from 'lucide-react';
import { confirmAction } from '../ConfirmDialog';
import { COLORI_ETICHETTA, coloreEtichetta, etichetteDellaFarmacia, nuovoIdEtichetta } from '@/lib/etichetteConsegna';

function SceltaColore({ valore, onScegli, prefisso }) {
  return (
    <div className="flex items-center gap-1.5">
      {Object.entries(COLORI_ETICHETTA).map(([chiave, c]) => (
        <button key={chiave} type="button" onClick={() => onScegli(chiave)} title={c.nome} aria-label={c.nome}
          className={`w-5 h-5 rounded-full ${c.punto} transition-transform ${valore === chiave ? 'ring-2 ring-offset-2 ring-offset-background ring-foreground/60 scale-110' : 'opacity-70 hover:opacity-100'}`}
          data-testid={`${prefisso}-colore-${chiave}`} />
      ))}
    </div>
  );
}

export default function EtichetteConsegnaCard({ settings, setSettings, onSalva, saving }) {
  const etichette = etichetteDellaFarmacia(settings);
  const [nome, setNome] = useState('');
  const [colore, setColore] = useState('verde');
  const aggiorna = (nuove) => setSettings((prev) => ({ ...prev, etichette_consegna: nuove }));
  const modifica = (i, campo, valore) => aggiorna(etichette.map((et, j) => (j === i ? { ...et, [campo]: valore } : et)));
  const sposta = (i, verso) => {
    const copia = [...etichette];
    [copia[i], copia[i + verso]] = [copia[i + verso], copia[i]];
    aggiorna(copia);
  };
  const elimina = async (i) => {
    const ok = await confirmAction({ title: `Eliminare "${etichette[i].nome}"?`, description: 'Non comparirà più tra le etichette.', confirmLabel: 'Elimina', destructive: true });
    if (ok) aggiorna(etichette.filter((_, j) => j !== i));
  };
  const aggiungi = () => {
    if (!nome.trim()) return;
    aggiorna([...etichette, { id: nuovoIdEtichetta(), nome: nome.trim().slice(0, 40), colore }]);
    setNome('');
  };
  const nomiValidi = etichette.every((et) => (et.nome || '').trim());

  return (
    <Card data-testid="etichette-consegna-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Tags className="w-5 h-5 text-primary" />Etichette consegna</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1.5">
          {etichette.map((et, i) => (
            <div key={et.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-secondary/30 px-3 py-2" data-testid={`etichetta-riga-${et.id}`}>
              <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${coloreEtichetta(et.colore).punto}`} />
              <Input value={et.nome} maxLength={40} onChange={(e) => modifica(i, 'nome', e.target.value)}
                className="h-8 flex-1 min-w-[140px]" data-testid={`etichetta-nome-${et.id}`} />
              <SceltaColore valore={et.colore} onScegli={(c) => modifica(i, 'colore', c)} prefisso={`etichetta-${et.id}`} />
              <div className="flex items-center">
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8" disabled={i === 0} onClick={() => sposta(i, -1)} aria-label="Sposta su" data-testid={`etichetta-su-${et.id}`}><ArrowUp className="w-4 h-4" /></Button>
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8" disabled={i === etichette.length - 1} onClick={() => sposta(i, 1)} aria-label="Sposta giù" data-testid={`etichetta-giu-${et.id}`}><ArrowDown className="w-4 h-4" /></Button>
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10" onClick={() => elimina(i)} aria-label="Elimina" data-testid={`etichetta-elimina-${et.id}`}><Trash2 className="w-4 h-4" /></Button>
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2">
          <Input value={nome} maxLength={40} placeholder="Nuova etichetta" onChange={(e) => setNome(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); aggiungi(); } }}
            className="h-8 flex-1 min-w-[140px]" data-testid="etichetta-nuova-nome" />
          <SceltaColore valore={colore} onScegli={setColore} prefisso="etichetta-nuova" />
          <Button type="button" size="sm" variant="outline" className="h-8" onClick={aggiungi} disabled={!nome.trim()} data-testid="etichetta-aggiungi">
            <Plus className="w-4 h-4 mr-1" />Aggiungi
          </Button>
        </div>
        <Button type="button" onClick={onSalva} disabled={saving || !nomiValidi} data-testid="salva-etichette">
          <Save className="w-4 h-4 mr-2" />{saving ? 'Salvataggio...' : 'Salva etichette'}
        </Button>
      </CardContent>
    </Card>
  );
}
