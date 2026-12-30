import React from 'react';
import { Layout } from './Layout';
import { Errore } from './ui/StatoPagina';

/* La pagina intera quando la prima lettura non riesce: stessa cornice, stesso
   messaggio, stesso "Riprova" ovunque. Un elenco vuoto e un errore non devono
   somigliarsi: chi legge deve capire che i dati ci sono ancora.
*/
export default function ErrorePagina({ titoloPagina, titolo, aiuto, onRiprova, testid }) {
  return (
    <Layout title={titoloPagina}>
      <div className="p-4">
        <Errore titolo={titolo} aiuto={aiuto} onRiprova={onRiprova} testid={testid} />
      </div>
    </Layout>
  );
}
