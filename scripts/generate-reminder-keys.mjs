// Owner-only setup helper; not part of the static site's runtime or build.
import { webcrypto, randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const output = process.argv[2];
if (!output) throw new Error("Pass a private output path outside the travel-planner folder.");
const destination = resolve(output), root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
if (destination === root || destination.startsWith(`${root}/`)) throw new Error("Store private reminder keys outside the website/repository.");
const keys = await webcrypto.subtle.generateKey({ name:"ECDSA", namedCurve:"P-256" },true,["sign","verify"]);
const exported = { publicKey:await webcrypto.subtle.exportKey("jwk",keys.publicKey), privateKey:await webcrypto.subtle.exportKey("jwk",keys.privateKey) };
const publicKey = Buffer.from(await webcrypto.subtle.exportKey("raw",keys.publicKey)).toString("base64url");
await writeFile(destination, `CHECKLIST_VAPID_KEYS='${JSON.stringify(exported)}'\nCHECKLIST_CRON_SECRET=${randomBytes(32).toString("base64url")}\nCHECKLIST_VAPID_CONTACT=https://elsewhere.web.app\n`,{mode:0o600,flag:"wx"});
console.log(`Private secrets saved to ${destination}. Do not share or commit that file.\nPublic checklistPushPublicKey (safe for public/config.js):\n${publicKey}`);
