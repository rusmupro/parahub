import fs from 'node:fs';
const res = await fetch('https://github.com/login/device/code', {
  method: 'POST',
  headers: { accept: 'application/json', 'content-type': 'application/json', 'user-agent': 'parahub-setup' },
  body: JSON.stringify({ client_id: '178c6fc778ccc68e1d6a', scope: 'repo workflow read:org' }),
});
const data = await res.json();
if (!data.device_code) { console.log('device code error:', JSON.stringify(data).slice(0,300)); process.exit(1); }
fs.writeFileSync(process.env.TEMP + '\\parahub-github-device.json', JSON.stringify(data));
console.log('verification_uri:', data.verification_uri);
console.log('user_code:', data.user_code);
console.log('expires_in:', data.expires_in, 'interval:', data.interval);
