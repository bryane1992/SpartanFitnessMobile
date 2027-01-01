// In-memory plans and persisted chat history. Only the optional interpreter
// can use the network. Everything supplied to it comes from synthetic fixtures.
const assert = require('node:assert/strict');
const runtime = require('../offline-runtime.cjs');
const fixtures = require('../athlete-sweep/fixtures.cjs');

module.exports = async function replay(name, overrides, infer, counts, out, play) {
  const {load, sql, storage} = runtime();
  const db = load('../src/data/database');
  const dates = load('../src/core/planDates');
  const {generateAIPlan} = load('../src/core/aiPlanGenerator');
  const {directSessionRequest,coachThread} = load('../src/core/coachDay');
  const {buildExerciseMenu} = load('../src/core/menuBuilder');
  const {detectArchetype,adjustArchetypeForEquipment} = load('../src/core/archetypes');
  const {trainingCatalog} = load('../src/core/trainingCatalog');
  const {replacementPool,replacements} = load('../src/core/exerciseOptions');
  const {recordedExercise} = load('../src/core/planAccess');
  const {resolveChoice,historyText} = load('../src/core/coachFollowup');
  const {prepareChatTurn} = load('../src/core/semanticCoach');
  const {parseIntent} = load('../src/core/coachIntent');
  const {intentPayload} = load('../src/data/coachApi');
  const {commitChoice,undoChoice} = load('../src/core/coachHarness');
  const {saveProfileGear} = load('../src/core/scheduleChanges');
  const source = fixtures(dates).find(r=>r.id===name+'-8w').profile;
  const profile = {...source,trainingDays:[0,2,4],trainingDaysPerWeek:3,...overrides};
  const today = profile.planStartDate;
  const save = () => storage.set('userProfile',JSON.stringify(profile));
  try {
    await db.initDatabase();
    save();
    const {planId} = await generateAIPlan(profile);
    const thread = coachThread(planId,today);
    const read = () => db.getWorkoutForDate(today,planId);
    const snapshot = () => ['plan_days','plan_blocks','plan_exercises','injuries'].map(table=>
      JSON.stringify(sql.prepare('SELECT * FROM '+table+' ORDER BY id').all())).join('\n');
    const history = async () => (await db.getCoachMessages(thread)).map(({role,content,actions})=>({
      role,content,...JSON.parse(actions || '{}')
    }));
    async function gear(items,details) {
      profile.equipment = items;
      profile.equipmentDetails = details;
      await saveProfileGear(profile);
      save();
    }
    async function context() {
      const workout = await read();
      const pool = replacementPool(profile);
      const used = workout.blocks.flatMap(b=>b.exercises.map(e=>e.exercise_id));
      const alternatives = {}, weightCaps = {};
      for (const b of workout.blocks) {
        if (b.is_amrap || b.has_gps) continue;
        for (const row of b.exercises) {
          if (recordedExercise(row)) continue;
          const options = replacements(row.exercise_id,pool,used);
          if (options.length) alternatives[row.id] = options.map(({id,name})=>({id,name}));
        }
      }
      for (const e of Object.values(trainingCatalog)) {
        const key = e.category==='dumbbell'?'dumbbells':e.category;
        const details = profile.equipmentDetails[key];
        const cap = Number(details?.maxWeight) || Math.max(0,...String(details?.weights || '').split(',').map(Number));
        if (cap>0) weightCaps[e.id] = cap;
      }
      const arch = adjustArchetypeForEquipment(detectArchetype(profile),profile.equipment);
      return {today,workout,profile:structuredClone(profile),weightCaps,alternatives,
        allowedIds:buildExerciseMenu(profile,arch).map(e=>e.id),
        injuries:await db.getActiveInjuries(),tomorrow:await db.getWorkoutForDate(dates.addDays(today,1),planId),
        weekSchedule:(await db.getPlanOverview(planId)).slice(0,7),
        recentActualWeights:await db.getRecentActualWeights(),fullPlanContext:await db.getFullPlanContext(planId)};
    }
    async function turn(text,fixture,{offline=false}={}) {
      const ctx = await context(), prior = await history();
      assert(!resolveChoice(prior.at(-1),text),'Qualified message incorrectly authorizes an edit');
      const before = sql.prepare('SELECT total_changes() n').get().n;
      const started=Date.now();
      let calls=0, failure;
      const reply = await prepareChatTurn(ctx,text,prior,async()=>{
        calls++;
        if (offline) return null;
        try {
          const messages = [...prior,{role:'user',content:text}].slice(-8).map(m=>({role:m.role,content:historyText(m)}));
          const {task,...payload} = intentPayload(messages,ctx,'elite');
          assert.equal(task,'coach');
          counts.interpreted++;
          const apiStart=Date.now();
          const result = infer ? await infer(payload) : {content:[{text:JSON.stringify(fixture)}]};
          if (infer) counts.apiMs.push(Date.now()-apiStart);
          const intent = parseIntent(result.content?.[0]?.text,ctx.workout?.date);
          if(!intent || result.stop_reason==='max_tokens') {
            counts.invalid++;
            out('INVALID '+name+' '+text+' '+JSON.stringify(result.content?.[0]?.text).slice(0,230));
            return null;
          }
          return intent;
        } catch (err) { failure=err; throw err; }
      },directSessionRequest(text));
      if (failure) throw failure;
      counts.turnMs.push(Date.now()-started);
      assert(calls<=1,'Repeated interpretation');
      assert.equal(sql.prepare('SELECT total_changes() n').get().n,before,'Preview changed SQLite');
      counts.turns++;
      if (!calls) counts.local++;
      if (offline) counts.outages++;
      out('  '+text+'\n    '+reply.content.split('\n').join(' / '));
      if (!offline) assert(!reply.fallback,'Unexpected interpretation fallback');
      await db.saveCoachMessage(thread,'user',text);
      const {content,...meta} = reply;
      await db.saveCoachMessage(thread,'assistant',content,{version:1,...meta});
      return (await history()).at(-1);
    }
    async function roundtrip(reply,check,choice) {
      const option = choice ? resolveChoice(reply,choice) : reply.options?.find(o=>o.recommended);
      assert(option?.actions.length,'No selection to confirm');
      const before = snapshot();
      const receipt = await commitChoice(option.actions,reply.context,thread);
      assert(before!==snapshot(),'Confirmation did not update the plan');
      await check(await read(),option.actions[0]);
      await undoChoice(receipt,thread);
      assert(before===snapshot(),'Undo failed to restore saved rows');
      counts.undos++;
    }
    async function stale(reply) {
      const before = snapshot();
      const option = reply.options.find(o=>o.recommended);
      await assert.rejects(commitChoice(option.actions,reply.context,thread),/stale|changed|invalid proposal/i);
      assert(before===snapshot(),'Rejected confirmation changed saved rows');
      counts.stale++;
    }
    await play({turn,read,roundtrip,gear,stale,sql,db,today,profile,trainingCatalog});
  } finally { sql.close(); }
};
