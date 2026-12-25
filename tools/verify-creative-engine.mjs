// Verify the Director 10-seconds and video-enriched Requests response features.
const base = (process.argv[2] || 'https://parahub.ru').replace(/\/+$/, '');
let failed = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` — ${extra}` : ''}`);
  if (!ok) failed += 1;
};
const director = await fetch(`${base}/js/recorderDirector.js`);
const directorText = await director.text();
check('director module is served', director.status === 200 && directorText.includes('DIRECTOR_MODES') && directorText.includes('directorPromptIndex'));
check('director has love / business / collaboration modes', directorText.includes("id: 'dating'") && directorText.includes("id: 'business'") && directorText.includes("id: 'collab'") && directorText.includes("label: 'Коллаборация'"));
check('director switches prompts at 3 and 7 seconds', directorText.includes('seconds >= 7') && directorText.includes('seconds >= 3'));
const profile = await (await fetch(`${base}/js/views/profile.js`)).text();
check('recorder UI wires Director modes and analytics', profile.includes('recorder__director') && profile.includes('data-director-mode') && profile.includes('recorder_director_mode') && profile.includes('directorPromptIndex'));
const requests = await (await fetch(`${base}/js/views/requests.js`)).text();
check('Requests view renders video-visit responses', requests.includes('request-response--video') && requests.includes('response.video') && requests.includes('poster='));
const css = await (await fetch(`${base}/css/app-light.css`)).text();
check('creative UI styles are shipped', css.includes('.recorder__modes') && css.includes('.recorder__coach span.is-active') && css.includes('.request-response--video'));
const unauthorized = await fetch(`${base}/api/requests/none/responses`);
check('responses with video projection still require auth', unauthorized.status === 401 || unauthorized.status === 404);
console.log(`\n${failed ? `${failed} failed` : 'Creative engine checks passed'}`);
process.exitCode = failed ? 1 : 0;
