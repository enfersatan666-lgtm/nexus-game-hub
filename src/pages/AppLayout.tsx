import React from 'react';
import ServerSidebar from '@/components/ServerSidebar';
import ChannelSidebar from '@/components/ChannelSidebar';
import ChatArea from '@/components/ChatArea';
import MemberSidebar from '@/components/MemberSidebar';

const AppLayout: React.FC = () => {
  return (
    <div className="h-screen w-screen flex overflow-hidden">
      <ServerSidebar />
      <ChannelSidebar />
      <ChatArea />
      <MemberSidebar />
    </div>
  );
};

export default AppLayout;
