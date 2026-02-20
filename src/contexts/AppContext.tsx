import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import type { Profile } from '@/types/database';

export type AppView = 'channels' | 'friends' | 'dms';

interface AppState {
  selectedServerId: string | null;
  selectedChannelId: string | null;
  showMembersSidebar: boolean;
  currentUserProfile: Profile | null;
  // Voice channel state
  activeVoiceChannelId: string | null;
  setActiveVoiceChannel: (id: string | null) => void;
  setSelectedServer: (id: string | null) => void;
  setSelectedChannel: (id: string | null) => void;
  toggleMembersSidebar: () => void;
  // Navigation view
  appView: AppView;
  setAppView: (view: AppView) => void;
  // DM state
  selectedDMUserId: string | null;
  setSelectedDMUser: (userId: string | null) => void;
  // Legacy compat
  activeServerId: string;
  activeChannelId: string;
  getActiveServer: () => undefined;
}

const AppContext = createContext<AppState | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [selectedServerId, setSelectedServerIdState] = useState<string | null>(null);
  const [selectedChannelId, setSelectedChannelIdState] = useState<string | null>(null);
  const [showMembersSidebar, setShowMembersSidebar] = useState(true);
  const [currentUserProfile, setCurrentUserProfile] = useState<Profile | null>(null);
  const [activeVoiceChannelId, setActiveVoiceChannelId] = useState<string | null>(null);
  const [appView, setAppViewState] = useState<AppView>('channels');
  const [selectedDMUserId, setSelectedDMUserIdState] = useState<string | null>(null);

  // Fetch user profile when user logs in
  useEffect(() => {
    if (!user) { setCurrentUserProfile(null); return; }
    supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setCurrentUserProfile(data as Profile);
      });
  }, [user]);

  const setSelectedServer = useCallback((id: string | null) => {
    setSelectedServerIdState(id);
    setSelectedChannelIdState(null); // reset channel on server change
    setAppViewState('channels');
  }, []);

  const setSelectedChannel = useCallback((id: string | null) => {
    setSelectedChannelIdState(id);
  }, []);

  const setAppView = useCallback((view: AppView) => {
    setAppViewState(view);
  }, []);

  const setSelectedDMUser = useCallback((userId: string | null) => {
    setSelectedDMUserIdState(userId);
    setAppViewState('dms');
  }, []);

  return (
    <AppContext.Provider value={{
      selectedServerId,
      selectedChannelId,
      showMembersSidebar,
      currentUserProfile,
      activeVoiceChannelId,
      setActiveVoiceChannel: setActiveVoiceChannelId,
      setSelectedServer,
      setSelectedChannel,
      toggleMembersSidebar: () => setShowMembersSidebar(p => !p),
      appView,
      setAppView,
      selectedDMUserId,
      setSelectedDMUser,
      // Legacy compat
      activeServerId: selectedServerId ?? '',
      activeChannelId: selectedChannelId ?? '',
      getActiveServer: () => undefined,
    }}>
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
};
