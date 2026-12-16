// A successful Metro bundle does not mean that the bundle can start. Evaluate
// the entry point and its app imports before the mocked session tests run.
// Keep native services inert. Never substitute a mock for a local JS module.
const assert = require('node:assert/strict');
const path = require('node:path');
const babel = require('@babel/core');
const React = require('react');

const root = path.resolve(__dirname, '..');
const loaded = new Map();
let registered;
const native = {
  'expo': {registerRootComponent(component) { registered = component; }},
  'expo-task-manager': {isTaskDefined: () => false, defineTask() {}},
  'expo-notifications': {setNotificationHandler() {}},
  'expo-file-system/legacy': {documentDirectory: 'file:///test/'},
  'react-native': {
    StyleSheet: {create: styles => styles},
    Dimensions: {get: () => ({width: 390, height: 844})},
    Platform: {OS: 'ios', select: values => values.ios ?? values.default}
  },
  '@react-navigation/bottom-tabs': {createBottomTabNavigator: () => ({})},
  '@react-navigation/stack': {createStackNavigator: () => ({})},
  '@sentry/react-native': {init() {}, wrap: component => component},
  '@supabase/supabase-js': {createClient: () => ({})}
};

function load(file) {
  if (loaded.has(file)) return loaded.get(file).exports;
  if (/\.(png|jpe?g|gif|mp4|mp3|wav|m4a|webp)$/i.test(file)) return 1;
  if (file.endsWith('.json')) return require(file);
  const mod = {exports: {}};
  loaded.set(file, mod);
  const {code} = babel.transformFileSync(file, {
    configFile: false, babelrc: false,
    plugins: ['@babel/plugin-transform-react-jsx', '@babel/plugin-transform-modules-commonjs']
  });
  const resolve = id => {
    if (id.startsWith('.')) return load(require.resolve(path.resolve(path.dirname(file), id)));
    if (id === 'react' || id === 'zustand') return require(id);
    return native[id] ?? {};
  };
  const filename = path.relative(root, file).split(path.sep).join('/');
  new Function('module', 'exports', 'require', '__DEV__', code + '\n//# sourceURL=' + filename)(
    mod, mod.exports, resolve, false
  );
  return mod.exports;
}

load(path.join(root, 'index.js'));
assert.equal(typeof registered, 'function', 'Missing Expo root component');
assert(React.isValidElement(registered()), 'Expected a React root element');
for (const file of ['App.js', 'src/screens/TodayWorkout.js', 'src/components/ExerciseDetailModal.js']) {
  assert.equal(typeof loaded.get(path.resolve(root, file))?.exports.default, 'function', file);
}
console.log('PASS Expo root registration and initialization of ' + loaded.size + ' local JS modules');
