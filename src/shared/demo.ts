// Demo roster for Santosh Patel's crew (Indore). Shared by the server seed and the browser-only store.
// Names and rates are illustrative sample data, not real people.
import type { Worker } from '../engine/types.ts';

export const DEMO_CONTRACTOR = 'Santosh Patel';

export const DEMO_ROSTER: Worker[] = [
  { id: 'w01', name: 'Ramesh Yadav', nameHi: 'रमेश यादव', aliases: ['Yadav wala'], dailyRate: 800, role: 'mistri', phone: '919800000001' },
  { id: 'w02', name: 'Ramesh Kumar', nameHi: 'रमेश कुमार', aliases: ['Kumar wala'], dailyRate: 700, role: 'mistri', phone: '919800000002' },
  { id: 'w03', name: 'Suresh Verma', nameHi: 'सुरेश वर्मा', dailyRate: 550, role: 'beldar', phone: '919800000003' },
  { id: 'w04', name: 'Raju Ahirwar', nameHi: 'राजू अहिरवार', dailyRate: 550, role: 'beldar', phone: '919800000004' },
  { id: 'w05', name: 'Pappu Malviya', nameHi: 'पप्पू मालवीय', dailyRate: 550, role: 'beldar', phone: '919800000005' },
  { id: 'w06', name: 'Manoj Chouhan', nameHi: 'मनोज चौहान', dailyRate: 600, role: 'helper', phone: '919800000006' },
  { id: 'w07', name: 'Sunita Bai', nameHi: 'सुनीता बाई', dailyRate: 450, role: 'beldar', phone: '919800000007' },
  { id: 'w08', name: 'Kamla Devi', nameHi: 'कमला देवी', dailyRate: 450, role: 'beldar', phone: '919800000008' },
  { id: 'w09', name: 'Mohan Lal', nameHi: 'मोहन लाल', dailyRate: 800, role: 'mistri', phone: '919800000009' },
  { id: 'w10', name: 'Deepak Solanki', nameHi: 'दीपक सोलंकी', dailyRate: 600, role: 'helper', phone: '919800000010' },
  { id: 'w11', name: 'Vikram Singh', nameHi: 'विक्रम सिंह', dailyRate: 650, role: 'carpenter', phone: '919800000011' },
  { id: 'w12', name: 'Ajay Meena', nameHi: 'अजय मीणा', dailyRate: 550, role: 'beldar', phone: '919800000012' },
  { id: 'w13', name: 'Bablu Khan', nameHi: 'बबलू खान', dailyRate: 700, role: 'welder', phone: '919800000013' },
  { id: 'w14', name: 'Gopal Rathore', nameHi: 'गोपाल राठौर', dailyRate: 550, role: 'beldar', phone: '919800000014' },
  { id: 'w15', name: 'Santosh Bhil', nameHi: 'संतोष भील', aliases: ['Chhota Santosh'], dailyRate: 550, role: 'beldar', phone: '919800000015' },
  { id: 'w16', name: 'Imran Shaikh', nameHi: 'इमरान शेख', dailyRate: 750, role: 'painter', phone: '919800000016' },
  { id: 'w17', name: 'Lakhan Prajapati', nameHi: 'लखन प्रजापति', dailyRate: 550, role: 'beldar', phone: '919800000017' },
  { id: 'w18', name: 'Shyam Barela', nameHi: 'श्याम बरेला', dailyRate: 600, role: 'helper', phone: '919800000018' },
];
