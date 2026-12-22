export interface NigerianStateInfo {
  name: string;
  capital: string;
  region: string;
  lat: number;
  lng: number;
  zoom: number;
  rideServiceCity?: 'Lagos' | 'Abuja' | 'Port Harcourt';
}

export const NIGERIA_CENTER = { lat: 9.082, lng: 8.6753 };

export const RIDE_SERVICE_CITIES = ['Lagos', 'Abuja', 'Port Harcourt'] as const;
export type RideServiceCity = (typeof RIDE_SERVICE_CITIES)[number];

export const NIGERIAN_STATES: NigerianStateInfo[] = [
  { name: 'Lagos', capital: 'Ikeja', region: 'South-West', lat: 6.5244, lng: 3.3792, zoom: 11, rideServiceCity: 'Lagos' },
  { name: 'Abuja (FCT)', capital: 'Abuja', region: 'North-Central', lat: 9.0765, lng: 7.3986, zoom: 11, rideServiceCity: 'Abuja' },
  { name: 'Rivers', capital: 'Port Harcourt', region: 'South-South', lat: 4.8156, lng: 7.0498, zoom: 12, rideServiceCity: 'Port Harcourt' },
  { name: 'Abia', capital: 'Umuahia', region: 'South-East', lat: 5.532, lng: 7.486, zoom: 9 },
  { name: 'Adamawa', capital: 'Yola', region: 'North-East', lat: 9.2035, lng: 12.4954, zoom: 8 },
  { name: 'Akwa Ibom', capital: 'Uyo', region: 'South-South', lat: 5.0377, lng: 7.9128, zoom: 9 },
  { name: 'Anambra', capital: 'Awka', region: 'South-East', lat: 6.2107, lng: 7.0741, zoom: 9 },
  { name: 'Bauchi', capital: 'Bauchi', region: 'North-East', lat: 10.3158, lng: 9.8442, zoom: 8 },
  { name: 'Bayelsa', capital: 'Yenagoa', region: 'South-South', lat: 4.9267, lng: 6.2676, zoom: 9 },
  { name: 'Benue', capital: 'Makurdi', region: 'North-Central', lat: 7.7322, lng: 8.5391, zoom: 8 },
  { name: 'Borno', capital: 'Maiduguri', region: 'North-East', lat: 11.8311, lng: 13.151, zoom: 8 },
  { name: 'Cross River', capital: 'Calabar', region: 'South-South', lat: 4.9517, lng: 8.322, zoom: 9 },
  { name: 'Delta', capital: 'Asaba', region: 'South-South', lat: 6.2059, lng: 6.6959, zoom: 9 },
  { name: 'Ebonyi', capital: 'Abakaliki', region: 'South-East', lat: 6.3249, lng: 8.1137, zoom: 9 },
  { name: 'Edo', capital: 'Benin City', region: 'South-South', lat: 6.335, lng: 5.6037, zoom: 9 },
  { name: 'Ekiti', capital: 'Ado-Ekiti', region: 'South-West', lat: 7.6211, lng: 5.2214, zoom: 9 },
  { name: 'Enugu', capital: 'Enugu', region: 'South-East', lat: 6.4584, lng: 7.5464, zoom: 10 },
  { name: 'Gombe', capital: 'Gombe', region: 'North-East', lat: 10.2897, lng: 11.1673, zoom: 8 },
  { name: 'Imo', capital: 'Owerri', region: 'South-East', lat: 5.484, lng: 7.0351, zoom: 10 },
  { name: 'Jigawa', capital: 'Dutse', region: 'North-West', lat: 11.7562, lng: 9.3389, zoom: 8 },
  { name: 'Kaduna', capital: 'Kaduna', region: 'North-West', lat: 10.5105, lng: 7.4165, zoom: 9 },
  { name: 'Kano', capital: 'Kano', region: 'North-West', lat: 12.0022, lng: 8.592, zoom: 10 },
  { name: 'Katsina', capital: 'Katsina', region: 'North-West', lat: 12.9816, lng: 7.6223, zoom: 8 },
  { name: 'Kebbi', capital: 'Birnin Kebbi', region: 'North-West', lat: 12.4539, lng: 4.1975, zoom: 8 },
  { name: 'Kogi', capital: 'Lokoja', region: 'North-Central', lat: 7.8023, lng: 6.7333, zoom: 9 },
  { name: 'Kwara', capital: 'Ilorin', region: 'North-Central', lat: 8.4966, lng: 4.5421, zoom: 9 },
  { name: 'Nasarawa', capital: 'Lafia', region: 'North-Central', lat: 8.4939, lng: 8.5153, zoom: 9 },
  { name: 'Niger', capital: 'Minna', region: 'North-Central', lat: 9.6139, lng: 6.5569, zoom: 8 },
  { name: 'Ogun', capital: 'Abeokuta', region: 'South-West', lat: 7.1475, lng: 3.3619, zoom: 9 },
  { name: 'Ondo', capital: 'Akure', region: 'South-West', lat: 7.2526, lng: 5.1931, zoom: 9 },
  { name: 'Osun', capital: 'Osogbo', region: 'South-West', lat: 7.771, lng: 4.5569, zoom: 9 },
  { name: 'Oyo', capital: 'Ibadan', region: 'South-West', lat: 7.3775, lng: 3.947, zoom: 10 },
  { name: 'Plateau', capital: 'Jos', region: 'North-Central', lat: 9.8965, lng: 8.8583, zoom: 9 },
  { name: 'Sokoto', capital: 'Sokoto', region: 'North-West', lat: 13.0059, lng: 5.2476, zoom: 8 },
  { name: 'Taraba', capital: 'Jalingo', region: 'North-East', lat: 8.8937, lng: 11.3596, zoom: 8 },
  { name: 'Yobe', capital: 'Damaturu', region: 'North-East', lat: 11.747, lng: 11.9608, zoom: 8 },
  { name: 'Zamfara', capital: 'Gusau', region: 'North-West', lat: 12.1628, lng: 6.6614, zoom: 8 },
];

