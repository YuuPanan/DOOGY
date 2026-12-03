'use strict';

const { spawn } = require('node:child_process');
const { copyFileSync, existsSync, mkdirSync, writeFileSync } = require('node:fs');
const { isIPv4 } = require('node:net');
const { networkInterfaces } = require('node:os');
const path = require('node:path');
const { parseArgs } = require('node:util');

function prepareOfflineIconSchema(expoHome) {
  // Expo CLI uses this cache entry to map the app icon to a LAN URL.
  const cache = path.join(expoHome, 'schema-cache');
  const entry = path.join(cache, '0e764c1ed8da0b13926921666d4ee3949e313165b38ba99272050e133c212789');
  mkdirSync(cache, { recursive: true });
  copyFileSync(path.join(__dirname, 'expo-sdk58-public-schema.json'), entry + '-body.bin');
  writeFileSync(entry + '-info.json', JSON.stringify({
    url: 'https://api.expo.dev/v2/project/configuration/schema/58.0.0',
    status: 200, statusText: 'OK', headers: [['content-type', 'application/json']],
  }));
}

function start() {
  const { values } = parseArgs({
    options: {
      help: { type: 'boolean', short: 'h' },
      port: { type: 'string', default: '43874' },
      'lan-ip': { type: 'string' },
    },
  });
  if (values.help) {
    console.log('npm run demo:ios -- [--port 43874] [--lan-ip LAN_IPV4]');
    return;
  }
  const { port } = values, lanIp = values['lan-ip'];
  if (!/^[1-9]\d{3,4}$/.test(port) || Number(port) < 1024 || Number(port) > 65535) {
    throw new Error('Choose a port from 1024 to 65535.');
  }
  if (lanIp !== undefined && !isIPv4(lanIp)) {
    throw new Error('--lan-ip requires an IPv4 address, such as 192.168.1.50.');
  }
  if (lanIp && !Object.values(networkInterfaces()).flat().some(address => !address.internal && address.address === lanIp)) {
    throw new Error('--lan-ip must be an IPv4 address assigned to this computer.');
  }
  const mobile = path.resolve(__dirname, '..');
  const expo = path.join(mobile, 'node_modules', 'expo', 'bin', 'cli');
  if (!existsSync(expo)) throw new Error('Run npm ci in the ios-phone-demo directory first.');
  const expoHome = path.join(mobile, '.expo', 'demo-home');
  prepareOfflineIconSchema(expoHome);

  const env = {
    ...process.env,
    APP_VARIANT: 'preview',
    DOOGY_IOS_LOCAL_VALIDATION: '1',
    EXPO_PUBLIC_ALLOW_LOCAL_HTTP: '1',
    EXPO_NO_DOTENV: '1',
    EXPO_NO_TELEMETRY: '1',
    EXPO_NO_DEV_MENU: '1',
    EXPO_NO_METRO_LAZY: '1',
    __UNSAFE_EXPO_HOME_DIRECTORY: expoHome,
    EXPO_METRO_CACHE_OUTPUT_DIR: path.join(mobile, '.expo', 'demo-metro'),
  };
  for (const key of ['EXPO_PUBLIC_API_URL', 'EXPO_PUBLIC_CN_API_URL', 'EXPO_PUBLIC_GLOBAL_API_URL',
    'EXPO_PACKAGER_PROXY_URL', 'EXPO_METRO_CACHE_RESTORE_DIR', 'REACT_NATIVE_PACKAGER_HOSTNAME',
    'EXPO_NO_CACHE', 'EXPO_BETA', 'EXPO_UNIVERSE_DIR']) {
    delete env[key];
  }
  if (lanIp) env.REACT_NATIVE_PACKAGER_HOSTNAME = lanIp;

  const child = spawn(process.execPath,
    [expo, 'start', '--go', '--offline', '--port', port, '--max-workers', '2'],
    { cwd: mobile, env, stdio: 'inherit' });
  child.once('error', error => {
    console.error(error.message);
    process.exitCode = 1;
  });
  child.once('exit', (code, signal) => {
    process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1);
  });
}

try {
  start();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
