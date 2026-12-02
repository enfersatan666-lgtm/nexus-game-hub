import React, { useState, useEffect } from 'react';
import ServerSidebar from '@/components/ServerSidebar';
import ChannelSidebar from '@/components/ChannelSidebar';
import ChatArea from '@/components/ChatArea';
import MemberSidebar from '@/components/MemberSidebar';
import FriendsPage from '@/pages/FriendsPage';
import DirectMessagesPage from '@/pages/DirectMessagesPage';
import UserSettingsModal from '@/pages/UserSettingsModal';
import ServerSettingsModal from '@/pages/ServerSettingsModal';
import { useApp } from '@/contexts/AppContext';
import NotificationListener from '@/components/notifications/NotificationListener';
import OfflineBanner from '@/components/system/OfflineBanner';
import { useBillingReturn } from '@/components/billing/useBillingReturn';

const AppLayout: React.FC = () => {
  const { appView, selectedServerId, selectedChannelId, showMembersSidebar } = useApp();
  useBillingReturn();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [serverSettingsOpen, setServerSettingsOpen] = useState(false);
  // Small screens: channel panel becomes a slide-over drawer
  const [channelsOpen, setChannelsOpen] = useState(false);

  // Close the drawer after navigating (channel / server / view change) or on Escape
  useEffect(() => { setChannelsOpen(false); }, [selectedChannelId, selectedServerId, appView]);
  useEffect(() => {
    if (!channelsOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setChannelsOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [channelsOpen]);

  return (
    <div className="nexus-mesh h-screen w-screen flex gap-3 p-3 overflow-hidden">
      <NotificationListener />
      <OfflineBanner />
      <ServerSidebar
        onOpenSettings={() => setSettingsOpen(true)}
        onToggleChannels={() => setChannelsOpen(p => !p)}
        channelsOpen={channelsOpen}
      />

      {appView === 'channels' && (
        <>
          {/* Backdrop for the small-screen drawer */}
          {channelsOpen && (
            <div
              aria-hidden
              className="lg:hidden fixed inset-0 z-30 bg-black/50 backdrop-blur-sm animate-nexus-fade-in"
              onClick={() => setChannelsOpen(false)}
            />
          )}
          <div
            className={`flex-shrink-0 h-full lg:static lg:translate-x-0 lg:opacity-100 lg:pointer-events-auto lg:z-auto transition-all duration-300 ease-out
              max-lg:fixed max-lg:top-3 max-lg:bottom-3 max-lg:left-[92px] max-lg:z-40
              ${channelsOpen ? 'max-lg:translate-x-0 max-lg:opacity-100' : 'max-lg:-translate-x-4 max-lg:opacity-0 max-lg:pointer-events-none'}`}
          >
            <ChannelSidebar
              onOpenSettings={() => setSettingsOpen(true)}
              onOpenServerSettings={() => setServerSettingsOpen(true)}
            />
          </div>

          <main
            className="nexus-panel nexus-panel-enter flex-1 min-w-0 flex flex-col bg-background"
            style={{ animationDelay: '120ms' }}
          >
            <ChatArea />
          </main>

          {/* Members: hidden on screens narrower than xl */}
          {showMembersSidebar && (
            <aside
              aria-label="Members"
              className="hidden xl:flex nexus-panel nexus-panel-enter flex-shrink-0 flex-col"
              style={{ animationDelay: '180ms' }}
            >
              <MemberSidebar />
            </aside>
          )}
        </>
      )}

      {appView === 'friends' && (
        <main className="nexus-panel nexus-panel-enter flex-1 min-w-0 flex bg-background" style={{ animationDelay: '100ms' }}>
          <FriendsPage />
        </main>
      )}

      {appView === 'dms' && (
        <main className="nexus-panel nexus-panel-enter flex-1 min-w-0 flex bg-background" style={{ animationDelay: '100ms' }}>
          <DirectMessagesPage />
        </main>
      )}

      <UserSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      {selectedServerId && (
        <ServerSettingsModal
          open={serverSettingsOpen}
          onClose={() => setServerSettingsOpen(false)}
          serverId={selectedServerId}
        />
      )}
    </div>
  );
};

export default AppLayout;
