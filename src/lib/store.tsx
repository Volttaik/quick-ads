'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import type { Ad, AdInput, AppNotification, DashboardStats, Profile, Review, UserPreferences } from '@/lib/types';

type Store = {
  loggedIn: boolean;
  profile: Profile;
  loading: boolean;
  ads: Ad[];
  reviews: Review[];
  notifications: AppNotification[];
  stats: DashboardStats | null;
  preferences: UserPreferences | null;
  refresh: () => Promise<void>;
  refreshAds: () => Promise<void>;
  exploreAds: Ad[];
  loadExplore: () => Promise<void>;
  addAd: (input: AdInput) => Promise<Ad>;
  updateAd: (id: string, input: AdInput) => Promise<Ad>;
  deleteAd: (id: string) => Promise<void>;
  adAction: (id: string, action: 'submit' | 'archive') => Promise<Ad>;
  updateProfile: (input: Record<string, unknown>) => Promise<void>;
  replyReview: (id: string, reply: string) => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  logout: () => Promise<void>;
};

const Ctx = createContext<Store | null>(null);

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...init?.headers,
    },
    credentials: 'same-origin',
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string; fields?: Record<string, string> };
  if (!response.ok) {
    const detail = data.fields ? Object.values(data.fields)[0] : undefined;
    throw new Error(detail || data.error || 'Request failed.');
  }
  return data;
}

export function StoreProvider({ initialUser, children }: { initialUser: Profile; children: ReactNode }) {
  const router = useRouter();
  const [profile, setProfile] = useState(initialUser);
  const [ads, setAds] = useState<Ad[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [exploreAds, setExploreAds] = useState<Ad[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const [adData, reviewData, notificationData, dashboardData, settingsData] = await Promise.all([
        api<{ ads: Ad[] }>('/api/ads'),
        api<{ reviews: Review[] }>('/api/reviews'),
        api<{ notifications: AppNotification[] }>('/api/notifications'),
        api<{ stats: DashboardStats }>('/api/dashboard'),
        api<{ preferences: UserPreferences }>('/api/settings'),
      ]);
      setAds(adData.ads);
      setReviews(reviewData.reviews);
      setNotifications(notificationData.notifications);
      setStats(dashboardData.stats);
      setPreferences(settingsData.preferences);
    } catch (error) {
      if (error instanceof Error && /sign in|unauthorized/i.test(error.message)) {
        router.replace('/login');
      } else {
        toast.error(error instanceof Error ? error.message : 'Could not load your workspace.');
      }
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const refreshAds = useCallback(async () => {
    const data = await api<{ ads: Ad[] }>('/api/ads');
    setAds(data.ads);
    const dashboardData = await api<{ stats: DashboardStats }>('/api/dashboard');
    setStats(dashboardData.stats);
  }, []);

  const addAd = useCallback(async (input: AdInput) => {
    const data = await api<{ ad: Ad }>('/api/ads', { method: 'POST', body: JSON.stringify(input) });
    setAds((current) => [data.ad, ...current]);
    const dashboardData = await api<{ stats: DashboardStats }>('/api/dashboard');
    setStats(dashboardData.stats);
    return data.ad;
  }, []);

  const submitAd = useCallback(async (id: string) => {
    const data = await api<{ ad: Ad }>(`/api/ads/${id}/actions`, {
      method: 'POST',
      body: JSON.stringify({ action: 'submit' as const }),
    });
    setAds((current) => current.map((ad) => (ad.id === id ? data.ad : ad)));
    const dashboardData = await api<{ stats: DashboardStats }>('/api/dashboard');
    setStats(dashboardData.stats);
    return data.ad;
  }, []);

  const updateAd = useCallback(async (id: string, input: AdInput) => {
    const data = await api<{ ad: Ad }>(`/api/ads/${id}`, { method: 'PATCH', body: JSON.stringify(input) });
    setAds((current) => current.map((ad) => (ad.id === id ? data.ad : ad)));
    return data.ad;
  }, []);

  const deleteAd = useCallback(async (id: string) => {
    await api(`/api/ads/${id}`, { method: 'DELETE' });
    setAds((current) => current.filter((ad) => ad.id !== id));
    const dashboardData = await api<{ stats: DashboardStats }>('/api/dashboard');
    setStats(dashboardData.stats);
  }, []);

  const adAction = useCallback(async (id: string, action: 'submit' | 'archive') => {
    const data = await api<{ ad: Ad }>(`/api/ads/${id}/actions`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    setAds((current) => current.map((ad) => (ad.id === id ? data.ad : ad)));
    const dashboardData = await api<{ stats: DashboardStats }>('/api/dashboard');
    setStats(dashboardData.stats);
    return data.ad;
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
    router.refresh();
  }, [router]);

  const value = useMemo<Store>(
    () => ({
      loggedIn: true,
      profile,
      loading,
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
      updateProfile,
      replyReview,
      markRead,
      markAllRead,
      logout,
    }),
    [
      profile,
      loading,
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
      updateProfile,
      replyReview,
      markRead,
      markAllRead,
      logout,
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
    ['draft', [] as Ad[]],
  ]);
  for (const ad of ads) {
    const key = (ad.submissionStatus === 'draft' ? 'draft' : ad.submissionStatus) as string;
    if (groups.has(key)) groups.get(key)!.push(ad);
  }
  return groups;
};
