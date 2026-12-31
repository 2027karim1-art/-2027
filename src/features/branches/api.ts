import { supabase } from '@/lib/supabaseClient';
import { logger } from '@/core/utils/logger';

export * from './services/crossBranchActivityService';

export interface BranchListItem {
  id: string;
  name: string;
  code: string | null;
}

export const listCompanyBranches = async (companyId: string): Promise<BranchListItem[]> => {
  const { data, error } = await supabase
    .from('branches')
    .select('id, name, code')
    .eq('company_id', companyId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as BranchListItem[];
};

export interface BranchNotificationPayload {
  id?: string;
  company_id: string;
  target_branch_id: string;
  message: string;
  created_at?: string;
}

export const subscribeToBranchNotifications = (
  companyId: string,
  onNotification: (payload: BranchNotificationPayload) => void
) => {
  const channel = supabase
    .channel('branch-notifications')
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'branch_notifications',
        filter: `company_id=eq.${companyId}`,
      },
      payload => {
        onNotification(payload.new as BranchNotificationPayload);
      }
    )
    .subscribe((status, err) => {
      if ((status as string) === 'SUBSCRIBED') {
        logger.debug('BranchesAPI', 'Subscribed to cross-branch notifications');
      } else if (err) {
        console.error('Error subscribing to cross-branch notifications:', err);
      }
    });

  return () => {
    void supabase.removeChannel(channel);
  };
};
