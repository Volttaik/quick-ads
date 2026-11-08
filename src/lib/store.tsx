'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import type { Ad, AdInput, AppNotification, DashboardStats, Profile, Review, UserPreferences } from '@/lib/types';
import type { PackageCode } from '@/lib/packages';

type Store = {
  loggedIn: boolean;
  profile: Profile;
  loading: boolean;
  /** True once the advertisement list has been fetched, even if it is empty. */
  adsLoaded: boolean;
  /** Set when the advertisement list itself could not be loaded. */
  loadError: string;
  ads: Ad[];
  reviews: Review[];
  notifications: AppNotification[];
  stats: DashboardStats | null;
  preferences: UserPreferences | null;
  /** True while the guided first-time tour is open. */
  onboardingOpen: boolean;
  openOnboarding: () => void;
  finishOnboarding: (outcome: 'completed' | 'skipped') => Promise<void>;
  refresh: () => Promise<void>;
  refreshAds: () => Promise<void>;
  exploreAds: Ad[];
  loadExplore: () => Promise<void>;
  addAd: (input: AdInput) => Promise<Ad>;
  updateAd: (id: string, input: AdInput) => Promise<Ad>;
  deleteAd: (id: string) => Promise<void>;
  adAction: (id: string, action: 'submit' | 'pause' | 'resume') => Promise<Ad>;
  startPayment: (
    id: string,
    packageCode?: PackageCode,
  ) => Promise<{ authorizationUrl: string; reference: string }>;
  updateProfile: (input: Record<string, unknown>) => Promise<void>;
  replyReview: (id: string, reply: string) => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  logout: () => Promise<void>;
};

const Ctx = createContext<Store | null>(null);

/**
 * Client API helper with a hard timeout. Without one, a stalled Turso/lambda
 * request keeps the workspace in its loading state forever and every page
 * that depends on shared data looks empty until the browser is reloaded.
 */
async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  const forwardAbort = () => controller.abort();
  init?.signal?.addEventListener('abort', forwardAbort);
  try {
    const response = await fetch(url, {
      ...init,
      headers: {
        ...(init?.body ? { 'content-type': 'application/json' } : {}),
        ...init?.headers,
      },
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    });
    const data = (await response.json().catch(() => ({}))) as T & { error?: string; fields?: Record<string, string> };
    if (!response.ok) {
      const detail = data.fields ? Object.values(data.fields)[0] : undefined;
      throw new Error(detail || data.error || 'Request failed.');
    }
    return data;
  } catch (error) {
    if ((error as { name?: string })?.name === 'AbortError') {
      throw new Error('The request took too long to respond. Check your connection and try again.');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    init?.signal?.removeEventListener('abort', forwardAbort);
  }
}

