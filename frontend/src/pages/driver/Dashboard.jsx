import { vaInviataPosizione } from '@/lib/driverLocation';
import ListaConsegneFattorino from '../../components/driver/ListaConsegneFattorino';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { API } from '@/lib/config';
import { useDriverAuth } from '../../contexts/DriverAuthContext';
import { Card, CardContent } from '../../components/ui/card';
import TestataFattorino from '../../components/driver/TestataFattorino';
import CardTurno from '../../components/driver/CardTurno';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Package, MapPin, MessageSquare, LogOut, LocateFixed, ShieldAlert, MapPinned } from 'lucide-react';
import { toast } from 'sonner';
import { ETICHETTE_FATTORINO as statusLabels } from '@/lib/deliveryDisplay';
import { ensureArray } from '@/lib/collections';
import { useQueryClient } from '@tanstack/react-query';
import { useDriverDeliveriesQuery, useDriverShiftQuery } from '@/hooks/queries';
import { flushOfflineQueue, getPendingCount } from '@/lib/offlineQueue';
import StatoSincronizzazione from '../../components/driver/StatoSincronizzazione';
import BarraAzioneFissa from '../../components/driver/BarraAzioneFissa';
import { prossimaConsegna, statoDellaSincronizzazione } from '@/lib/giroFattorino';
import { flushQueuedPhotos } from '@/lib/offlinePhotos';


