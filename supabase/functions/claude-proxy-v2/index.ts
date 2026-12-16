import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { handleAI } from '../_shared/handleAI.js'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false }
})

Deno.serve(req => handleAI(req, db, Deno.env, fetch))
