import fs from 'node:fs';
const dev = JSON.parse(fs.readFileSync(process.env.TEMP + '\\parahub-github-device.json', 'utf8'));
const res = await fetch('https://github.com/login/oauth/access_token', {
  method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json', 'user-agent': 'parahub-setup' },
  body: JSON.stringify({ client_id: '178c6fc778ccc68e1d6a', device_code: dev.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }),
});
const data = await res.json();
if (!data.access_token) { console.log('poll:', JSON.stringify(data).slice(0,200)); process.exit(1); }
fs.writeFileSync(process.env.TEMP + '\\parahub-github-token.json', JSON.stringify({ access_token: data.access_token, scope: data.scope || '', token_type: data.token_type || '' }));
console.log('GitHub token received. scope:', data.scope || '');
const u = await (await fetch('https://api.github.com/user', { headers: { authorization: 'Bearer ' + data.access_token, accept: 'application/vnd.github+json', 'user-agent': 'parahub-setup' } })).json();
console.log('user:', u.login, '| name:', u.name || '');
