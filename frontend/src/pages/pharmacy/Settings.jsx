import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { useDriversQuery, usePlanQuery } from '@/hooks/queries';
import PianoCard from '../../components/settings/PianoCard';
import DatiFarmaciaCard from '../../components/settings/DatiFarmaciaCard';
import NotificheCard from '../../components/settings/NotificheCard';
import FunzioniProCard from '../../components/settings/FunzioniProCard';
import EsportaCard from '../../components/settings/EsportaCard';
import AspettoCard from '../../components/settings/AspettoCard';
import AccountCard from '../../components/settings/AccountCard';
import OrariConsegnaCard from '../../components/settings/OrariConsegnaCard';
import FunzioniCard from '../../components/settings/FunzioniCard';
import MenuCard from '../../components/settings/MenuCard';
import PreferenzeCard from '../../components/settings/PreferenzeCard';
import EtichetteConsegnaCard from '../../components/settings/EtichetteConsegnaCard';
import { etichetteDellaFarmacia } from '../../lib/etichetteConsegna';
import { FASCE_PREDEFINITE, FASCIA_PRIMA, normalizzaFasce } from '../../lib/fasce';
import { funzioniDellaFarmacia } from '../../lib/funzioniFarmacia';
import { giorniConsegnati, taglioOrdini } from '../../lib/giorniConsegna';
import { API } from '@/lib/config';
import { ensureArray, ensureObject } from '@/lib/collections';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useSocket } from '../../contexts/SocketContext';
import { Layout } from '../../components/Layout';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { Button } from '../../components/ui/button';
import { opzioniPulsante } from '../../lib/pulsanteMagico';
import StatoSalvataggio from '../../components/settings/StatoSalvataggio';
import { AREE_IMPOSTAZIONI } from '../../lib/areeImpostazioni';
import {
  Plug, Save, Store, Bell, Palette, UserRound, Crown, Download, Wrench, ArrowRight,
} from 'lucide-react';
import ProGate from '../../components/ProGate';
import { toast } from 'sonner';
import { usePWAInstall } from '@/hooks/usePWAInstall';

/* Le schede di Impostazioni: quello che si configura, diviso per il momento in
   cui lo si cerca. "Farmacia" e' come lavora la farmacia, "Aspetto" e
   "Account" riguardano il dispositivo e la persona, "Piano" cosa e' compreso.

   Regola presa guardando la sezione vecchia: qui dentro non entra niente che
   non cambi davvero qualcosa. La spia del tracking e la promozione
   "assegnazione automatica" sono state tolte perche' non comandavano nulla.
*/
const SOGLIA_DEFAULT = 45;

/* Le schede di Impostazioni, con il loro nome e la loro icona.
   Prima erano parole dentro un rettangolo grigio: sembravano etichette, non
   cose su cui si clicca (segnalazione di Federico del 13/11). Ora ognuna e' una
   pillola con bordo e icona, e quella aperta si riempie di verde. */
/* Le cinque aree, con la loro icona. L'elenco di cosa contiene ognuna sta in
   lib/areeImpostazioni.js: così il test può verificare che nessuna scheda sia
   rimasta fuori. */
const ICONE_AREE = {
  operativita: Store,
  aspetto: Bell,
  piano: Crown,
  dati: Plug,
  account: UserRound,
};

const SCHEDE = AREE_IMPOSTAZIONI.map((area) => ({
  ...area,
  icona: ICONE_AREE[area.valore] || Wrench,
}));

const buildFormData = (user) => ({
  pharmacy_name: user?.pharmacy_name || '',
  pharmacy_address: user?.pharmacy_address || '',
  pharmacy_phone: user?.pharmacy_phone || '',
  pharmacy_lat: user?.pharmacy_lat ?? null,
  pharmacy_lng: user?.pharmacy_lng ?? null,
  default_driver_id: user?.settings?.default_driver_id || '',
});

// giorni_pazienti_fermi resta una stringa finche' si edita, cosi' il campo non
// si svuota a meta' battitura: diventa numero solo al salvataggio.
const buildFasce = (salvate) => {
  const elenco = Array.isArray(salvate.fasce) && salvate.fasce.length ? salvate.fasce : FASCE_PREDEFINITE;
  // Copia: la forma di modifica non deve scrivere dentro le impostazioni salvate.
  return elenco
    .filter((fascia) => fascia && fascia.da && fascia.a)
    .map((fascia) => ({ etichetta: fascia.etichetta || '', da: fascia.da, a: fascia.a }));
};

