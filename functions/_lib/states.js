// Malaysian states and federal territories. Matching is case-sensitive and whole-word so that, for example,
// the Malay word "perak" (silver) does not count as the state. Coordinates are approximate centres for map markers.
// Each region also matches its major towns/districts, so a headline that names a place (e.g. "Ipoh", "Shah Alam",
// "Kota Bharu", "Kuching") is geocoded to its state even when the state itself is not named — this lifts coverage
// of local and Malay-language headlines, which tend to name the town rather than the state.
// `like` are LIKE patterns that find candidate headlines in SQL (case-insensitive, so wider); `re` then decides.
export const REGIONS = [
    { name: 'Johor', re: /\b(Johor|Johor Bahru|Iskandar Puteri|Batu Pahat|Muar|Kluang|Pontian|Segamat|Kulai)\b/, like: ['%Johor%', '%Iskandar Puteri%', '%Batu Pahat%', '%Muar%', '%Kluang%', '%Pontian%', '%Segamat%', '%Kulai%'], lat: 1.93, lng: 103.36 },
    { name: 'Kedah', re: /\b(Kedah|Alor Setar|Sungai Petani|Langkawi|Kulim|Jitra)\b/, like: ['%Kedah%', '%Alor Setar%', '%Sungai Petani%', '%Langkawi%', '%Kulim%', '%Jitra%'], lat: 6.12, lng: 100.37 },
    { name: 'Kelantan', re: /\b(Kelantan|Kota Bharu|Pasir Mas|Tumpat|Gua Musang|Tanah Merah)\b/, like: ['%Kelantan%', '%Kota Bharu%', '%Pasir Mas%', '%Tumpat%', '%Gua Musang%', '%Tanah Merah%'], lat: 5.55, lng: 102.0 },
    { name: 'Melaka', re: /\b(Melaka|Malacca|Alor Gajah|Jasin)\b/, like: ['%Melaka%', '%Malacca%', '%Alor Gajah%', '%Jasin%'], lat: 2.19, lng: 102.25 },
    { name: 'Negeri Sembilan', re: /\b(Negeri Sembilan|Seremban|Port Dickson|Nilai|Bahau)\b/, like: ['%Negeri Sembilan%', '%Seremban%', '%Port Dickson%', '%Nilai%', '%Bahau%'], lat: 2.73, lng: 102.25 },
    { name: 'Pahang', re: /\b(Pahang|Kuantan|Temerloh|Bentong|Cameron Highlands|Genting Highlands|Raub|Jerantut)\b/, like: ['%Pahang%', '%Kuantan%', '%Temerloh%', '%Bentong%', '%Cameron Highlands%', '%Genting Highlands%', '%Raub%', '%Jerantut%'], lat: 3.8, lng: 102.9 },
    { name: 'Perak', re: /\b(Perak|Ipoh|Taiping|Teluk Intan|Manjung|Sitiawan|Batu Gajah|Kampar|Lumut)\b/, like: ['%Perak%', '%Ipoh%', '%Taiping%', '%Teluk Intan%', '%Manjung%', '%Sitiawan%', '%Batu Gajah%', '%Kampar%', '%Lumut%'], lat: 4.6, lng: 101.1 },
    { name: 'Perlis', re: /\b(Perlis|Kangar|Arau|Padang Besar)\b/, like: ['%Perlis%', '%Kangar%', '%Arau%', '%Padang Besar%'], lat: 6.44, lng: 100.2 },
    { name: 'Pulau Pinang', re: /\b(Penang|Pulau Pinang|George Town|Butterworth|Bayan Lepas|Seberang Perai|Bukit Mertajam)\b/, like: ['%Penang%', '%Pulau Pinang%', '%George Town%', '%Butterworth%', '%Bayan Lepas%', '%Seberang Perai%', '%Bukit Mertajam%'], lat: 5.4, lng: 100.33 },
    { name: 'Sabah', re: /\b(Sabah|Kota Kinabalu|Sandakan|Tawau|Lahad Datu|Semporna|Keningau|Beaufort)\b/, like: ['%Sabah%', '%Kota Kinabalu%', '%Sandakan%', '%Tawau%', '%Lahad Datu%', '%Semporna%', '%Keningau%', '%Beaufort%'], lat: 5.98, lng: 116.07 },
    { name: 'Sarawak', re: /\b(Sarawak|Kuching|Miri|Sibu|Bintulu|Sri Aman|Samarahan|Mukah|Limbang)\b/, like: ['%Sarawak%', '%Kuching%', '%Miri%', '%Sibu%', '%Bintulu%', '%Sri Aman%', '%Samarahan%', '%Mukah%', '%Limbang%'], lat: 2.5, lng: 113.5 },
    { name: 'Selangor', re: /\b(Selangor|Shah Alam|Petaling Jaya|Klang|Subang|Kajang|Ampang|Gombak|Puchong|Rawang|Sepang|Cyberjaya|Banting|Semenyih)\b/, like: ['%Selangor%', '%Shah Alam%', '%Petaling Jaya%', '%Klang%', '%Subang%', '%Kajang%', '%Ampang%', '%Gombak%', '%Puchong%', '%Rawang%', '%Sepang%', '%Cyberjaya%', '%Banting%', '%Semenyih%'], lat: 3.3, lng: 101.5 },
    { name: 'Terengganu', re: /\b(Terengganu|Kuala Terengganu|Kemaman|Dungun|Marang|Besut)\b/, like: ['%Terengganu%', '%Kemaman%', '%Dungun%', '%Marang%', '%Besut%'], lat: 5.0, lng: 103.0 },
    { name: 'Kuala Lumpur', re: /\b(Kuala Lumpur|KL|Cheras|Setapak|Kepong|Bukit Bintang)\b/, like: ['%Kuala Lumpur%', '%KL%', '%Cheras%', '%Setapak%', '%Kepong%', '%Bukit Bintang%'], lat: 3.139, lng: 101.687 },
    { name: 'Putrajaya', re: /\bPutrajaya\b/, like: ['%Putrajaya%'], lat: 2.926, lng: 101.696 },
    { name: 'Labuan', re: /\bLabuan\b/, like: ['%Labuan%'], lat: 5.28, lng: 115.24 },
];
export const STATE_NAMES = REGIONS.map((r) => r.name);
export const FEDERAL_TERRITORIES = ['Kuala Lumpur', 'Putrajaya', 'Labuan'];
export const regionByName = (name) => REGIONS.find((r) => r.name === name) || null;
