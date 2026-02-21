import React, { useState } from 'react';
import ServerSidebar from '@/components/ServerSidebar';
import ChannelSidebar from '@/components/ChannelSidebar';
import ChatArea from '@/components/ChatArea';
import MemberSidebar from '@/components/MemberSidebar';
import FriendsPage from '@/pages/FriendsPage';
import DirectMessagesPage from '@/pages/DirectMessagesPage';
import UserSettingsModal from '@/pages/UserSettingsModal';
import ServerSettingsModal from '@/pages/ServerSettingsModal';
import { useApp } from '@/contexts/AppContext';

const AppLayout: React.FC = () => {
  const { appView, selectedServerId } = useApp();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [serverSettingsOpen, setServerSettingsOpen] = useState(false);

  return (
    <div className="h-screen w-screen flex overflow-hidden">
      <ServerSidebar onOpenSettings={() => setSettingsOpen(true)} />

      {appView === 'channels' && (
        <>
          <ChannelSidebar
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenServerSettings={() => setServerSettingsOpen(true)}
          />
          <ChatArea />
          <MemberSidebar />
        </>
      )}

      {appView === 'friends' && <FriendsPage />}

      {appView === 'dms' && <DirectMessagesPage />}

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
