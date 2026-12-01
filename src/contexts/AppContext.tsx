import React, { createContext, useContext, useState, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import type { Profile } from '@/types/database';

export type AppView = 'channels' | 'friends' | 'dms';

interface AppState {
  selectedServerId: string | null;
  selectedChannelId: string | null;
  showMembersSidebar: boolean;
  /** Profil de l'utilisateur courant (source: AuthContext, toujours a jour apres une modification). */
  currentUserProfile: Profile | null;
  refreshProfile: () => Promise<Profile | null>;
  /** Incremente quand un serveur est renomme / change d'icone (a ecouter pour recharger la liste). */
  serversVersion: number;
  notifyServersChanged: () => void;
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
  const { profile: currentUserProfile, refreshProfile } = useAuth();
  const [serversVersion, setServersVersion] = useState(0);
  const notifyServersChanged = useCallback(() => setServersVersion(v => v + 1), []);
  const [selectedServerId, setSelectedServerIdState] = useState<string | null>(null);
  const [selectedChannelId, setSelectedChannelIdState] = useState<string | null>(null);
  const [showMembersSidebar, setShowMembersSidebar] = useState(true);
  const [activeVoiceChannelId, setActiveVoiceChannelId] = useState<string | null>(null);
  const [appView, setAppViewState] = useState<AppView>('channels');
  const [selectedDMUserId, setSelectedDMUserIdState] = useState<string | null>(null);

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
      refreshProfile,
      serversVersion,
      notifyServersChanged,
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