const buildSettingsData = (user) => {
  const salvate = ensureObject(user?.settings);
  const eventi = ensureObject(salvate.notifiche_eventi);
  const fasce = buildFasce(salvate);
  return {
    notifications_enabled: salvate.notifications_enabled ?? true,
    sound_enabled: salvate.sound_enabled ?? true,
    giorni_pazienti_fermi: String(salvate.giorni_pazienti_fermi ?? SOGLIA_DEFAULT),
    notifiche_eventi: {
      delivery: eventi.delivery !== false,
      shift: eventi.shift !== false,
      message: eventi.message !== false,
    },
    silenzio_attivo: salvate.silenzio_attivo === true,
    silenzio_da: salvate.silenzio_da || '21:30',
    silenzio_a: salvate.silenzio_a || '07:30',
    fasce: fasce.length ? fasce : buildFasce({}),
    fascia_predefinita: salvate.fascia_predefinita || FASCIA_PRIMA.valore,
    giorni_consegna: giorniConsegnati(salvate),
    taglio_ordini: taglioOrdini(salvate),
    pagina_iniziale: salvate.pagina_iniziale === 'deliveries' ? 'deliveries' : 'dashboard',
    funzioni: funzioniDellaFarmacia({ settings: salvate }),
    pulsante: opzioniPulsante({ settings: salvate }),
    dimensione_testo: salvate.dimensione_testo || 'normale',
    ordine_menu: Array.isArray(salvate.ordine_menu) ? salvate.ordine_menu : [],
    etichette_consegna: etichetteDellaFarmacia(salvate).map((et) => ({ ...et })),
  };
};

const sogliaValida = (valore) => {
  const numero = Number.parseInt(valore, 10);
  if (Number.isNaN(numero) || numero < 7 || numero > 365) return SOGLIA_DEFAULT;
  return numero;
};

