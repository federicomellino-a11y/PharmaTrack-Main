import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { queryClient } from '@/lib/queryClient';
import { API } from '@/lib/config';
import { chiavi, letture } from '@/lib/api';

const AuthContext = createContext(null);

const USER_CACHE_KEY = 'pt_user_cache';

const readCachedUser = () => {
  try {
    const raw = window.localStorage?.getItem(USER_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const writeCachedUser = (value) => {
  try {
    if (value) window.localStorage?.setItem(USER_CACHE_KEY, JSON.stringify(value));
    else window.localStorage?.removeItem(USER_CACHE_KEY);
  } catch { /* storage non disponibile */ }
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => readCachedUser());
  const [loading, setLoading] = useState(() => !readCachedUser());
  const [error, setError] = useState(null);

  const checkAuth = useCallback(async () => {
    try {
      const response = await axios.get(`${API}/auth/me`, { withCredentials: true });
      setUser(response.data);
      writeCachedUser(response.data);
      setError(null);
    } catch (err) {
      setUser(null);
      if (err.response?.status === 401) writeCachedUser(null);
      else setError('Errore di connessione');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { checkAuth(); }, [checkAuth]);

  const login = async (email, password) => {
    const response = await axios.post(`${API}/auth/login`, { email, password }, { withCredentials: true });
    setUser(response.data);
    // Il login costa ~0,5s di hashing: nel frattempo chiediamo i dati della
    // dashboard, cosi' la prima schermata non aspetta due volte di fila.
    // Fire-and-forget: se il prefetch fallisce, le pagine lo richiedono da sole.
    // Chiavi vere, le stesse che leggono le pagine: prima erano ['prefetch', ...]
    // e nessuno le rileggeva, quindi il prefetch non scaldava niente.
    [
      { queryKey: chiavi.statistics, queryFn: letture.statistics },
      { queryKey: chiavi.deliveries('active'), queryFn: letture.deliveries('active') },
      { queryKey: chiavi.customers, queryFn: letture.customers },
    ].forEach((lettura) => {
      queryClient.prefetchQuery({ ...lettura, staleTime: 15_000 }).catch(() => {});
    });
    return response.data;
  };

  const register = async (email, password, name, pharmacyName, pharmacyAddress, pharmacyPhone, pharmacyLat = null, pharmacyLng = null) => {
    const response = await axios.post(`${API}/auth/register`, { email, password, name, pharmacy_name: pharmacyName, pharmacy_address: pharmacyAddress, pharmacy_phone: pharmacyPhone, pharmacy_lat: pharmacyLat, pharmacy_lng: pharmacyLng }, { withCredentials: true });
    // Con la verifica vera l'indirizzo va confermato prima di entrare: in quel
    // caso il server non apre la sessione e non c'e' nessun utente da salvare.
    if (response.data?.verifica_richiesta) return response.data;
    setUser(response.data?.utente || response.data);
    return response.data;
  };

  const loginWithGoogle = async (credential) => {
    const response = await axios.post(`${API}/auth/google`, { credential }, { withCredentials: true });
    setUser(response.data);
    return response.data;
  };

  const logout = async () => {
    setLoading(true);
    try {
      await axios.post(`${API}/auth/logout`, {}, { withCredentials: true, timeout: 10000 });
    } catch (err) {
      // best effort logout: clear local session state even if backend is temporarily unreachable
    } finally {
      setUser(null);
      setError(null);
      setLoading(false);
      if (typeof window !== 'undefined') {
        window.location.replace('/');
      }
    }
  };

  const updateProfile = async (data) => {
    const response = await axios.put(`${API}/auth/profile`, data, { withCredentials: true });
    const nextUser = response?.data && typeof response.data === 'object'
      ? response.data
      : { ...user, ...data, settings: { ...(user?.settings || {}), ...(data?.settings || {}) } };
    setUser(nextUser);
    return nextUser;
  };

  return (
    <AuthContext.Provider value={{ user, setUser, loading, error, login, register, loginWithGoogle, logout, checkAuth, updateProfile, isAuthenticated: !!user }}>
      {children}
    </AuthContext.Provider>
  );
};

