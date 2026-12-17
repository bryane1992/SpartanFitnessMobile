begin;

-- Build 92 reads conversations from local SQLite. The only online client
-- operation is sending the reviewed issue preview and receiving its UUID.
-- Do not change the service role, legacy rows or the account deletion cascade.
revoke all on table public.coach_messages from public, anon, authenticated;
grant insert (user_id, session_id, role, content, actions), select (id)
  on table public.coach_messages to authenticated;

-- Restrict the existing owner policy even when there are additional
-- permissive policies. A receipt does not entitle the app to message text.
create policy "Only coach report receipts" on public.coach_messages
  as restrictive for select to authenticated
  using (user_id = (select auth.uid()) and session_id = 'coach-issue-v1'
    and role = 'assistant' and actions->>'kind' = 'issue');

create policy "Only reviewed coach issue records" on public.coach_messages
  as restrictive for insert to authenticated
  with check (
    user_id = (select auth.uid()) and session_id = 'coach-issue-v1'
    and role = 'assistant'
    and starts_with(content, E'GritOS · Coach issue\n')
    and char_length(content) <= 12000
    and actions in (
      '{"kind":"issue","version":1,"includeText":false}'::jsonb,
      '{"kind":"issue","version":1,"includeText":true}'::jsonb
    )
  );

commit;
