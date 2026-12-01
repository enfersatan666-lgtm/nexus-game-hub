import React from 'react';
import { File as FileIcon, FileArchive, FileAudio, FileImage, FileText, FileVideo } from 'lucide-react';

/** Icon for a mime type (file cards, pending previews). */
export const FileTypeIcon: React.FC<{ mime: string; className?: string }> = ({ mime, className }) => {
  const m = mime.toLowerCase();
  const props = { className, 'aria-hidden': true } as const;
  if (m.startsWith('image/')) return <FileImage {...props} />;
  if (m.startsWith('video/')) return <FileVideo {...props} />;
  if (m.startsWith('audio/')) return <FileAudio {...props} />;
  if (m === 'application/zip' || m === 'application/x-zip-compressed') return <FileArchive {...props} />;
  if (m === 'application/pdf' || m === 'text/plain') return <FileText {...props} />;
  return <FileIcon {...props} />;
};
