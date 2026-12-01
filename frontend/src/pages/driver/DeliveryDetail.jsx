import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import axios from 'axios';
import { useQueryClient } from '@tanstack/react-query';
import { chiavi, letture } from '@/lib/api';
import { prossimaAzione } from '@/lib/deliveryActions';
import { ETICHETTE_FATTORINO } from '@/lib/deliveryDisplay';
import { ensureArray } from '@/lib/collections';
import { API } from '@/lib/config';
import { requestWithOfflineQueue, pendingOperationsForDelivery, flushOfflineQueue } from '@/lib/offlineQueue';
import { queuePhoto, flushQueuedPhotos, listQueuedPhotos } from '@/lib/offlinePhotos';
import BarraAzioneFissa from '../../components/driver/BarraAzioneFissa';
import StatoSincronizzazione from '../../components/driver/StatoSincronizzazione';
import { noteOperative, statoDellaSincronizzazione } from '@/lib/giroFattorino';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import L from 'leaflet';
import { Card, CardContent } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { ArrowLeft, MapPin, Phone, Package, Navigation, CheckCircle2, Play, MessageSquare, LogOut, Banknote, CreditCard, Calculator, Camera, Loader2, AlertTriangle, CloudOff } from 'lucide-react';
import { toast } from 'sonner';
import { confirmAction } from '../../components/ConfirmDialog';
import 'leaflet/dist/leaflet.css';
import { geocodeAddress as geocodeWithRateLimit } from '../../lib/geocoding';
import { useDriverAuth } from '../../contexts/DriverAuthContext';


// Fix Leaflet marker icon
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

