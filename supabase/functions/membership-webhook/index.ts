import {createClient} from 'https://esm.sh/@supabase/supabase-js@2'
import {membershipWebhook} from '../_shared/membershipWebhook.js'

const service=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{
  auth:{persistSession:false,autoRefreshToken:false}
})
Deno.serve(req=>membershipWebhook(req,service,Deno.env))
