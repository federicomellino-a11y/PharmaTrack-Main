import React, { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { API } from '@/lib/config';
import { Layout } from '../../components/Layout';
import { Card, CardContent } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { useAuth } from '../../contexts/AuthContext';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine,
} from 'recharts';
import {
  Package, Users, Truck, Clock, CheckCircle2, Plus, MapPin, TrendingUp,
  ArrowRight, AlertCircle, Wallet, ArrowUpRight, ArrowDownRight, Minus,
} from 'lucide-react';
import { toast } from 'sonner';
import { ensureArray } from '@/lib/collections';
import {
  useStatisticsQuery, useDeliveriesQuery, useCustomersQuery, useDriversQuery,
  useShiftsQuery, usePlanQuery,
} from '@/hooks/queries';
import { DashboardSkeleton } from '../../components/Skeletons';
import MeseInCorso from '../../components/dashboard/MeseInCorso';
import DaGestireOra from '../../components/dashboard/DaGestireOra';
import ConsegneInCorso from '../../components/dashboard/ConsegneInCorso';

import { STATUS_LABELS as statusLabels } from '@/lib/deliveryDisplay';
import { formatCurrency } from '@/lib/format';
import { funzioneAttiva } from '@/lib/funzioniFarmacia';
import { funzioneSbloccata } from '@/lib/funzioniPro';
import { costruisciDaGestire, totaleDaGestire } from '@/lib/homeUrgenti';

const PERIODI = [
  { valore: 'settimanale', etichetta: 'Settimana' },
  { valore: 'mensile', etichetta: 'Mese' },
  { valore: 'annuale', etichetta: 'Anno' },
];

/**
 * "Confronto con ieri": freccia e differenza, con il numero di ieri fra parentesi.
 * Verde quando sale, rosso quando scende, grigio quando e' uguale: il colore dice
 * subito se la giornata va meglio o peggio, senza doverlo leggere.
 */
function ConfrontoIeri({ oggi, ieri }) {
  const differenza = Number(oggi || 0) - Number(ieri || 0);
  const Icona = differenza > 0 ? ArrowUpRight : differenza < 0 ? ArrowDownRight : Minus;
  const tono = differenza > 0
    ? 'text-emerald-600 dark:text-emerald-400'
    : differenza < 0
      ? 'text-destructive'
      : 'text-muted-foreground';
  return (
    <p className={`mt-1 flex items-center gap-1 text-xs ${tono}`} data-testid="confronto-ieri">
      <Icona className="h-3.5 w-3.5 shrink-0" />
      <span className="font-semibold tabular-nums">{differenza > 0 ? `+${differenza}` : differenza}</span>
      <span className="text-muted-foreground">su ieri ({ieri})</span>
    </p>
  );
}