export default function SettingsPage() {
  const { user, updateProfile, logout } = useAuth();
  const { setTheme, theme } = useTheme();
  const {
    notificationPermission,
    pushSupported,
    pushConfigured,
    pushSubscribed,
    pushLoading,
    enablePushNotifications,
    disablePushNotifications,
  } = useSocket();
  const { isInstallable, isInstalled, isSupported: pwaSupported } = usePWAInstall();

  const [scheda, setScheda] = useState('farmacia');
  const [drivers, setDrivers] = useState([]);
  const [saving, setSaving] = useState(false);
  // Un posto solo per dire com'e' andata: salvato, in corso, non salvato.
  const [salvataggio, setSalvataggio] = useState({ stato: 'idle', messaggio: '', alle: null });
  const [salvandoNome, setSalvandoNome] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [formData, setFormData] = useState(() => buildFormData(user));
  const [settings, setSettings] = useState(() => buildSettingsData(user));

  useEffect(() => {
    setFormData(buildFormData(user));
    setSettings(buildSettingsData(user));
  }, [user?.user_id]);

  const { data: driversQuery = [] } = useDriversQuery();
  useEffect(() => {
    setDrivers(ensureArray(driversQuery));
  }, [driversQuery]);

  const activeDrivers = useMemo(
    () => ensureArray(drivers).filter((driver) => driver?.is_active),
    [drivers],
  );

  // Il telefono avvisa davvero solo se il dispositivo e' registrato: lo stato
  // dell'interruttore e' questo, non la preferenza salvata da sola.
  const notificheDisponibili = pushSupported && pushConfigured;
  const notificheAttive = notificheDisponibili && pushSubscribed && settings.notifications_enabled !== false;

  const handleSubmit = async (event) => {
    event?.preventDefault?.();

    // Le fasce si controllano qui e non nel server: il banco deve leggere
    // l'errore mentre e' ancora nella scheda che sta compilando.
    const controlloFasce = normalizzaFasce(settings.fasce);
    if (!controlloFasce.ok) {
      setScheda('consegne');
      toast.error(controlloFasce.errore);
      return;
    }

    setSaving(true);
    setSalvataggio({ stato: 'inCorso', messaggio: '', alle: salvataggio.alle });

    const mergedSettings = {
      ...ensureObject(user?.settings),
      ...ensureObject(settings),
      giorni_pazienti_fermi: sogliaValida(settings.giorni_pazienti_fermi),
      default_driver_id: formData.default_driver_id || '',
      fasce: controlloFasce.fasce,
      giorni_consegna: giorniConsegnati(settings),
      taglio_ordini: taglioOrdini(settings),
      etichette_consegna: settings.etichette_consegna.map((et) => ({ ...et, nome: et.nome.trim() })),
    };

    const payload = {
      ...formData,
      pharmacy_lat: formData.pharmacy_lat ?? null,
      pharmacy_lng: formData.pharmacy_lng ?? null,
      settings: mergedSettings,
    };

    try {
      const updatedUser = await updateProfile(payload);
      setFormData(buildFormData(updatedUser));
      setSettings(buildSettingsData(updatedUser));
      setSalvataggio({ stato: 'ok', messaggio: '', alle: new Date() });
      toast.success('Impostazioni salvate');
    } catch (err) {
      const motivo = err.response?.data?.detail || 'Errore nel salvataggio delle impostazioni';
      setSalvataggio({ stato: 'errore', messaggio: motivo, alle: salvataggio.alle });
      toast.error(motivo);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveName = async (nome) => {
    setSalvandoNome(true);
    setSalvataggio({ stato: 'inCorso', messaggio: '', alle: salvataggio.alle });
    try {
      const updatedUser = await updateProfile({ name: nome });
      setFormData(buildFormData(updatedUser));
      setSettings(buildSettingsData(updatedUser));
      setSalvataggio({ stato: 'ok', messaggio: '', alle: new Date() });
      toast.success('Nome aggiornato');
    } catch (err) {
      const motivo = err.response?.data?.detail || 'Non sono riuscito a salvare il nome';
      setSalvataggio({ stato: 'errore', messaggio: motivo, alle: salvataggio.alle });
      toast.error(motivo);
    } finally {
      setSalvandoNome(false);
    }
  };

  const handleDeleteAccount = async () => {
    const confirmation = window.prompt('Per confermare scrivi ELIMINA');
    if (confirmation !== 'ELIMINA') return;

    setDeletingAccount(true);
    try {
      await axios.delete(`${API}/auth/delete-account`, { withCredentials: true });
      toast.success('Account eliminato');
      await logout();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Errore eliminazione account');
    } finally {
      setDeletingAccount(false);
    }
  };

  // Una preferenza di notifica si salva quando la si tocca: l'utente non deve
  // ricordarsi di premere "Salva" per un interruttore. Si salvano solo le
  // chiavi delle notifiche, cosi' le altre schede in modifica non vengono toccate.
  const salvaNotifiche = async (parziale) => {
    const base = ensureObject(user?.settings);
    const prossime = {
      ...base,
      ...parziale,
      sound_enabled: parziale.sound_enabled ?? settings.sound_enabled,
      notifiche_eventi: parziale.notifiche_eventi ?? settings.notifiche_eventi,
      silenzio_attivo: parziale.silenzio_attivo ?? settings.silenzio_attivo,
      silenzio_da: parziale.silenzio_da ?? settings.silenzio_da,
      silenzio_a: parziale.silenzio_a ?? settings.silenzio_a,
    };
    try {
      await updateProfile({ settings: prossime });
      return true;
    } catch {
      toast.error('Non sono riuscito a salvare la preferenza');
      return false;
    }
  };

  const chiaviNotifiche = (s) => JSON.stringify([s.sound_enabled, s.notifiche_eventi, s.silenzio_attivo, s.silenzio_da, s.silenzio_a]);
  const notificheCambiate = chiaviNotifiche(settings) !== chiaviNotifiche(buildSettingsData(user));
  useEffect(() => {
    if (!notificheCambiate) return undefined;
    const attesa = setTimeout(() => salvaNotifiche({}), 600);
    return () => clearTimeout(attesa);
  }, [chiaviNotifiche(settings), notificheCambiate]);

  /* L'interruttore fa tutto quello che serve: chiede il permesso, registra il
     dispositivo e spegne davvero. Se il browser blocca le notifiche si dice
     dove sbloccarle, senza gergo. */
  const handleCambiaNotifiche = async (acceso) => {
    if (!acceso) {
      await disablePushNotifications();
      setSettings((prev) => ({ ...prev, notifications_enabled: false }));
      await salvaNotifiche({ notifications_enabled: false });
      toast.success('Notifiche spente');
      return;
    }

    const esito = await enablePushNotifications();
    if (esito?.ok) {
      setSettings((prev) => ({ ...prev, notifications_enabled: true }));
      await salvaNotifiche({ notifications_enabled: true });
      toast.success('Notifiche attive');
      return;
    }

    if (esito?.reason === 'permission_denied') {
      toast.error("Il browser ha bloccato le notifiche: sbloccale dal lucchetto accanto all'indirizzo");
      return;
    }
    if (esito?.reason === 'unsupported') {
      toast.error('Questo dispositivo non permette le notifiche');
      return;
    }
    toast.error('Non sono riuscito ad attivare le notifiche, riprova');
  };

  const { data: piano } = usePlanQuery();
  const limiti = piano?.limiti || {};
  const uso = piano?.uso || {};
  const provaFinita = Boolean(piano?.scaduto);
  const vicinoAlTetto =
    (limiti.max_consegne_mese && (uso.consegne_mese || 0) >= limiti.max_consegne_mese * 0.9) ||
    (limiti.max_fattorini && (uso.fattorini || 0) >= limiti.max_fattorini);

  return (
    <Layout title="Impostazioni">
      <div className="max-w-2xl space-y-6" data-testid="settings-page">
        <Tabs value={scheda} onValueChange={setScheda}>
          <div className="sticky top-0 z-10 -mx-1 space-y-2 bg-background/95 px-1 pb-2 pt-1 backdrop-blur">
          <TabsList className="scheda-barra" data-testid="settings-tabs">
            {SCHEDE.map(({ valore, etichetta, icona: Icona }) => (
              <TabsTrigger key={valore} value={valore} className="scheda-pill" data-testid={`scheda-${valore}`}>
                <Icona aria-hidden="true" />
                <span>{etichetta}</span>
              </TabsTrigger>
            ))}
          </TabsList>
          <StatoSalvataggio {...salvataggio} />
          <p className="text-xs text-muted-foreground" data-testid="descrizione-area">
            {SCHEDE.find((area) => area.valore === scheda)?.descrizione}
          </p>
          </div>

          <TabsContent value="operativita" className="space-y-6 mt-4">
            <DatiFarmaciaCard
              {...{
                activeDrivers,
                formData,
                handleSubmit,
                saving,
                setFormData,
                setSettings,
                settings,
              }}
            />
            <OrariConsegnaCard
              onSalva={handleSubmit}
              saving={saving}
              setSettings={setSettings}
              settings={settings}
            />
            <EtichetteConsegnaCard onSalva={handleSubmit} saving={saving} setSettings={setSettings} settings={settings} />
            <FunzioniCard settings={settings} setSettings={setSettings} />
          </TabsContent>

          <TabsContent value="aspetto" className="space-y-6 mt-4">
            <NotificheCard
              {...{
                attive: notificheAttive,
                disponibili: notificheDisponibili,
                inCorso: pushLoading,
                onCambiaNotifiche: handleCambiaNotifiche,
                permesso: notificationPermission,
                setSettings,
                settings,
              }}
            />
            <PreferenzeCard settings={settings} setSettings={setSettings} />
            <MenuCard settings={settings} setSettings={setSettings} />
            <Button type="button" onClick={handleSubmit} disabled={saving} className="w-full" data-testid="salva-avvio">
              <Save className="w-4 h-4 mr-2" />{saving ? 'Salvataggio...' : 'Salva'}
            </Button>
            <AspettoCard
              isInstallable={isInstallable}
              isInstalled={isInstalled}
              pwaSupported={pwaSupported}
              setTheme={setTheme}
              theme={theme}
            />
          </TabsContent>

          <TabsContent value="piano" className="space-y-6 mt-4">
            <PianoCard
              {...{
                limiti,
                piano,
                provaFinita,
                uso,
                vicinoAlTetto,
              }}
            />
            <FunzioniProCard piano={piano} />
          </TabsContent>

          <TabsContent value="dati" className="space-y-6 mt-4">
            {/* Un solo posto per gestire le integrazioni: qui si indica dove
                sono, non si duplica la configurazione. */}
            <ProGate funzione="integrazioni">
              <Card data-testid="rimando-integrazioni">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><Plug className="w-5 h-5 text-primary" />Integrazioni</CardTitle>
                  <CardDescription>Consegna veloce, Winfarm, Dock e import delle vendite.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    Il programma del banco, il tasto di cattura e la chiave del PC si gestiscono
                    nella pagina Integrazioni, insieme allo stato del collegamento.
                  </p>
                  <Button asChild data-testid="apri-integrazioni">
                    <Link to="/integrations">
                      Apri le integrazioni <ArrowRight className="w-4 h-4 ml-2" />
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            </ProGate>
            <EsportaCard piano={piano} />
          </TabsContent>

          <TabsContent value="account" className="space-y-6 mt-4">
            <AccountCard onSaveName={handleSaveName} salvandoNome={salvandoNome} user={user} />
            <Card>
              <CardHeader>
                <CardTitle className="text-base">PharmaTrack</CardTitle>
                <CardDescription>Versione 1.1.0</CardDescription>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                <p>
                  Assistenza:{' '}
                  <a className="underline" href="mailto:assistenza@pharmatrack.it">assistenza@pharmatrack.it</a>
                </p>
              </CardContent>
            </Card>
            <Card className="border-destructive/30">
              <CardHeader>
                <CardTitle className="text-base text-destructive">Zona pericolosa</CardTitle>
                <CardDescription>
                  Cancella la farmacia e i suoi dati: clienti, consegne, fattorini, foto e messaggi se ne vanno
                  subito. Restano 90 giorni, visibili solo all'assistenza, il registro delle azioni, i percorsi dei
                  fattorini e le copie delle consegne eliminate: servono a rispondere a una contestazione e poi si
                  cancellano da soli.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button type="button" variant="destructive" onClick={handleDeleteAccount} disabled={deletingAccount}>
                  {deletingAccount ? 'Eliminazione...' : 'Elimina account'}
                </Button>
              </CardContent>
            </Card>
          </TabsContent>

        </Tabs>
      </div>
    </Layout>
  );
}
