import {welcomePage} from './welcome-page.js';
import {mountWelcomePage} from './welcome-runtime.js';
import {createPwa} from '../public/js/pwa.js';

// Loaded only by the protected beta entry, after its existing owner check.
// Keep this review page separate from the account store and trip subscriptions.
export function mountWelcomePreview(){
 const root=document.querySelector('#app');
 document.documentElement.dataset.welcomePreview='';
 document.title='Welcome · elsewhere beta';
 root.innerHTML=welcomePage({appHref:'/beta',aiHref:'/beta/connections',signInHref:'/beta/you'});
 mountWelcomePage(root);
 createPwa({getDeviceState:()=>({}),enableNotifications:async()=>{}}).mount();
}
