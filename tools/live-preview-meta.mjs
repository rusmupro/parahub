import https from 'node:https';
const req = https.get({
  host: 'parahub.ru', servername: 'parahub.ru', path: '/u/u_lev',
  lookup: (hostname, options, cb) => options?.all ? cb(null, [{ address: '5.42.110.164', family: 4 }]) : cb(null, '5.42.110.164', 4),
  headers: { host: 'parahub.ru' },
}, (res) => {
  let body = '';
  res.setEncoding('utf8');
  res.on('data', (c) => { body += c; });
  res.on('end', () => {
    console.log('status', res.statusCode);
    for (const m of body.match(/<meta property="og:[^>]+>/g) || []) console.log(m);
    console.log('refresh:', (body.match(/<meta http-equiv="refresh"[^>]+>/) || ['none'])[0]);
  });
});
req.on('error', (e) => console.error('ERR', e.message));

