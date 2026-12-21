import fs from 'node:fs';
const { access_token } = JSON.parse(fs.readFileSync(process.env.TEMP + '\\parahub-github-token.json', 'utf8'));
const headers = { authorization: 'Bearer ' + access_token, accept: 'application/vnd.github+json', 'user-agent': 'parahub-setup', 'x-github-api-version': '2022-11-28' };
for (const name of ['parahub','parahub-site','parahub-app']) { const r = await fetch('https://api.github.com/repos/rusmupro/' + name, { headers }); console.log(name, r.status); }
const user = await (await fetch('https://api.github.com/user', { headers })).json();
console.log('plan:', user.plan?.name, '| private repos:', user.total_private_repos, '| public:', user.public_repos);
