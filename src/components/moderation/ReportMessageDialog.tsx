// STUB — implemented by the Moderation agent. Keeps the contract from docs/schema-0004.md.
import React from 'react';

export interface ReportMessageDialogProps {
  message: { id: string; channel_id: string };
  serverId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const ReportMessageDialog: React.FC<ReportMessageDialogProps> = () => null;

export default ReportMessageDialog;
