import {transportView} from '../../public/js/transport.js';

// A real connection model (not a legacy transport-place entry): it connects
// a railway visit to a hotel visit and owns a ready, linked booking document.
export const linkedTicketSnapshot={
 trip:{id:'ticket-trip',start_date:'2026-12-01',end_date:'2026-12-03',timezone:'Asia/Kolkata',maps_enabled:true},
 places:[{id:'station',title:'Old Delhi Railway Station',category:'transport'},{id:'hotel',title:'The Hosteller, Amritsar',category:'stays'}],
 entries:[{id:'station-visit',place_id:'station',date:'2026-12-01',time:'15:15',position:1,version:2},{id:'hotel-visit',place_id:'hotel',date:'2026-12-01',time:'21:00',position:2,version:4}],
 transports:[{id:'connection',from_entry_id:'station-visit',to_entry_id:'hotel-visit',mode:'train',service:'Vande Bharat',departure_date:'2026-12-01',departure_time:'15:15',arrival_date:'2026-12-01',arrival_time:'20:45',version:6}],
 documents:[{id:'train-file',filename:'Vande Bharat tickets.pdf',status:'ready',private:true,mime:'application/pdf'}],
 document_links:[{transport_id:'connection',document_id:'train-file'}],days:[],
};

export function linkedTicketFixture({connectionClass=false}={}){
 const ticket=transportView(linkedTicketSnapshot,linkedTicketSnapshot.transports[0],'start',{compact:true});
 return `<div class="itinerary-view"><div class="journal-day-list"><section class="day" data-day="2026-12-01"><div class="day-body"><div><div class="day-route">${connectionClass?ticket.replace('class="transport-connector','class="connection transport-connector'):ticket}</div></div></div></section></div></div>`;
}
