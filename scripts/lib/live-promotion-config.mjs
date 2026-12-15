// The private beta's CSP and every unrelated Hosting rule stay byte-for-byte
// equivalent. Only the public forecast providers are added to connect-src.
export const weatherApiOrigins=['https://api.open-meteo.com','https://geocoding-api.open-meteo.com','https://air-quality-api.open-meteo.com','https://previous-runs-api.open-meteo.com','https://mesonet.agron.iastate.edu'];
export const publicForecastSources=['https://tile.openstreetmap.org',...weatherApiOrigins];
const ordered=value=>Array.isArray(value)?value.map(ordered):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,ordered(item)])):value;
export const sameHostingConfig=(a,b)=>JSON.stringify(ordered(a))===JSON.stringify(ordered(b));
export function publicPromotionConfig(before){
 const config=structuredClone(before),global=config.headers?.find(rule=>rule.glob==='**');
 const key=Object.keys(global?.headers||{}).find(key=>key.toLowerCase()==='content-security-policy');
 if(!key)throw Error('Public CSP missing.');
 const directives=global.headers[key].split(';'),index=directives.findIndex(value=>value.trim().startsWith('connect-src '));
 if(index<0)throw Error('Public connect-src missing.');
 const sources=directives[index].trim().split(/\s+/);
 if(sources.includes('*'))throw Error('Unexpected unrestricted public connections.');
 for(const source of publicForecastSources)if(!sources.includes(source))sources.push(source);
 directives[index]=sources.join(' ');global.headers[key]=directives.join(';');
 return config;
}
