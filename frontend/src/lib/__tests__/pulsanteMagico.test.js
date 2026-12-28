import { describe, it, expect } from 'vitest';
import { opzioniPulsante, dataConsegna, righeProdotti } from '../pulsanteMagico';

describe('pulsante magico', () => {
  it('gli extra sono spenti finche non si accendono', () => {
    expect(opzioniPulsante(null)).toEqual({ farmaci: false, etichetta: false, fattorino: false });
    expect(opzioniPulsante({ settings: { pulsante: { etichetta: true, farmaci: 'si' } } }))
      .toMatchObject({ etichetta: true, farmaci: false });
  });

  it('oggi non scrive la data, domani si, anche a fine mese', () => {
    expect(dataConsegna('oggi')).toBeNull();
    expect(dataConsegna('domani', new Date(2026, 0, 31, 22, 0))).toBe('2026-02-01');
  });

  it('piu prodotti diventano una riga ciascuno', () => {
    expect(righeProdotti('CARDIOASPIRIN*30CPR GAST 100MG; 2x TACHIPIRINA*20CPR 1000MG'))
      .toEqual(['CARDIOASPIRIN*30CPR GAST 100MG', '2x TACHIPIRINA*20CPR 1000MG']);
    expect(righeProdotti('A\nB\n')).toEqual(['A', 'B']);
    expect(righeProdotti(null)).toEqual([]);
  });
});
