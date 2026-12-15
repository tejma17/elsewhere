import { escapeHtml as e } from './domain.js';

export function connectionDevice(environment=globalThis.navigator||{}) {
  const ua=environment.userAgent||'';
  if(/iPad/i.test(ua)||environment.platform==='MacIntel'&&environment.maxTouchPoints>1)return 'iPad';
  if(/iPhone|iPod/i.test(ua))return 'iPhone';
  if(/Android/i.test(ua))return 'Android';
  if(/Macintosh|Mac OS X/i.test(ua))return 'Mac';
  if(/Windows/i.test(ua))return 'Windows';
  if(/Linux/i.test(ua))return 'Linux';
  return 'Device not recorded';
}

export function connectionDetailsMarkup(connectedAt,device) {
  const date=connectedAt?new Date(connectedAt):null;
  const valid=date&&Number.isFinite(date.getTime());
  const label=valid?new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short'}).format(date):'Date not recorded';
  return `<p class="connection-details">Connected ${valid?`<time datetime="${e(date.toISOString())}">${e(label)}</time>`:label}<span aria-hidden="true"> · </span><span>${e(device||'Device not recorded')}</span></p>`;
}

export async function recordConnectionDevice(client,details) {
  // Metadata must not prevent an approved connection from returning to its AI.
  // Never attribute the current device to older connections on read.
  try { await client.rpc('ew_connection_details',{...details,p_device:connectionDevice()}); } catch {}
}
