import { describe, it, expect } from 'vitest';
import { ETICHETTE_PREDEFINITE, COLORI_ETICHETTA, coloreEtichetta, etichetteDellaFarmacia } from '../etichetteConsegna';

describe('etichette consegna', () => {
  it('senza impostazioni valgono le cinque predefinite', () => {
    expect(etichetteDellaFarmacia({})).toBe(ETICHETTE_PREDEFINITE);
    expect(ETICHETTE_PREDEFINITE.map((e) => e.nome)).toContain('Frigorifero');
  });

  it('una lista salvata, anche vuota, vince sulle predefinite', () => {
    expect(etichetteDellaFarmacia({ etichette_consegna: [] })).toEqual([]);
  });

  it('sei colori, e un colore sconosciuto diventa grigio', () => {
    expect(Object.keys(COLORI_ETICHETTA)).toEqual(['verde', 'arancione', 'rosso', 'blu', 'viola', 'grigio']);
    expect(coloreEtichetta('fucsia')).toBe(COLORI_ETICHETTA.grigio);
  });
});