export function StoreProvider({ initialUser, children }: { initialUser: Profile; children: ReactNode }) {
  const router = useRouter();
  const [profile, setProfile] = useState(initialUser);
  const [ads, setAds] = useState<Ad[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const onboardingChecked = useRef(false);
  const [exploreAds, setExploreAds] = useState<Ad[]>([]);
  const [loading, setLoading] = useState(true);
  const [adsLoaded, setAdsLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  // Shared in-flight guard: the layout and the My Ads page both refresh on
  // mount, and two overlapping responses must not fight over the same state.
  const inFlight = useRef<Promise<void> | null>(null);

  const refresh = useCallback((): Promise<void> => {
    if (inFlight.current) return inFlight.current;

    const task = (async () => {
      setLoading(true);
      try {
        // Each dataset is independent: a failing reviews/settings request must
        // not throw away a good advertisement response (which would make My Ads
        // look empty) and vice versa.
        const [adData, reviewData, notificationData, dashboardData, settingsData] = await Promise.allSettled([
          api<{ ads: Ad[] }>('/api/ads'),
          api<{ reviews: Review[] }>('/api/reviews'),
          api<{ notifications: AppNotification[] }>('/api/notifications'),
          api<{ stats: DashboardStats }>('/api/dashboard'),
          api<{ preferences: UserPreferences }>('/api/settings'),
        ]);

        const rejected = [adData, reviewData, notificationData, dashboardData, settingsData].filter(
          (result): result is PromiseRejectedResult => result.status === 'rejected',
        );
        const authExpired = rejected.some(
          (result) => result.reason instanceof Error && /sign in|unauthorized/i.test(result.reason.message),
        );

        if (adData.status === 'fulfilled') {
          setAds(adData.value.ads);
          setAdsLoaded(true);
        }
        if (reviewData.status === 'fulfilled') setReviews(reviewData.value.reviews);
        if (notificationData.status === 'fulfilled') setNotifications(notificationData.value.notifications);
        if (dashboardData.status === 'fulfilled') setStats(dashboardData.value.stats);
        if (settingsData.status === 'fulfilled') setPreferences(settingsData.value.preferences);

        const adsError =
          adData.status === 'rejected' && !authExpired
            ? adData.reason instanceof Error
              ? adData.reason.message
              : 'Could not load your advertisements.'
            : '';
        setLoadError(adsError);

        if (authExpired) {
          router.replace('/login');
        } else if (adsError) {
          toast.error(adsError);
        }
      } catch (error) {
        // The helper handles its own errors, but never leave `loading` true.
        setLoadError(error instanceof Error ? error.message : 'Could not load your workspace.');
      } finally {
        setLoading(false);
      }
    })();

    inFlight.current = task;
    void task.finally(() => {
      if (inFlight.current === task) inFlight.current = null;
    });
    return task;
  }, [router]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The tour is driven by the account preference, not this browser: it opens
  // once for a new account, and never again after it is completed or skipped.
  useEffect(() => {
    if (onboardingChecked.current || !preferences) return;
    onboardingChecked.current = true;
    if (!preferences.onboardingCompleted) setOnboardingOpen(true);
  }, [preferences]);

  const openOnboarding = useCallback(() => setOnboardingOpen(true), []);

  const finishOnboarding = useCallback(async (outcome: 'completed' | 'skipped') => {
    setOnboardingOpen(false);
    try {
      const data = await api<{ preferences: UserPreferences }>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({ onboarding: outcome }),
      });
      setPreferences(data.preferences);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save your onboarding progress.');
    }
  }, []);

  /** Dashboard numbers are a nicety: a failure here must not fail a saved ad. */
  const settleStats = useCallback(async () => {
    try {
      const data = await api<{ stats: DashboardStats }>('/api/dashboard');
      setStats(data.stats);
    } catch {
      // Keep the previous stats; the mutation already succeeded.
    }
  }, []);

  const refreshAds = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<{ ads: Ad[] }>('/api/ads');
      setAds(data.ads);
      setAdsLoaded(true);
      setLoadError('');
      await settleStats();
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load your advertisements.');
    } finally {
      setLoading(false);
    }
  }, [settleStats]);

  const addAd = useCallback(async (input: AdInput) => {
    const data = await api<{ ad: Ad }>('/api/ads', { method: 'POST', body: JSON.stringify(input) });
    setAds((current) => [data.ad, ...current]);
    setAdsLoaded(true);
    void settleStats();
    return data.ad;
  }, [settleStats]);

  const submitAd = useCallback(async (id: string) => {
    const data = await api<{ ad: Ad }>(`/api/ads/${id}/actions`, {
      method: 'POST',
      body: JSON.stringify({ action: 'submit' as const }),
    });
    setAds((current) => current.map((ad) => (ad.id === id ? data.ad : ad)));
    void settleStats();
    return data.ad;
  }, [settleStats]);

  const updateAd = useCallback(async (id: string, input: AdInput) => {
    const data = await api<{ ad: Ad }>(`/api/ads/${id}`, { method: 'PATCH', body: JSON.stringify(input) });
    setAds((current) => current.map((ad) => (ad.id === id ? data.ad : ad)));
    return data.ad;
  }, []);

  const deleteAd = useCallback(async (id: string) => {
    await api(`/api/ads/${id}`, { method: 'DELETE' });
    setAds((current) => current.filter((ad) => ad.id !== id));
    void settleStats();
  }, [settleStats]);

  const adAction = useCallback(async (id: string, action: 'submit' | 'pause' | 'resume') => {
    const data = await api<{ ad: Ad }>(`/api/ads/${id}/actions`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    setAds((current) => current.map((ad) => (ad.id === id ? data.ad : ad)));
    void settleStats();
    return data.ad;
  }, [settleStats]);

  const startPayment = useCallback(async (id: string, packageCode?: PackageCode) => {
    const data = await api<{
      payment: { authorizationUrl: string; reference: string; amount: number; currency: string };
    }>('/api/payments/initialize', {
      method: 'POST',
      body: JSON.stringify({ adId: id, ...(packageCode ? { packageCode } : {}) }),
    });
    return data.payment;
  }, []);

  const updateProfile = useCallback(async (input: Record<string, unknown>) => {
    const data = await api<{ user: Profile }>('/api/profile', { method: 'PATCH', body: JSON.stringify(input) });
    setProfile(data.user);
  }, []);

  const replyReview = useCallback(async (id: string, reply: string) => {
    await api(`/api/reviews/${id}`, { method: 'PATCH', body: JSON.stringify({ reply }) });
    setReviews((current) => current.map((review) => (review.id === id ? { ...review, reply } : review)));
  }, []);

  const markRead = useCallback(async (id: string) => {
    const data = await api<{ notifications: AppNotification[] }>('/api/notifications', {
      method: 'PATCH',
      body: JSON.stringify({ id }),
    });
    setNotifications(data.notifications);
  }, []);

  const markAllRead = useCallback(async () => {
    const data = await api<{ notifications: AppNotification[] }>('/api/notifications', {
      method: 'PATCH',
      body: JSON.stringify({}),
    });
    setNotifications(data.notifications);
  }, []);

  const loadExplore = useCallback(async () => {
    const data = await api<{ ads: Ad[] }>('/api/ads?explore=1');
    setExploreAds(data.ads);
  }, []);

  const logout = useCallback(async () => {
    await api('/api/auth/logout', { method: 'POST' });
    router.push('/');
  }, [router]);

  const value = useMemo<Store>(
    () => ({
      loggedIn: true,
      profile,
      loading,
      adsLoaded,
      loadError,
      ads,
      reviews,
      notifications,
      stats,
      preferences,
      refresh,
      refreshAds,
      exploreAds,
      loadExplore,
      addAd,
      updateAd,
      deleteAd,
      adAction,
      startPayment,
      updateProfile,
      replyReview,
      markRead,
      markAllRead,
      logout,
      onboardingOpen,
      openOnboarding,
      finishOnboarding,
    }),
    [
      profile,
      loading,
      adsLoaded,
      loadError,
      ads,
      reviews,
      notifications,
      stats,
      preferences,
      refresh,
      refreshAds,
      exploreAds,
      loadExplore,
      addAd,
      updateAd,
      deleteAd,
      adAction,
      startPayment,
      updateProfile,
      replyReview,
      markRead,
      markAllRead,
      logout,
      onboardingOpen,
      openOnboarding,
      finishOnboarding,
    ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const store = useContext(Ctx);
  if (!store) throw new Error('StoreProvider is missing.');
  return store;
}

export const naira = (value: number) => '₦' + Math.round(value || 0).toLocaleString('en-NG');
export const compact = (value: number) => Intl.NumberFormat('en', { notation: 'compact' }).format(value || 0);
export const byStatus = (ads: Ad[], status: Ad['submissionStatus'] | 'all') =>
  status === 'all' ? ads : ads.filter((ad) => ad.submissionStatus === status);
export const groupedAds = (ads: Ad[]) => {
  const groups = new Map<string, Ad[]>([
    ['published', [] as Ad[]],
    ['processing', [] as Ad[]],
    ['pending', [] as Ad[]],
    ['failed', [] as Ad[]],
    ['cancelled', [] as Ad[]],
    ['awaiting_payment', [] as Ad[]],
    ['draft', [] as Ad[]],
  ]);
  for (const ad of ads) {
    const key = (ad.submissionStatus === 'draft' ? 'draft' : ad.submissionStatus) as string;
    if (groups.has(key)) groups.get(key)!.push(ad);
  }
  return groups;
};