export const MAJOR_HIGHWAYS = [
  {
    id: 'lagos-ibadan',
    name: 'Lagos–Ibadan Expressway',
    corridor: 'Lagos → Ogun → Oyo',
    status: 'caution' as const,
    summary: 'Heavy traffic around Kara Bridge & Berger corridor; occasional roadworks near Mowe.',
    path: [
      { lat: 6.6018, lng: 3.3515 },
      { lat: 6.798, lng: 3.438 },
      { lat: 7.3775, lng: 3.947 },
    ],
  },
  {
    id: 'abuja-kaduna',
    name: 'Abuja–Kaduna Highway',
    corridor: 'Abuja (FCT) → Niger → Kaduna',
    status: 'danger' as const,
    summary: 'Elevated security risk after dusk. Prefer NRC Abuja–Kaduna Train or daytime air/escorted transit.',
    path: [
      { lat: 9.0765, lng: 7.3986 },
      { lat: 9.75, lng: 7.45 },
      { lat: 10.5105, lng: 7.4165 },
    ],
  },
  {
    id: 'east-west',
    name: 'East–West Road (PH–Warri)',
    corridor: 'Rivers → Bayelsa → Delta',
    status: 'caution' as const,
    summary: 'Rough pavement patches & slower traffic around Eleme/Ahoada sections; travel in daylight.',
    path: [
      { lat: 4.8156, lng: 7.0498 },
      { lat: 4.9267, lng: 6.2676 },
      { lat: 5.5167, lng: 5.75 },
    ],
  },
  {
    id: 'ore-benin',
    name: 'Benin–Ore–Lagos Expressway',
    corridor: 'Lagos → Ogun → Ondo → Edo',
    status: 'caution' as const,
    summary: 'Watch for heavy truck congestion around Ore junction; avoid night driving.',
    path: [
      { lat: 6.5244, lng: 3.3792 },
      { lat: 6.7472, lng: 4.8761 },
      { lat: 6.335, lng: 5.6037 },
    ],
  },
];

export const RIDE_HUB_PRESETS: Record<
  RideServiceCity,
  Array<{ label: string; lat: number; lng: number }>
> = {
  Lagos: [
    { label: 'Victoria Island (Adeola Odeku)', lat: 6.4281, lng: 3.4219 },
    { label: 'Lekki Phase 1 Gate', lat: 6.4474, lng: 3.4723 },
    { label: 'Ikeja City Mall (Alausa)', lat: 6.6143, lng: 3.3582 },
    { label: 'MM2 Airport Ikeja', lat: 6.583, lng: 3.3292 },
    { label: 'Yaba Tech / Sabo', lat: 6.5177, lng: 3.3711 },
  ],
  Abuja: [
    { label: 'Wuse II (Aminu Kano Crescent)', lat: 9.0764, lng: 7.4706 },
    { label: 'Maitama District', lat: 9.0882, lng: 7.4934 },
    { label: 'Garki Area 11', lat: 9.0331, lng: 7.4898 },
    { label: 'Nnamdi Azikiwe Airport', lat: 9.0065, lng: 7.2632 },
    { label: 'Central Business District', lat: 9.0579, lng: 7.4951 },
  ],
  'Port Harcourt': [
    { label: 'GRA Phase 2 (Tombia St)', lat: 4.8242, lng: 7.0033 },
    { label: 'Old GRA (Forces Ave)', lat: 4.777, lng: 7.0185 },
    { label: 'Port Harcourt Int’l Airport (Omagwa)', lat: 5.0155, lng: 6.9496 },
    { label: 'Rumuokoro Junction', lat: 4.8678, lng: 6.9999 },
    { label: 'Trans-Amadi Industrial Layout', lat: 4.8124, lng: 7.0439 },
  ],
};

export function findStateByName(name: string): NigerianStateInfo | undefined {
  return NIGERIAN_STATES.find((s) => s.name.toLowerCase() === name.toLowerCase());
}

export function isNightTimeWAT(): boolean {
  // Nigeria operates on WAT (UTC+1)
  const nowUtc = new Date();
  const watHour = (nowUtc.getUTCHours() + 1) % 24;
  return watHour >= 19 || watHour < 6;
}

export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function formatNgn(amount: number): string {
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

export const INCIDENT_CATEGORIES = [
  { value: 'security', label: 'Security Threat', defaultSeverity: 'danger' as const },
  { value: 'kidnapping', label: 'Kidnapping Alert', defaultSeverity: 'danger' as const },
  { value: 'fight', label: 'Fight / Clash', defaultSeverity: 'danger' as const },
  { value: 'accident', label: 'Accident', defaultSeverity: 'danger' as const },
  { value: 'roadblock', label: 'Road Blockage', defaultSeverity: 'caution' as const },
  { value: 'protest', label: 'Protest / Unrest', defaultSeverity: 'caution' as const },
  { value: 'traffic', label: 'Heavy Traffic', defaultSeverity: 'caution' as const },
  { value: 'bad_road', label: 'Bad Road', defaultSeverity: 'caution' as const },
  { value: 'safe_clear', label: 'Safe / Road Clear', defaultSeverity: 'safe' as const },
] as const;

export function getCategoryLabel(category: string): string {
  return INCIDENT_CATEGORIES.find((c) => c.value === category)?.label ?? category;
}