export default function PharmacyDashboard() {
  const navigate = useNavigate();
  const openNewDelivery = () => {
    if (window.location.pathname === '/deliveries') {
      window.dispatchEvent(new Event('pt:new-delivery'));
      return;
    }
    navigate('/deliveries?new=true');
  };
  const { user } = useAuth();
  const [resending, setResending] = useState(false);
  const [periodo, setPeriodo] = useState('settimanale');

  const { data: stats } = useStatisticsQuery();
  const { data: activeDeliveries = [] } = useDeliveriesQuery('active');
  const { data: customers = [], isLoading: customersLoading } = useCustomersQuery();
  const { data: drivers = [] } = useDriversQuery();
  const { data: piano } = usePlanQuery();
  // I turni sono una funzione Professional: se non c'e', non si chiede nulla
  // al server (che risponderebbe 402) e la voce non compare.
  const turniSbloccati = funzioneSbloccata(piano, 'turni_cassa');
  const { data: turni = [] } = useShiftsQuery({ enabled: turniSbloccati });

  const loading = stats === undefined && customersLoading;
  const consegne = ensureArray(activeDeliveries);

  const resendVerification = useCallback(async () => {
    setResending(true);
    try {
      await axios.post(`${API}/auth/resend-verification`, {}, { withCredentials: true });
      toast.success('Email di verifica inviata. Controlla la casella di posta.');
    } catch {
      toast.error('Impossibile inviare l\'email ora. Riprova tra poco.');
    } finally {
      setResending(false);
    }
  }, []);

  const vociDaGestire = useMemo(() => costruisciDaGestire({
    consegne,
    fattorini: ensureArray(drivers),
    turni: ensureArray(turni),
    turniDisponibili: turniSbloccati,
  }), [consegne, drivers, turni, turniSbloccati]);

  if (loading) return (
    <Layout title="Dashboard">
      <DashboardSkeleton />
    </Layout>
  );

  // "Confronta con ieri": si accende in Impostazioni > Aspetto. Senza il numero
  // di ieri un totale non dice se la giornata va bene o male.
  const confrontaConIeri = user?.settings?.kpi_confronto !== false;
  const ieri = stats?.ieri || {};

  // I clienti si contano dall'anagrafica gia' caricata in questa pagina, non dal
  // numero in cache delle statistiche: cosi' il contatore non puo' dire 0 mentre
  // in Clienti ce ne sono due.
  const totaleClienti = ensureArray(customers).length;

  const kpis = [
    { to: '/deliveries', label: 'Consegne oggi', value: stats?.deliveries?.today || 0, sub: `${stats?.deliveries?.today_completed || 0} completate`, ieri: ieri.deliveries, icon: Package, color: 'text-primary', bg: 'bg-primary/10' },
    { to: '/deliveries', label: 'In corso', value: stats?.deliveries?.active || 0, sub: `${stats?.deliveries?.pending || 0} in attesa`, icon: Clock, color: 'text-amber-600', bg: 'bg-amber-500/10', alert: (stats?.deliveries?.pending || 0) > 3 },
    { to: '/archive', label: 'Completate', value: stats?.deliveries?.completed || 0, sub: 'Totale storico', ieri: ieri.delivered, icon: CheckCircle2, color: 'text-emerald-600', bg: 'bg-emerald-500/10' },
    { to: '/customers', label: 'Clienti', value: totaleClienti, sub: 'In anagrafica', icon: Users, color: 'text-violet-600', bg: 'bg-violet-500/10' },
    { to: '/drivers', label: 'Fattorini attivi', value: stats?.drivers?.active || 0, sub: `su ${stats?.drivers?.total || 0} totali`, icon: Truck, color: 'text-blue-600', bg: 'bg-blue-500/10' },
  ];

  // Un solo grafico con il selettore: settimana (7 giorni), mese (30 giorni),
  // anno (12 mesi). Prima il mensile stava in un riquadro a parte, con una
  // logica sua, e i due numeri non si potevano confrontare.
  const serieAndamento = stats?.andamento || {};
  const datiPeriodo = ensureArray(serieAndamento[periodo]).map((punto) => ({
    day: punto.day,
    label: punto.label || punto.day,
    completed: Number(punto.completed || 0),
  }));
  const weeklyChartData = datiPeriodo;
  const hasWeeklyActivity = datiPeriodo.some((entry) => entry.completed > 0);
  // La media della settimana: senza un riferimento il grafico non dice se il
  // martedi' e' stato storto o normale.
  const mediaSettimana = weeklyChartData.length
    ? Math.round((weeklyChartData.reduce((somma, g) => somma + g.completed, 0) / weeklyChartData.length) * 10) / 10
    : 0;
  const cassaInHome = funzioneAttiva(user, 'cassa_home');

  return (
    <Layout title="Dashboard">
      <div className="space-y-5 lg:space-y-1.5 animate-fade-in-up" data-testid="pharmacy-dashboard">

        {/* Intestazione: chi sei, che giorno e', e il gesto che si fa di piu' */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl lg:text-xl font-bold tracking-tight">Ciao {user?.name?.split(' ')[0] || ''}</h1>
            <p className="text-sm text-muted-foreground">
              {new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}
              {' · '}{stats?.deliveries?.today || 0} consegne oggi
            </p>
          </div>
          <Button className="btn-primary shrink-0" onClick={openNewDelivery} data-testid="nuova-consegna-home">
            <Plus className="mr-1.5 h-4 w-4" />Nuova consegna
          </Button>
        </div>

        {/* Email verification banner */}
        {user?.email_verified === false && (
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-5 py-3.5 flex flex-wrap items-center justify-between gap-4" data-testid="verify-email-banner">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-amber-900 dark:text-amber-100">Verifica la tua email</p>
                <p className="text-xs text-amber-800/80 dark:text-amber-200/80 mt-0.5">
                  Conferma <strong>{user?.email}</strong> per proteggere il tuo account. Controlla la posta o richiedi un nuovo link.
                </p>
              </div>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="shrink-0 border-amber-500/40 text-amber-900 dark:text-amber-100 hover:bg-amber-500/20"
              onClick={resendVerification}
              disabled={resending}
              data-testid="resend-verification-btn"
            >
              {resending ? 'Invio…' : 'Reinvia email'}
            </Button>
          </div>
        )}

        {/* Un solo pannello per "com'e' la giornata": i numeri in alto e, sotto,
            le cose da gestire. Prima erano due blocchi separati con la stessa
            funzione, e occupavano il doppio dello spazio. */}
        <Card className="card-exclusive" data-testid="pannello-oggi">
          <CardContent className="p-4 lg:p-3">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">Oggi</h2>
              <Link to="/deliveries" className="text-xs text-primary hover:underline">Tutte le consegne</Link>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5" data-testid="kpi-home">
              {kpis.map((kpi) => (
                <Link
                  key={kpi.label}
                  to={kpi.to}
                  className="block rounded-xl border border-border/70 bg-secondary/20 p-2.5 transition-colors hover:bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  data-testid={`kpi-${kpi.label.toLowerCase().replace(/\s+/g, '-')}`}
                >
                  <div className="mb-1.5 flex items-start justify-between gap-2">
                    <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${kpi.bg}`}>
                      <kpi.icon className={`h-3.5 w-3.5 ${kpi.color}`} />
                    </span>
                    {kpi.alert && <AlertCircle className="h-3.5 w-3.5 text-amber-500" />}
                  </div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{kpi.label}</p>
                  <p className="text-2xl font-black leading-tight tabular-nums">{kpi.value}</p>
                  {confrontaConIeri && kpi.ieri !== undefined ? (
                    <ConfrontoIeri oggi={kpi.value} ieri={kpi.ieri} />
                  ) : (
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{kpi.sub}</p>
                  )}
                </Link>
              ))}
            </div>

            <div className="mt-2.5 border-t border-border pt-2.5">
              <DaGestireOra voci={vociDaGestire} totale={totaleDaGestire(vociDaGestire)} />
            </div>
          </CardContent>
        </Card>

        {/* Consegne in corso: il lavoro di adesso, su una riga sua */}
        <div className="grid gap-3 xl:grid-cols-3" data-testid="lavoro-di-adesso">
          <div className="xl:col-span-3">
            <ConsegneInCorso
              consegne={consegne}
              statusLabels={statusLabels}
              formatCurrency={formatCurrency}
              onNuova={openNewDelivery}
            />
          </div>
        </div>

        {/* Cassa, mese e andamento: tre cose che si guardano insieme, quindi
            stanno insieme. Sul PC il grafico prende due colonne. */}
        <div className="grid gap-3 xl:grid-cols-3" data-testid="cassa-e-andamento">
          {cassaInHome && (
            <div className="space-y-3">
              <Card className="card-exclusive" data-testid="cassa-oggi">
                <CardContent className="p-4 lg:p-2.5">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Wallet className="h-4 w-4 text-primary" />
                      <p className="text-sm font-semibold">Cassa di oggi</p>
                    </div>
                    <Link to="/shifts" className="text-xs text-primary hover:underline">Turni e Cassa</Link>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Totale</p>
                      <p className="text-2xl font-black tabular-nums">€ {(stats?.today_money?.total || 0).toFixed(2).replace('.', ',')}</p>
                      <p className="text-xs text-muted-foreground">{stats?.today_money?.count || 0} consegne incassate</p>
                    </div>
                    <div>
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Contanti</p>
                      <p className="text-lg font-bold tabular-nums">€ {(stats?.today_money?.cash || 0).toFixed(2).replace('.', ',')}</p>
                    </div>
                    <div>
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">POS</p>
                      <p className="text-lg font-bold tabular-nums">€ {(stats?.today_money?.pos || 0).toFixed(2).replace('.', ',')}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
              <MeseInCorso mese={stats?.month} />
            </div>
          )}

          <Card className={`card-exclusive flex flex-col ${cassaInHome ? 'xl:col-span-2' : 'xl:col-span-3'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-primary" />
                <h2 className="text-sm font-semibold">Andamento</h2>
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-secondary/40 p-0.5" role="group" aria-label="Periodo del grafico">
                {PERIODI.map(({ valore, etichetta }) => (
                  <button
                    key={valore}
                    type="button"
                    onClick={() => setPeriodo(valore)}
                    aria-pressed={periodo === valore}
                    data-testid={`periodo-${valore}`}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      periodo === valore
                        ? 'bg-card text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {etichetta}
                  </button>
                ))}
              </div>
            </div>
            <div className="px-2 pb-2 flex-1">
              <div className="h-52 md:h-60 xl:h-full xl:min-h-[140px]">
                {hasWeeklyActivity ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={weeklyChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <defs>
                        <linearGradient id="gComp" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="hsl(221,83%,53%)" stopOpacity={0.32} />
                          <stop offset="95%" stopColor="hsl(221,83%,53%)" stopOpacity={0.04} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                      <XAxis dataKey="label" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={18} />
                      <YAxis allowDecimals={false} stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                      <Tooltip
                        contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '8px', fontSize: '12px' }}
                        labelStyle={{ fontWeight: 600 }}
                      />
                      <ReferenceLine
                        y={mediaSettimana}
                        stroke="hsl(var(--muted-foreground))"
                        strokeDasharray="4 4"
                        strokeWidth={1}
                        label={{ value: `media ${mediaSettimana}`, position: 'insideTopRight', fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                      />
                      <Area type="monotone" dataKey="completed" stroke="hsl(221,83%,53%)" strokeWidth={3} fill="url(#gComp)" name="Completate" />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center px-6 text-center text-muted-foreground">
                    <TrendingUp className="mb-3 h-8 w-8 opacity-40" />
                    <p className="text-sm font-medium">Nessuna consegna completata questa settimana</p>
                    <p className="mt-1 text-xs">Il grafico apparira appena ci saranno consegne.</p>
                  </div>
                )}
              </div>
            </div>
          </Card>
        </div>

      </div>
    </Layout>
  );
}
