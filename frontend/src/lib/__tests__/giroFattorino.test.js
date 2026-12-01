// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import {
  minutiDelGiorno, prossimaConsegna, noteOperative, statoDellaSincronizzazione,
} from '../giroFattorino';
import { raggruppaPerZona } from '../zoneConsegne';

/* Il giro del fattorino: quale consegna viene adesso, cosa c'è scritto, e se
   il telefono ha mandato tutto.

   Il punto delicato è l'ordine: la via raggruppa, ma l'orario concordato con
   il cliente non si può violare per fare i civici in fila. */

const consegna = (dati) => ({
  delivery_id: 'del_1',
  status: 'assigned',
  customer_name: 'Cliente',
  customer_address: 'Via Roma 10',
  ...dati,
});

describe('prossima consegna', () => {
  it('vince la fascia oraria più stretta, non l ordine di arrivo', () => {
    const prossima = prossimaConsegna([
      consegna({ delivery_id: 'tardi', scheduled_time: '18:00' }),
      consegna({ delivery_id: 'presto', scheduled_time: '09:00' }),
      consegna({ delivery_id: 'mezzo', scheduled_time: '12:30' }),
    ]);
    expect(prossima.delivery_id).toBe('presto');
  });

  it('chi non ha fascia viene dopo chi ce l ha', () => {
    const prossima = prossimaConsegna([
      consegna({ delivery_id: 'senza' }),
      consegna({ delivery_id: 'con', scheduled_time: '16:00' }),
    ]);
    expect(prossima.delivery_id).toBe('con');
  });

  it('a parità di fascia decide il civico, per camminare la via in fila', () => {
    const prossima = prossimaConsegna([
      consegna({ delivery_id: 'alto', customer_address: 'Via Roma 120', scheduled_time: '09:00' }),
      consegna({ delivery_id: 'basso', customer_address: 'Via Roma 3', scheduled_time: '09:00' }),
    ]);
    expect(prossima.delivery_id).toBe('basso');
  });

  it('guarda solo le consegne da fare', () => {
    const prossima = prossimaConsegna([
      consegna({ delivery_id: 'fatta', status: 'delivered', scheduled_time: '08:00' }),
      consegna({ delivery_id: 'da-fare', status: 'in_transit', scheduled_time: '11:00' }),
    ]);
    expect(prossima.delivery_id).toBe('da-fare');
  });

  it('senza consegne da fare non inventa niente', () => {
    expect(prossimaConsegna([])).toBeNull();
    expect(prossimaConsegna(null)).toBeNull();
    expect(prossimaConsegna([consegna({ status: 'delivered' })])).toBeNull();
  });
});

describe('note operative', () => {
  it('la stessa nota non compare due volte', () => {
    const note = noteOperative({
      notes: 'Citofono guasto, chiamare',
      delivery_notes: 'Citofono guasto, chiamare',
      customer_notes: 'CITOFONO GUASTO, CHIAMARE',
    });
    expect(note).toEqual(['Citofono guasto, chiamare']);
  });

  it('nota vuota o segnaposto non diventa una riga', () => {
    expect(noteOperative({ notes: '', customer_notes: '-' })).toEqual([]);
    expect(noteOperative({ notes: 'Nessuna nota' })).toEqual([]);
    expect(noteOperative(null)).toEqual([]);
  });

  it('due indicazioni diverse restano due', () => {
    expect(noteOperative({ notes: 'Secondo piano\nCitofono guasto' }))
      .toEqual(['Secondo piano', 'Citofono guasto']);
  });
});

describe('stato della sincronizzazione', () => {
  it('con tutto inviato dice sincronizzato', () => {
    expect(statoDellaSincronizzazione({ online: true, inAttesa: 0 }).chiave).toBe('ok');
  });

  it('con operazioni in coda dice in attesa e quante sono', () => {
    const stato = statoDellaSincronizzazione({ online: true, inAttesa: 3 });
    expect(stato.chiave).toBe('attesa');
    expect(stato.etichetta).toContain('3');
  });

  it('senza rete lo dice, anche con la coda vuota', () => {
    const stato = statoDellaSincronizzazione({ online: false, inAttesa: 0 });
    expect(stato.chiave).toBe('attesa');
    expect(stato.etichetta).toBe('Offline');
  });

  it('un errore vero ha la precedenza su tutto', () => {
    const stato = statoDellaSincronizzazione({ online: true, inAttesa: 2, errore: 'Rete caduta' });
    expect(stato.chiave).toBe('errore');
    expect(stato.dettaglio).toBe('Rete caduta');
  });
});

describe('l orario batte il civico dentro la via', () => {
  it('il numero 3 con la fascia delle 9 viene prima del 120 delle 18', () => {
    const gruppi = raggruppaPerZona([
      consegna({ delivery_id: 'centoventi', customer_address: 'Via Roma 120', scheduled_time: '18:00' }),
      consegna({ delivery_id: 'tre', customer_address: 'Via Roma 3', scheduled_time: '09:00' }),
    ]);
    expect(gruppi[0].consegne.map((c) => c.delivery_id)).toEqual(['tre', 'centoventi']);
  });

  it('a parità di fascia torna l ordine dei civici', () => {
    const gruppi = raggruppaPerZona([
      consegna({ delivery_id: 'alto', customer_address: 'Via Roma 120', scheduled_time: '09:00' }),
      consegna({ delivery_id: 'basso', customer_address: 'Via Roma 3', scheduled_time: '09:00' }),
    ]);
    expect(gruppi[0].consegne.map((c) => c.delivery_id)).toEqual(['basso', 'alto']);
  });

  it('senza fasce resta l ordine dei civici', () => {
    const gruppi = raggruppaPerZona([
      consegna({ delivery_id: 'alto', customer_address: 'Via Roma 120' }),
      consegna({ delivery_id: 'basso', customer_address: 'Via Roma 3' }),
    ]);
    expect(gruppi[0].consegne.map((c) => c.delivery_id)).toEqual(['basso', 'alto']);
  });
});

describe('minuti del giorno', () => {
  it('legge ore e minuti', () => {
    expect(minutiDelGiorno('09:30')).toBe(570);
    expect(minutiDelGiorno('09:30:00')).toBe(570);
  });

  it('senza orario vale infinito, così finisce in fondo', () => {
    expect(minutiDelGiorno(null)).toBe(Number.POSITIVE_INFINITY);
    expect(minutiDelGiorno('boh')).toBe(Number.POSITIVE_INFINITY);
  });
});