export default function DriverDashboard() {
  const { driver, logout, updateLocation } = useDriverAuth();
  const navigate = useNavigate();
  const [deliveries, setDeliveries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [locationStatus, setLocationStatus] = useState('idle');
  const [shift, setShift] = useState(null);
  const [shiftLoading, setShiftLoading] = useState(false);
  const watchIdRef = useRef(null);
  const lastSentLocationRef = useRef(null);
  const [pendingSync, setPendingSync] = useState(getPendingCount());
  const [erroreSincronizzazione, setErroreSincronizzazione] = useState(null);
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  const queryClient = useQueryClient();
  // Le letture passano dalla cache condivisa; lo stato locale resta la fonte
  // per gli aggiornamenti live (posizione, websocket, coda offline).
  const {
    data: deliveriesCache,
    isLoading: deliveriesLoading,
    isError: deliveriesError,
  } = useDriverDeliveriesQuery({ staleTime: 30000 });
  const { data: shiftCache } = useDriverShiftQuery({ staleTime: 30000 });

  useEffect(() => {
    if (deliveriesLoading) return;
    if (deliveriesError) { setLoading(false); return; }
    if (!deliveriesCache) return;
    setDeliveries(ensureArray(deliveriesCache));
    setLoading(false);
  }, [deliveriesCache, deliveriesLoading, deliveriesError]);

  useEffect(() => {
    if (shiftCache) setShift(shiftCache.shift || null);
  }, [shiftCache]);

  const syncPending = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setPendingSync(getPendingCount());
      return { synced: 0, dropped: 0, remaining: getPendingCount() };
    }
    let result;
    let photos;
    try {
      result = await flushOfflineQueue(axios);
      photos = await flushQueuedPhotos(API);
    } catch (errore) {
      // Prima l'errore finiva solo nella console del browser: il fattorino
      // vedeva "consegnata" e non sapeva che in farmacia non era arrivato
      // niente. Ora lo stato diventa rosso con il pulsante Riprova.
      setErroreSincronizzazione(errore?.message || 'Sincronizzazione non riuscita');
      setPendingSync(getPendingCount());
      return { synced: 0, dropped: 0, remaining: getPendingCount() };
    }
    setErroreSincronizzazione(null);
    setPendingSync(result.remaining + photos.remaining);
    if (result.synced > 0 || photos.uploaded > 0) {
      const parts = [];
      if (result.synced > 0) parts.push(`${result.synced} aggiornament${result.synced === 1 ? 'o' : 'i'}`);
      if (photos.uploaded > 0) parts.push(`${photos.uploaded} foto`);
      toast.success(`${parts.join(' e ')} sincronizzati`);
      fetchDeliveries();
    }
    return result;
  }, []);

  useEffect(() => {
    syncPending();

    const handleOnline = () => {
      setOnline(true);
      syncPending();
    };
    const handleOffline = () => {
      setOnline(false);
      setPendingSync(getPendingCount());
      toast.info('Sei offline: le operazioni restano in coda e partono al ritorno della rete');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    const timer = setInterval(() => {
      if (navigator.onLine) syncPending();
    }, 60000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearInterval(timer);
    };
  }, [syncPending]);

  useEffect(() => {
    fetchDeliveries();
    fetchShift();

    const handleNewDelivery = () => {
      fetchDeliveries();
      fetchShift();
      toast.info('Nuova consegna assegnata!');
    };

    const handleShiftSettled = () => {
      fetchShift();
      toast.success('La farmacia ha confermato il turno');
    };

    // La farmacia puo' annullare o ripristinare una consegna mentre il
    // fattorino ha la dashboard aperta: senza questo listener il suo elenco
    // resta indietro e si ritrova una consegna che non esiste piu'.
    const handleDeliveryUpdate = (event) => {
      const stato = event?.detail?.status;
      fetchDeliveries();
      fetchShift();
      if (stato === 'cancelled') toast.info('Una consegna e\' stata annullata dalla farmacia');
      else if (event?.detail?.reason === 'restored') toast.success('Una consegna e\' tornata nel tuo giro');
    };

    window.addEventListener('new_delivery', handleNewDelivery);
    window.addEventListener('delivery_update', handleDeliveryUpdate);
    window.addEventListener('shift_settled', handleShiftSettled);
    return () => {
      window.removeEventListener('new_delivery', handleNewDelivery);
      window.removeEventListener('delivery_update', handleDeliveryUpdate);
      window.removeEventListener('shift_settled', handleShiftSettled);
    };
  }, []);

  const fetchShift = async () => {
    await queryClient.invalidateQueries({ queryKey: ['driver-shift'] });
  };

  const handleStartShift = async () => {
    setShiftLoading(true);
    try {
      const res = await axios.post(`${API}/driver/shifts/start`, {}, { withCredentials: true });
      setShift(res.data?.shift || null);
      toast.success('Turno iniziato — buona consegna!');
    } catch {
      toast.error('Errore avvio turno');
    } finally {
      setShiftLoading(false);
    }
  };

  const handleCloseShift = async () => {
    if (!shift) return;
    const expectedCash = shift.totals?.cash_total ?? 0;
    const declared = window.prompt(
      `Chiudi turno?\n\nIncasso atteso in contanti: €${Number(expectedCash).toFixed(2)}\n\nQuanto consegni alla farmacia? (puoi anche lasciare vuoto)`,
      expectedCash ? expectedCash.toFixed(2) : ''
    );
    if (declared === null) return;
    let declaredCash = null;
    if (declared.trim() !== '') {
      const parsed = parseFloat(declared.replace(',', '.'));
      if (!Number.isNaN(parsed)) declaredCash = parsed;
    }
    setShiftLoading(true);
    try {
      await axios.post(`${API}/driver/shifts/close`, { declared_cash: declaredCash }, { withCredentials: true });
      toast.success('Turno chiuso · in attesa conferma farmacia');
      fetchShift();
    } catch {
      toast.error('Errore chiusura turno');
    } finally {
      setShiftLoading(false);
    }
  };

  const fetchDeliveries = async () => {
    try {
      await queryClient.invalidateQueries({ queryKey: ['driver-deliveries'] });
    } catch {
      toast.error('Errore nel caricamento consegne');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const clearLocationWatch = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const publishLocation = useCallback(async (position) => {
    const lat = position.coords.latitude;
    const lng = position.coords.longitude;
    const now = Date.now();
    const previous = lastSentLocationRef.current;

    if (!vaInviataPosizione(previous, { lat, lng }, now)) {
      setLocationStatus('enabled');
      return;
    }

    await updateLocation(lat, lng);
    lastSentLocationRef.current = { lat, lng, timestamp: now };
    setLocationStatus('enabled');
  }, [updateLocation]);

  const startLocationSharing = useCallback((silent = false) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationStatus('unsupported');
      if (!silent) toast.error('Geolocalizzazione non supportata su questo dispositivo');
      return;
    }

    if (watchIdRef.current !== null) {
      setLocationStatus('enabled');
      return;
    }

    setLocationStatus('requesting');

    const handleSuccess = (position) => {
      publishLocation(position).catch(() => {
        setLocationStatus('error');
      });
    };

    const handleError = (error) => {
      clearLocationWatch();
      if (error.code === 1) {
        setLocationStatus('denied');
        if (!silent) toast.error('Permesso posizione negato. Attivalo dalle impostazioni del browser.');
        return;
      }
      setLocationStatus('error');
      if (!silent) toast.error('Impossibile attivare la posizione live');
    };

    watchIdRef.current = navigator.geolocation.watchPosition(handleSuccess, handleError, {
      enableHighAccuracy: true,
      maximumAge: 10000,
      timeout: 15000,
    });
  }, [clearLocationWatch, publishLocation]);

  useEffect(() => {
    let mounted = true;

    const hydratePermission = async () => {
      if (typeof navigator === 'undefined' || !navigator.permissions?.query) return;
      try {
        const permission = await navigator.permissions.query({ name: 'geolocation' });
        if (!mounted) return;
        if (permission.state === 'granted') {
          startLocationSharing(true);
        } else if (permission.state === 'denied') {
          setLocationStatus('denied');
        }
      } catch {
        // Safari may not support permissions query for geolocation
      }
    };

    hydratePermission();

    return () => {
      mounted = false;
      clearLocationWatch();
    };
  }, [clearLocationWatch, startLocationSharing]);

  const handleRefresh = () => {
    setRefreshing(true);
    fetchDeliveries();
  };

  const safeDeliveries = ensureArray(deliveries);
  const prossima = prossimaConsegna(safeDeliveries);
  const stato = statoDellaSincronizzazione({ online, inAttesa: pendingSync, errore: erroreSincronizzazione });
  const activeDeliveries = safeDeliveries.filter((delivery) => ['assigned', 'picked_up', 'in_transit'].includes(delivery.status));
  const pendingConfirmDeliveries = safeDeliveries.filter((delivery) => delivery.status === 'delivered_pending_confirmation');
  const completedTodayCount = safeDeliveries.filter((delivery) => {
    if (!['delivered', 'delivered_pending_confirmation'].includes(delivery.status)) return false;
    const ref = delivery.actual_delivery || delivery.updated_at;
    if (!ref) return false;
    return new Date(ref).toDateString() === new Date().toDateString();
  }).length;

  if (loading) {
    return (
      <div className="dark min-h-screen flex items-center justify-center bg-[#09090B]">
        <div className="spinner"></div>
      </div>
    );
  }

  return (
    <div className="dark min-h-screen bg-[#09090B] pb-40" data-testid="driver-dashboard">
      <TestataFattorino driver={driver} refreshing={refreshing} onAggiorna={handleRefresh} />

      <div className="px-4 py-4 space-y-4">
        <StatoSincronizzazione stato={stato} onRiprova={() => syncPending()} />
        <CardTurno shift={shift} inCorso={shiftLoading} onInizia={handleStartShift} onChiudi={handleCloseShift} />

        <div className="grid grid-cols-2 gap-3">
          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardContent className="p-4 text-center">
              <p className="text-3xl font-bold text-teal-400">{activeDeliveries.length}</p>
              <p className="text-sm text-zinc-400">Consegne attive</p>
            </CardContent>
          </Card>
          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardContent className="p-4 text-center">
              <p className="text-3xl font-bold text-emerald-400">{completedTodayCount}</p>
              <p className="text-sm text-zinc-400">Completate oggi</p>
            </CardContent>
          </Card>
        </div>

        <Card className={`border ${locationStatus === 'enabled' ? 'border-emerald-500/30 bg-emerald-500/10' : 'border-amber-500/30 bg-amber-500/10'}`}>
          <CardContent className="p-4">
            <div className="flex items-start gap-3">
              <div className={`rounded-2xl p-2 ${locationStatus === 'enabled' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}`}>
                {locationStatus === 'enabled' ? <MapPinned className="h-5 w-5" /> : <ShieldAlert className="h-5 w-5" />}
              </div>
              <div className="flex-1">
                <p className="font-semibold text-white">
                  {locationStatus === 'enabled' ? 'Posizione live attiva' : 'Attiva la posizione live'}
                </p>
                <p className="mt-1 text-sm text-zinc-300">
                  {locationStatus === 'enabled'
                    ? 'La farmacia può vederti nella schermata Tracking durante le consegne in corso.'
                    : 'Per comparire sulla mappa Tracking, tocca il pulsante qui sotto e consenti l’accesso alla posizione del browser.'}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {locationStatus !== 'enabled' ? (
                    <Button
                      type="button"
                      className="bg-teal-500 text-black hover:bg-teal-600"
                      onClick={() => startLocationSharing(false)}
                    >
                      <LocateFixed className="mr-2 h-4 w-4" />
                      {locationStatus === 'requesting' ? 'Richiesta permesso…' : 'Attiva posizione live'}
                    </Button>
                  ) : (
                    <Badge className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                      Tracking attivo
                    </Badge>
                  )}
                  {locationStatus === 'denied' && (
                    <span className="text-xs text-amber-200">Permesso negato: abilitalo dalle impostazioni del browser e riprova.</span>
                  )}
                  {locationStatus === 'unsupported' && (
                    <span className="text-xs text-amber-200">Questo dispositivo non supporta la geolocalizzazione web.</span>
                  )}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="px-4">
        <h2 className="text-lg font-semibold text-white mb-3 flex items-center gap-2">
          <Package className="w-5 h-5 text-teal-400" />
          Le tue consegne
        </h2>

        {activeDeliveries.length === 0 ? (
          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardContent className="py-12 text-center">
              <Package className="w-12 h-12 text-zinc-600 mx-auto mb-4" />
              <p className="text-zinc-400">Nessuna consegna assegnata</p>
              <p className="text-zinc-500 text-sm mt-1">Le nuove consegne appariranno qui</p>
            </CardContent>
          </Card>
        ) : (
          <ListaConsegneFattorino consegne={activeDeliveries} />
        )}
      </div>

      <BarraAzioneFissa
        indirizzo={prossima?.customer_address || ''}
        telefono={prossima?.customer_phone || ''}
        principale={prossima ? {
          etichetta: `Prossima · ${prossima.customer_name}`,
          icona: Package,
          testid: 'apri-prossima-consegna',
          onClick: () => navigate(`/driver/delivery/${prossima.delivery_id}`),
        } : null}
      />

      <nav className="mobile-nav">
        <div className="flex justify-around">
          <Link to="/driver" className="mobile-nav-item active">
            <Package className="w-5 h-5" />
            <span>Consegne</span>
          </Link>
          <Link to="/driver/chat" className="mobile-nav-item">
            <MessageSquare className="w-5 h-5" />
            <span>Chat</span>
          </Link>
          <button onClick={logout} className="mobile-nav-item">
            <LogOut className="w-5 h-5" />
            <span>Esci</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
