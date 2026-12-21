const r = await fetch('http://127.0.0.1:4310/u/u_lev');
console.log('status', r.status, r.headers.get('content-type'));
const t = await r.text();
console.log(t.match(/<meta property="og:[^>]+>/g));
console.log('redirect:', /location\.replace/.test(t), 'len', t.length);
console.log(t.slice(0, 600));
