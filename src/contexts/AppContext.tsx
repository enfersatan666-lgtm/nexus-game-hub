import React, { createContext, useContext, useState, useCallback } from 'react';
import { servers, currentUser, type User, type Server } from '@/data/mockData';

interface AppState {
  isAuthenticated: boolean;
  user: User;
  activeServerId: string;
  activeChannelId: string;
  showMembersSidebar: boolean;
  login: () => void;
  logout: () => void;
  setActiveServer: (id: string) => void;
  setActiveChannel: (id: string) => void;
  toggleMembersSidebar: () => void;
  getActiveServer: () => Server | undefined;
}

const AppContext = createContext<AppState | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [activeServerId, setActiveServerId] = useState('s1');
  const [activeChannelId, setActiveChannelId] = useState('c1');
  const [showMembersSidebar, setShowMembersSidebar] = useState(true);

  const login = useCallback(() => setIsAuthenticated(true), []);
  const logout = useCallback(() => setIsAuthenticated(false), []);
  const setActiveServer = useCallback((id: string) => {
    setActiveServerId(id);
    const server = servers.find(s => s.id === id);
    if (server?.channels.length) {
      const firstText = server.channels.find(c => c.type === 'text');
      if (firstText) setActiveChannelId(firstText.id);
    }
  }, []);
  const getActiveServer = useCallback(() => servers.find(s => s.id === activeServerId), [activeServerId]);

  return (
    <AppContext.Provider value={{
      isAuthenticated, user: currentUser, activeServerId, activeChannelId,
      showMembersSidebar, login, logout,
      setActiveServer, setActiveChannel: setActiveChannelId,
      toggleMembersSidebar: () => setShowMembersSidebar(p => !p),
      getActiveServer,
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
