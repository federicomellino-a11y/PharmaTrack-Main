// @vitest-environment node
// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AREE_IMPOSTAZIONI, schedeDelleAree } from '../areeImpostazioni';

/* Le aree di Impostazioni non devono perdere pezzi.

   Il rischio di un riordino è sempre lo stesso: una scheda resta fuori dal
   nuovo elenco e sparisce dall'interfaccia, oppure compare due volte. Qui si
   confronta l'elenco delle aree con i file veri dentro components/settings/. */

const CARTELLA = fileURLToPath(new URL('../../components/settings', import.meta.url));

const schedeSulDisco = () => readdirSync(CARTELLA)
  .filter((nome) => nome.endsWith('.jsx'))
  .map((nome) => nome.replace('.jsx', ''))
  // StatoSalvataggio è un pezzo di interfaccia, non un'impostazione.
  .filter((nome) => nome !== 'StatoSalvataggio');

describe('aree di Impostazioni', () => {
  it('sono cinque, con i nomi chiesti', () => {
    expect(AREE_IMPOSTAZIONI).toHaveLength(5);
    expect(AREE_IMPOSTAZIONI.map((area) => area.etichetta)).toEqual([
      'Farmacia e operatività',
      'Notifiche e aspetto',
      'Piano e servizi',
      'Integrazioni e dati',
      'Account e sicurezza',
    ]);
  });

  it('nessuna scheda resta fuori dal riordino', () => {
    const nominate = schedeDelleAree();
    const mancanti = schedeSulDisco().filter((scheda) => !nominate.includes(scheda));
    expect(mancanti, `schede non assegnate a nessuna area: ${mancanti.join(', ')}`).toEqual([]);
  });

  it('nessuna scheda compare in due aree', () => {
    const nominate = schedeDelleAree();
    const doppioni = nominate.filter((scheda, indice) => nominate.indexOf(scheda) !== indice);
    expect(doppioni, `schede in due aree: ${doppioni.join(', ')}`).toEqual([]);
  });

  it('le schede nominate esistono davvero', () => {
    const assenti = schedeDelleAree().filter((scheda) => !existsSync(join(CARTELLA, `${scheda}.jsx`)));
    expect(assenti, `schede citate ma inesistenti: ${assenti.join(', ')}`).toEqual([]);
  });

  it('le opzioni di Consegna veloce vivono nella pagina Integrazioni', () => {
    const dati = AREE_IMPOSTAZIONI.find((area) => area.valore === 'dati');
    expect(dati.schede).not.toContain('PulsanteMagicoCard');
    expect(dati.schedeAltrove).toEqual([{ scheda: 'PulsanteMagicoCard', dove: '/integrations' }]);
  });
});
