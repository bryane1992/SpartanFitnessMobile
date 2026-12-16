import {supabase} from './supabase';
import {activeAccount} from './accountStorage';

// Fixed funnel events only. Financial records come from RevenueCat.
// Losing a signal offline must never block training or purchasing.
export async function membershipEvent(kind,product=null) {
  try {
    const {id}=activeAccount();
    await supabase.rpc('record_membership_event',{expected_user:id,kind,sku:product});
  } catch {}
}
