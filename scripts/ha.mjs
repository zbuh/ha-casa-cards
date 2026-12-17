// Small websocket client for Home Assistant: node scripts/ha.mjs <type> '<json payload>'
// Add-on: uses SUPERVISOR_TOKEN (ws://supervisor/core/websocket). Mac: HA_URL + HA_TOKEN.
// For render_template it prints the first result and exits.
const [type, payload = '{}'] = process.argv.slice(2);
const url = process.env.HA_URL ? process.env.HA_URL.replace(/^http/, 'ws') + '/api/websocket' : 'ws://supervisor/core/websocket';
const token = process.env.HA_TOKEN || process.env.SUPERVISOR_TOKEN;
const ws = new WebSocket(url);
// write everything before exiting (process.exit right after console.log cuts big outputs at ~64 KB on a pipe)
const done = (text, code) => process.stdout.write(text + '\n', () => process.exit(code));
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: token }));
  else if (m.type === 'auth_ok') ws.send(JSON.stringify({ id: 1, type, ...JSON.parse(payload) }));
  else if (m.type === 'auth_invalid') { console.error('auth_invalid'); process.exit(2); }
  else if (m.id === 1 && m.type === 'result' && !(type === 'render_template' && m.success)) {
    done(JSON.stringify(m.success ? m.result : m.error, null, 1), m.success ? 0 : 1);
  } else if (m.id === 1 && m.type === 'event') {
    done(JSON.stringify(m.event, null, 1), 0);
  }
};
setTimeout(() => { console.error('timeout'); process.exit(3); }, 20000);
