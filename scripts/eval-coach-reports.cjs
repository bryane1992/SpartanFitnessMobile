const assert=require('node:assert/strict');
const {createClient}=require('@supabase/supabase-js');
const {lookup}=require('./coach-issues.cjs');

module.exports=async ({load,log})=>{
  const {coachReport,decisionRecord,failureCode}=load('../src/core/coachDiagnostics');
  const {sendCoachReport}=load('../src/data/coachReports');
  const {supabase}=load('../src/data/supabase');
  const reference='0e54f6e8-b70f-4a27-9352-a7b27250227c';
  const privateText='PRIVATE MESSAGE';
  const d=decisionRecord('fallback','preview',{
    intent:'fatigue',reason:failureCode(new Error('Network failed '+privateText)),
    workout:{title:privateText},reply:{
      signal:{type:'fatigue',legs:true,upper:true,severity:'mild'},
      options:[{recommended:true,actions:[{type:'replaceSession',candidateId:'restore-full',note:privateText}]},{},{}],
      context:{profile:{email:privateText}}
    }
  });
  const history=[{role:'user',content:privateText},{role:'assistant',content:'Reply',diagnostic:d}];
  const preview=coachReport(history,1);
  assert(!preview.includes(privateText));
  assert.match(preview,/Reason · connection/);
  assert.match(preview,/Recommended · restore-full/);
  assert.match(coachReport(history,1,true),/PRIVATE MESSAGE/);
  assert.equal(failureCode(Error('Subsequent edit')),'changed_plan');
  assert.equal(failureCode(Error('Coach API 429')),'rate_limit');
  const old=coachReport([{role:'assistant',content:'Neither mobility routine avoids both areas. '+privateText}],0);
  assert.match(old,/previous two-area rule/);
  assert(!old.includes(privateText));

  // Use real PostgREST request construction with an entirely synthetic transport.
  const requests=[];
  const fake=createClient('https://fixture.invalid','test',{auth:{persistSession:false,autoRefreshToken:false},
    global:{fetch:async(url,options)=>{
      const u=new URL(url);
      assert.equal(u.pathname,'/rest/v1/coach_messages');
      requests.push({u,options});
      const write=options.method==='POST';
      const row={id:reference,created_at:'2026-12-16',content:preview,user_id:privateText};
      return Response.json(write?{id:reference}:[row],{status:write?201:200});
    }}});
  const oldSession=supabase.auth.getSession;
  try {
    await assert.rejects(sendCoachReport(preview,false),/authenticated/);
    assert.equal(requests.length,0);
    supabase.from=fake.from.bind(fake);
    supabase.auth.getSession=async()=>({data:{session:{user:{id:'owner'}}}});
    assert.equal(await sendCoachReport(preview,false),reference);
    const write=requests[0];
    assert.deepEqual(JSON.parse(write.options.body),{
      user_id:'owner',session_id:'coach-issue-v1',role:'assistant',content:preview,
      actions:{kind:'issue',version:1,includeText:false}
    });
    assert.equal(write.u.searchParams.get('select'),'id');
  } finally {
    supabase.auth.getSession=oldSession;
    delete supabase.from;
  }
  await assert.rejects(lookup(fake,'*'),/Invalid report/);
  assert.deepEqual(await lookup(fake,'--list'),[{id:reference,created_at:'2026-12-16'}]);
  assert.equal(requests[1].u.searchParams.get('select'),'id,created_at');
  assert.deepEqual(await lookup(fake,reference),[{id:reference,created_at:'2026-12-16',report:preview}]);
  assert.equal(requests[2].u.searchParams.get('id'),'eq.'+reference);
  for (const {u,options} of requests.slice(1)) {
    assert.equal(options.method,'GET');
    assert.equal(u.searchParams.get('role'),'eq.assistant');
    assert.equal(u.searchParams.get('session_id'),'eq.coach-issue-v1');
    assert.equal(u.searchParams.get('actions->>kind'),'eq.issue');
  }
  log('PASS submitted report privacy, scoped staff lookup, older recovery issue, signed-out refusal and simulated receipt');
};
