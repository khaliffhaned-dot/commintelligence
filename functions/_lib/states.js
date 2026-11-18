// Malaysian states and federal territories. Matching is case-sensitive and whole-word so that, for example,
// the Malay word "perak" (silver) does not count as the state. Coordinates are approximate centres for map markers.
// `like` are LIKE patterns that find candidate headlines in SQL (case-insensitive, so wider); `re` then decides.
export const REGIONS = [
    { name: 'Johor', re: /\bJohor\b/, like: ['%Johor%'], lat: 1.93, lng: 103.36 },
    { name: 'Kedah', re: /\bKedah\b/, like: ['%Kedah%'], lat: 6.12, lng: 100.37 },
    { name: 'Kelantan', re: /\bKelantan\b/, like: ['%Kelantan%'], lat: 5.55, lng: 102.0 },
    { name: 'Melaka', re: /\b(Melaka|Malacca)\b/, like: ['%Melaka%', '%Malacca%'], lat: 2.19, lng: 102.25 },
    { name: 'Negeri Sembilan', re: /\bNegeri Sembilan\b/, like: ['%Negeri Sembilan%'], lat: 2.73, lng: 102.25 },
    { name: 'Pahang', re: /\bPahang\b/, like: ['%Pahang%'], lat: 3.8, lng: 102.9 },
    { name: 'Perak', re: /\bPerak\b/, like: ['%Perak%'], lat: 4.6, lng: 101.1 },
    { name: 'Perlis', re: /\bPerlis\b/, like: ['%Perlis%'], lat: 6.44, lng: 100.2 },
    { name: 'Pulau Pinang', re: /\b(Penang|Pulau Pinang)\b/, like: ['%Penang%', '%Pulau Pinang%'], lat: 5.4, lng: 100.33 },
    { name: 'Sabah', re: /\bSabah\b/, like: ['%Sabah%'], lat: 5.98, lng: 116.07 },
    { name: 'Sarawak', re: /\bSarawak\b/, like: ['%Sarawak%'], lat: 2.5, lng: 113.5 },
    { name: 'Selangor', re: /\bSelangor\b/, like: ['%Selangor%'], lat: 3.3, lng: 101.5 },
    { name: 'Terengganu', re: /\bTerengganu\b/, like: ['%Terengganu%'], lat: 5.0, lng: 103.0 },
    { name: 'Kuala Lumpur', re: /\b(Kuala Lumpur|KL)\b/, like: ['%Kuala Lumpur%', '%KL%'], lat: 3.139, lng: 101.687 },
    { name: 'Putrajaya', re: /\bPutrajaya\b/, like: ['%Putrajaya%'], lat: 2.926, lng: 101.696 },
    { name: 'Labuan', re: /\bLabuan\b/, like: ['%Labuan%'], lat: 5.28, lng: 115.24 },
];
export const STATE_NAMES = REGIONS.map((r) => r.name);
export const FEDERAL_TERRITORIES = ['Kuala Lumpur', 'Putrajaya', 'Labuan'];
export const regionByName = (name) => REGIONS.find((r) => r.name === name) || null;
