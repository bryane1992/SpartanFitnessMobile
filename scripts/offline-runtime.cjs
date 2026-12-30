// Share compiled source only. Each virtual install gets its own SQLite DB, stores and module state.
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const babel = require('@babel/core');
const compiled = new Map();
module.exports = function createOfflineRuntime() {
  const sql = new DatabaseSync(':memory:');
  const db = {
    execAsync: async q => sql.exec(q),
    runAsync: async (q, args=[]) => { let r; try { r=sql.prepare(q).run(...args); } catch(e) { if(e.errcode===787) console.error(q,args); throw e; } return {...r,lastInsertRowId:r.lastInsertRowid}; },
    getFirstAsync: async (q, args=[]) => sql.prepare(q).get(...args),
    getAllAsync: async (q, args=[]) => sql.prepare(q).all(...args),
    async withTransactionAsync(fn) {
      sql.exec('BEGIN');
      try { await fn(); sql.exec('COMMIT'); }
      catch(e) { sql.exec('ROLLBACK'); throw e; }
    }
  };
  const cache = new Map();
  const storage = new Map();
  const mocks = {
    react: {},
    'react-native': {Dimensions:{get:()=>({width:375,height:800})}},
    '@supabase/supabase-js': {createClient: (_url,_key,config)=>({
      request:config.global.fetch,
      auth:{getSession:async()=>({data:{session:{access_token:'fixture'}}})}
    })},
    'expo-sqlite': {openDatabaseAsync: async () => db},
    'expo-constants': {},
    'expo-secure-store': {},
    '@react-native-async-storage/async-storage': {
      getItem: async k => storage.get(k), setItem: async (k,v) => storage.set(k,v),
      multiSet: async pairs => pairs.forEach(([k,v])=>storage.set(k,v))
    }
  };
  function load(file) {
    if (mocks[file]) return mocks[file];
    if (file==='zustand') return require(file);
    const filename = require.resolve(file);
    if (/\.(jpg|gif|mp4)$/.test(filename)) return filename;
    if (cache.has(filename)) return cache.get(filename);

    if (filename.endsWith('useSubscriptionStore.js')) return {__esModule:true,default:{getState:()=>({isPro:true,canUse:()=>true})}};
    if (filename.endsWith('accountStorage.js')) {
      const account={id:'fixture',filename:'fixture.db'};
      const prefs={__esModule:true,default:mocks['@react-native-async-storage/async-storage'],activeAccount:()=>account};
      cache.set(filename,prefs);
      return prefs;
    }
    if (filename.endsWith('aiConsent.js')) return {requestAI:async()=>true};
    if (filename.endsWith('exerciseApi.js')) return {};
    const mod = {};
    cache.set(filename,mod);
    if (!compiled.has(filename)) compiled.set(filename, babel.transformFileSync(filename,{configFile:false,babelrc:false,
      plugins:['@babel/plugin-transform-modules-commonjs']}).code);
    const code=compiled.get(filename);
    const local = id => id.includes('async-storage') ? {__esModule:true,default:mocks[id]} : load(id.startsWith('.') ? path.resolve(path.dirname(filename),id) : id);
    new Function('require','exports',code)(local,mod);
    return mod;
  }
  return {load,sql,storage};
};