export default function DriverDeliveryDetail() {
  const queryClient = useQueryClient();
  const { deliveryId } = useParams();
  const navigate = useNavigate();
  const { logout } = useDriverAuth();
  const [delivery, setDelivery] = useState(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [photoUrl, setPhotoUrl] = useState(null);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [coordinates, setCoordinates] = useState(null);
  // Cosa e' rimasto sul telefono: operazioni in coda e foto non ancora caricate.
  const [daSincronizzare, setDaSincronizzare] = useState({ operazioni: [], foto: 0 });
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [erroreSinc, setErroreSinc] = useState(null);

  const aggiornaCoda = async () => {
    const operazioni = pendingOperationsForDelivery(deliveryId);
    let foto = 0;
    try {
      const tutte = await listQueuedPhotos();
      foto = tutte.filter((item) => item.deliveryId === deliveryId).length;
    } catch {
      foto = 0;
    }
    setDaSincronizzare({ operazioni, foto });
  };

  useEffect(() => { aggiornaCoda(); }, [deliveryId]);

  useEffect(() => {
    const torna = () => { setOnline(true); setErroreSinc(null); aggiornaCoda(); };
    const cade = () => { setOnline(false); aggiornaCoda(); };
    window.addEventListener('online', torna);
    window.addEventListener('offline', cade);
    return () => {
      window.removeEventListener('online', torna);
      window.removeEventListener('offline', cade);
    };
  }, [deliveryId]);

  // Il pulsante Riprova della barra di stato: manda quello che e' rimasto e
  // ricarica la consegna, senza far uscire il fattorino dalla schermata.
  const sincronizza = async () => {
    try {
      await flushOfflineQueue(axios);
      await flushQueuedPhotos(API);
      setErroreSinc(null);
    } catch (errore) {
      setErroreSinc(errore?.message || 'Sincronizzazione non riuscita');
    } finally {
      await aggiornaCoda();
    }
  };

  useEffect(() => {
    fetchDelivery();
  }, [deliveryId]);

  const fetchDelivery = async () => {
    try {
      const response = await queryClient.fetchQuery({
        queryKey: chiavi.consegneFattorino,
        queryFn: letture.consegneFattorino,
      });
      const found = ensureArray(response).find(d => d.delivery_id === deliveryId);
      if (found) {
        setDelivery(found);
        if (found.customer_lat != null && found.customer_lng != null) {
          setCoordinates({ lat: found.customer_lat, lng: found.customer_lng });
        } else {
          loadCoordinates(found.customer_address).catch(() => null);
        }
      } else {
        toast.error('Consegna non trovata');
        navigate('/driver');
      }
    } catch (err) {
      toast.error('Errore nel caricamento');
    } finally {
      setLoading(false);
    }
  };

  const loadCoordinates = async (address) => {
    try {
      const coords = await geocodeWithRateLimit(address);
      if (coords) {
        setCoordinates(coords);
      }
    } catch (err) {
      console.error('Geocoding error:', err);
    }
  };

  useEffect(() => {
    let cancelled = false;
    flushQueuedPhotos(API).then((res) => {
      if (cancelled || res.uploaded === 0) return;
      toast.success(`${res.uploaded} foto in coda caricate`);
      fetchDelivery();
    });
    return () => { cancelled = true; };
  }, []);

  const [failurePanel, setFailurePanel] = useState(false);
  const [failureReason, setFailureReason] = useState('Cliente assente');
  const [failureNote, setFailureNote] = useState('');

  const reportFailure = async () => {
    setUpdating(true);
    try {
      const note = [failureReason, failureNote.trim()].filter(Boolean).join(' · ');
      const result = await requestWithOfflineQueue(axios, {
        method: 'put',
        url: `${API}/driver/deliveries/${deliveryId}/status`,
        data: { status: 'not_delivered', failure_reason: note.slice(0, 200) },
        label: 'Consegna non riuscita',
      });
      toast.success(result.queued ? 'Segnalazione salvata: si invia appena torna la rete' : 'Consegna segnalata come non riuscita');
      navigate('/driver');
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Segnalazione non riuscita');
    } finally {
      setUpdating(false);
      setFailurePanel(false);
    }
  };

  const updateStatus = async (newStatus) => {
    setUpdating(true);
    try {
      const result = await requestWithOfflineQueue(axios, {
        method: 'put',
        url: `${API}/driver/deliveries/${deliveryId}/status`,
        data: { status: newStatus },
        label: `Stato consegna: ${newStatus}`,
      });

      const statusMessages = {
        picked_up: 'Consegna ritirata',
        in_transit: 'In consegna',
        delivered: 'Consegna completata!'
      };

      if (result.queued) {
        toast.success('Sei offline: aggiornamento salvato, sincronizzo appena torna la rete');
        aggiornaCoda();
      } else {
        toast.success(statusMessages[newStatus]);
      }
      
      if (newStatus === 'delivered') {
        navigate('/driver');
      } else {
        fetchDelivery();
      }
    } catch (err) {
      toast.error('Errore aggiornamento stato');
    } finally {
      setUpdating(false);
    }
  };

  const uploadPhoto = async (file) => {
    if (!file) return;
    setPhotoPreview(URL.createObjectURL(file));
    setPhotoUploading(true);
    try {
      const fd = new FormData();
      fd.append('delivery_id', deliveryId);
      fd.append('file', file);
      const { data } = await axios.post(`${API}/photos/upload`, fd, { withCredentials: true });
      setPhotoUrl(data.cloudinary_url || data.secure_url || 'ok');
      toast.success('Foto di consegna caricata');
    } catch (err) {
      if (!err.response) {
        try {
          await queuePhoto(file, deliveryId);
          setPhotoUrl('queued');
          aggiornaCoda();
          toast.success('Foto salvata sul telefono: si carica appena torna la rete');
        } catch {
          toast.error('Rete assente e memoria non disponibile: riprova con connessione');
          setPhotoPreview(null);
        }
      } else {
        toast.error(err.response?.data?.detail || 'Errore caricamento foto');
        setPhotoPreview(null);
      }
    } finally { setPhotoUploading(false); }
  };

  const statusLabels = ETICHETTE_FATTORINO;

  // Le icone restano qui: sono disegno, non regola. Il passo no, sta in lib.
  const ICONE_AZIONE = { picked_up: Package, in_transit: Play, delivered: CheckCircle2 };

  const getNextAction = () => {
    const azione = prossimaAzione(delivery?.status, 'fattorino');
    if (!azione) return null;
    return { label: azione.etichetta, status: azione.stato, icon: ICONE_AZIONE[azione.stato] };
  };

  if (loading) {
    return (
      <div className="dark min-h-screen flex items-center justify-center bg-[#09090B]">
        <div className="spinner"></div>
      </div>
    );
  }

  if (!delivery) {
    return null;
  }

  const nextAction = getNextAction();
  const note = noteOperative(delivery);
  const statoSinc = statoDellaSincronizzazione({
    online,
    inAttesa: daSincronizzare.operazioni.length + daSincronizzare.foto,
    errore: erroreSinc,
  });

  return (
    <div className="dark min-h-screen bg-[#09090B] pb-44" data-testid="delivery-detail">
      {/* Map */}
      <div className="h-64 relative">
        {coordinates ? (
          <MapContainer
            center={[coordinates.lat, coordinates.lng]}
            zoom={15}
            className="h-full w-full"
            zoomControl={false}
          >
            <TileLayer
              attribution='&copy; OpenStreetMap contributors'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <Marker position={[coordinates.lat, coordinates.lng]}>
              <Popup>
                <div className="text-center">
                  <strong>{delivery.customer_name}</strong>
                  <br />
                  {delivery.customer_address}
                </div>
              </Popup>
            </Marker>
          </MapContainer>
        ) : (
          <div className="h-full w-full bg-zinc-900 flex items-center justify-center">
            <MapPin className="w-8 h-8 text-zinc-700" />
          </div>
        )}

        {/* Back button */}
        <button 
          onClick={() => navigate('/driver')}
          className="absolute top-4 left-4 z-[1000] w-10 h-10 rounded-full glass flex items-center justify-center"
        >
          <ArrowLeft className="w-5 h-5 text-white" />
        </button>
      </div>

      {/* Content */}
      <div className="px-4 -mt-6 relative z-10">
        <Card className="bg-zinc-900/95 border-zinc-800 backdrop-blur-sm rounded-t-3xl">
          <CardContent className="p-5">
            {/* Header */}
            <div className="flex items-start justify-between mb-4">
              <div>
                <h1 className="text-xl font-bold text-white">{delivery.customer_name}</h1>
                <div className="flex gap-2 mt-2">
                  <Badge className={`status-${delivery.status}`}>
                    {statusLabels[delivery.status]}
                  </Badge>

                </div>
              </div>
            </div>

            <div className="mb-4">
              <StatoSincronizzazione
                stato={statoSinc}
                compatta={daSincronizzare.operazioni.length === 0 && daSincronizzare.foto === 0}
                onRiprova={() => sincronizza()}
              />
            </div>

            {/* Cosa e' rimasto sul telefono: prima non si vedeva da nessuna parte */}
            {(daSincronizzare.operazioni.length > 0 || daSincronizzare.foto > 0) && (
              <div
                className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3"
                data-testid="operazioni-non-sincronizzate"
              >
                <p className="flex items-center gap-2 text-sm font-semibold text-amber-700 dark:text-amber-300">
                  <CloudOff className="w-4 h-4" />
                  Non ancora sincronizzato ({daSincronizzare.operazioni.length + daSincronizzare.foto})
                </p>
                <ul className="mt-2 space-y-1 text-sm text-amber-800 dark:text-amber-200">
                  {daSincronizzare.operazioni.map((operazione) => (
                    <li key={operazione.id} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                      <span className="flex-1">{operazione.label}</span>
                      <span className="text-xs opacity-80">
                        {new Date(operazione.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </li>
                  ))}
                  {daSincronizzare.foto > 0 && (
                    <li className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                      <span className="flex-1">
                        {daSincronizzare.foto === 1 ? '1 foto di consegna' : `${daSincronizzare.foto} foto di consegna`}
                      </span>
                    </li>
                  )}
                </ul>
                <p className="mt-2 text-xs text-amber-800/80 dark:text-amber-200/80">
                  Partono da sole appena il telefono torna in rete.
                </p>
              </div>
            )}

            {/* Info */}
            <div className="space-y-4 mb-6">
              <div className="flex items-start gap-3 p-3 rounded-lg bg-zinc-800/50">
                <MapPin className="w-5 h-5 text-teal-400 mt-0.5" />
                <div>
                  <p className="text-sm text-zinc-400">Indirizzo</p>
                  <p className="text-white">{delivery.customer_address}</p>
                </div>
              </div>

              <div className="flex items-center gap-3 p-3 rounded-lg bg-zinc-800/50">
                <Phone className="w-5 h-5 text-teal-400" />
                <div className="flex-1">
                  <p className="text-sm text-zinc-400">Telefono</p>
                  <a href={`tel:${delivery.customer_phone}`} className="text-white hover:text-teal-400">
                    {delivery.customer_phone}
                  </a>
                </div>
                <Button 
                  variant="outline" 
                  size="sm"
                  className="border-teal-500/50 text-teal-400"
                  asChild
                >
                  <a href={`tel:${delivery.customer_phone}`}>
                    Chiama
                  </a>
                </Button>
              </div>

              {note.length > 0 && (
                <div className="flex items-start gap-3 p-3 rounded-lg bg-zinc-800/50" data-testid="note-consegna">
                  <Package className="w-5 h-5 text-teal-400 mt-0.5" />
                  <div>
                    <p className="text-sm text-zinc-400">Note</p>
                    {note.map((riga, posizione) => (
                      <p key={`nota-${posizione}`} className="text-white leading-snug">{riga}</p>
                    ))}
                  </div>
                </div>
              )}

              {/* Payment Info */}
              {delivery.amount && (
                <div className="p-4 rounded-lg bg-zinc-800/50 border border-zinc-700">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm text-zinc-400">Pagamento</span>
                    <div className="flex items-center gap-2">
                      {delivery.payment_method === 'cash' ? (
                        <>
                          <Banknote className="w-4 h-4 text-emerald-400" />
                          <span className="text-emerald-400 text-sm">Contanti</span>
                        </>
                      ) : (
                        <>
                          <CreditCard className="w-4 h-4 text-blue-400" />
                          <span className="text-blue-400 text-sm">POS</span>
                        </>
                      )}
                    </div>
                  </div>
                  
                  <div className="text-center mb-3">
                    <p className="text-sm text-zinc-500">Da incassare</p>
                    <p className="text-3xl font-bold text-white">
                      {new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(delivery.amount)}
                    </p>
                  </div>

                  {delivery.payment_method === 'cash' && delivery.change_due > 0 && (
                    <div className="p-3 rounded-lg bg-amber-500/20 border border-amber-500/40">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Calculator className="w-5 h-5 text-amber-400" />
                          <div>
                            <p className="text-xs text-amber-400/80">Cliente paga con</p>
                            <p className="text-lg font-bold text-amber-400">
                              {new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(delivery.amount_given)}
                            </p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-xs text-amber-400/80">Resto da dare</p>
                          <p className="text-xl font-bold text-amber-400">
                            {new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(delivery.change_due)}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Foto di consegna (POD) */}
            <div className="mb-6 p-4 rounded-lg bg-zinc-800/50 border border-zinc-700">
              <div className="flex items-center justify-between mb-3">
                <p className="text-sm text-zinc-400">Foto di consegna</p>
                {photoUrl && (
                  <span className="text-xs text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />Caricata
                  </span>
                )}
              </div>
              {photoPreview ? (
                <div className="relative">
                  <img src={photoPreview} alt="Foto consegna" className="w-full h-40 object-cover rounded-lg border border-zinc-700" />
                  {photoUploading && (
                    <div className="absolute inset-0 bg-black/60 rounded-lg flex items-center justify-center">
                      <Loader2 className="w-6 h-6 text-white animate-spin" />
                    </div>
                  )}
                </div>
              ) : (
                <label className="w-full h-24 border-2 border-dashed border-zinc-600 rounded-lg flex flex-col items-center justify-center gap-1 text-zinc-400 cursor-pointer">
                  <Camera className="w-6 h-6" />
                  <span className="text-sm">Scatta o scegli una foto</span>
                  <input type="file" accept="image/*" capture="environment" className="hidden"
                    onChange={(e) => uploadPhoto(e.target.files && e.target.files[0])} />
                </label>
              )}
              {photoPreview && !photoUrl && !photoUploading && (
                <button type="button" className="mt-2 text-xs text-teal-400 underline"
                  onClick={() => setPhotoPreview(null)}>Riprova</button>
              )}
            </div>

            {/* Actions */}
            <div className="space-y-3">
              {/* Status update button */}
              {!failurePanel ? (
                <Button
                  variant="outline"
                  className="w-full border-red-500/40 text-red-300 hover:text-red-200 hover:border-red-400"
                  onClick={() => setFailurePanel(true)}
                  data-testid="report-failure"
                >
                  <AlertTriangle className="w-4 h-4 mr-2" />
                  Non consegnata
                </Button>
              ) : (
                <div className="rounded-2xl border border-red-500/30 bg-red-500/5 p-3 space-y-3" data-testid="failure-panel">
                  <p className="text-xs font-semibold text-red-200">Perché non è stata consegnata?</p>
                  <div className="flex flex-wrap gap-2">
                    {['Cliente assente', 'Indirizzo errato', 'Rifiutata dal cliente', 'Importo non disponibile'].map((reason) => (
                      <button
                        key={reason}
                        type="button"
                        onClick={() => setFailureReason(reason)}
                        className={`rounded-full px-3 py-1.5 text-xs border transition-colors ${failureReason === reason ? 'bg-red-500 text-black border-red-400 font-semibold' : 'border-zinc-600 text-zinc-300'}`}
                      >
                        {reason}
                      </button>
                    ))}
                  </div>
                  <input
                    value={failureNote}
                    onChange={(event) => setFailureNote(event.target.value)}
                    placeholder="Nota per la farmacia (facoltativa)"
                    className="w-full rounded-lg bg-zinc-900 border border-zinc-700 px-3 py-2 text-sm text-white outline-none focus:border-red-400"
                  />
                  <div className="flex gap-2">
                    <Button variant="ghost" className="flex-1 text-zinc-300" onClick={() => setFailurePanel(false)} disabled={updating}>
                      Annulla
                    </Button>
                    <Button className="flex-1 bg-red-500 hover:bg-red-600 text-black font-semibold" onClick={reportFailure} disabled={updating}>
                      {updating ? 'Invio...' : 'Conferma'}
                    </Button>
                  </div>
                </div>
              )}

            </div>
          </CardContent>
        </Card>
      </div>

      <BarraAzioneFissa
        indirizzo={delivery.customer_address}
        telefono={delivery.customer_phone}
        disabilitata={updating}
        principale={nextAction ? {
          etichetta: updating ? 'Aggiornamento…' : nextAction.label,
          icona: nextAction.icon,
          testid: `update-status-${nextAction.status}`,
          onClick: async () => {
            if (nextAction.status === 'delivered' && !photoUrl) {
              const proceed = await confirmAction({
                title: 'Consegna senza foto',
                description: 'Non hai caricato la prova di consegna. Confermi comunque?',
                confirmLabel: 'Conferma consegna',
              });
              if (!proceed) return;
            }
            updateStatus(nextAction.status);
          },
        } : null}
      />

      {/* Bottom Navigation */}
      <nav className="mobile-nav">
        <div className="flex justify-around">
          <Link to="/driver" className="mobile-nav-item">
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
