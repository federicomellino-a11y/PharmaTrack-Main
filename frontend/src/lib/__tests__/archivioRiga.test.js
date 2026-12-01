import { describe, it, expect } from 'vitest';
import {
  importoConsegna, metodoPagamento, nomeFattorino, totalePagina,
} from '../archivioRiga';

/* Le schede dell'archivio devono dire quanto è stata pagata una consegna,
   come e da chi. Senza questi dati il documento storico serve a metà. */

describe('archivio: la riga del documento', () => {
  it('legge l importo, anche quando è zero', () => {
    expect(importoConsegna({ amount: 12.5 })).toBe(12.5);
    expect(importoConsegna({ amount: 0 })).toBe(0);
  });

  it('senza importo non inventa un numero', () => {
    expect(importoConsegna({})).toBeNull();
    expect(importoConsegna({ amount: null })).toBeNull();
    expect(importoConsegna({ amount: 'boh' })).toBeNull();
    expect(importoConsegna(null)).toBeNull();
  });

  it('traduce il metodo di pagamento', () => {
    expect(metodoPagamento({ payment_method: 'cash' })).toBe('Contanti');
    expect(metodoPagamento({ payment_method: 'pos' })).toBe('POS');
    expect(metodoPagamento({ payment_method: 'other' })).toBe('Altro');
    expect(metodoPagamento({})).toBe('—');
  });

  it('prende il fattorino scritto nella consegna', () => {
    expect(nomeFattorino({ driver_name: 'Luca Bianchi' }, [])).toBe('Luca Bianchi');
  });

  it('se manca il nome lo cerca in anagrafica', () => {
    const fattorini = [{ driver_id: 'd1', name: 'Anna Neri' }];
    expect(nomeFattorino({ driver_id: 'd1' }, fattorini)).toBe('Anna Neri');
    expect(nomeFattorino({ driver_id: 'd9' }, fattorini)).toBe('—');
    expect(nomeFattorino({}, fattorini)).toBe('—');
  });

  it('somma la pagina, saltando le consegne senza importo', () => {
    expect(totalePagina([{ amount: 10 }, { amount: 2.5 }, {}])).toBe(12.5);
    expect(totalePagina([])).toBe(0);
  });
});
