import React, { useState } from 'react';
import ServerSidebar from '@/components/ServerSidebar';
import ChannelSidebar from '@/components/ChannelSidebar';
import ChatArea from '@/components/ChatArea';
import MemberSidebar from '@/components/MemberSidebar';
import FriendsPage from '@/pages/FriendsPage';
import DirectMessagesPage from '@/pages/DirectMessagesPage';
import UserSettingsModal from '@/pages/UserSettingsModal';
import { useApp } from '@/contexts/AppContext';

const AppLayout: React.FC = () => {
  const { appView } = useApp();
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <div className="h-screen w-screen flex overflow-hidden">
      <ServerSidebar onOpenSettings={() => setSettingsOpen(true)} />

      {appView === 'channels' && (
        <>
          <ChannelSidebar onOpenSettings={() => setSettingsOpen(true)} />
          <ChatArea />
          <MemberSidebar />
        </>
      )}

      {appView === 'friends' && (
        <>
          <FriendsPage />
        </>
      )}

      {appView === 'dms' && (
        <>
          <DirectMessagesPage />
        </>
      )}

      <UserSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
};

export default AppLayout;
