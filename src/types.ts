export type SafetySeverity = 'danger' | 'caution' | 'safe';

export type IncidentCategory =
  | 'accident'
  | 'traffic'
  | 'bad_road'
  | 'security'
  | 'fight'
  | 'kidnapping'
  | 'protest'
  | 'roadblock'
  | 'safe_clear';

export interface IncidentRecord {
  id: number;
  reporterUid: string | null;
  reporterName: string;
  state: string;
  city: string;
  category: IncidentCategory | string;
  severity: SafetySeverity | string;
  title: string;
  description: string;
  lat: number;
  lng: number;
  photoUrl: string | null;
  sourceType: 'community' | 'google_news' | string;
  sourceUrl: string | null;
  verifiedCount: number;
  moderationStatus?: 'pending_review' | 'verified' | 'rejected' | string;
  reviewedBy?: string | null;
  createdAt: string;
}

export interface AlertNotification {
  id: number;
  userUid: string | null;
  alertType: string;
  state: string;
  location: string;
  title: string;
  message: string;
  severity: SafetySeverity | string;
  sourceUrl: string | null;
  isDismissed: boolean;
  createdAt: string;
}

export interface HotelRecord {
  id: number;
  name: string;
  state: string;
  city: string;
  address: string;
  priceMinNgn: number;
  priceMaxNgn: number;
  safetyLevel: SafetySeverity | string;
  safetyScore: number;
  amenities: string[];
  lat: number;
  lng: number;
  imageUrl: string;
  contactPhone: string;
}

export interface TravelOptionRecord {
  id: number;
  originCity: string;
  destCity: string;
  mode: 'road' | 'air' | 'train' | 'sea' | string;
  provider: string;
  title: string;
  durationLabel: string;
  distanceKm: number;
  fareMinNgn: number;
  fareMaxNgn: number;
  scheduleText: string;
  safetyScore: number;
  safetyLevel: SafetySeverity | string;
  bookingUrl: string;
  advisory: string;
}

export interface FavoriteRoute {
  id: string;
  origin: string;
  destination: string;
  mode: string;
  savedAt: string;
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string;
  role: 'passenger' | 'driver' | string;
  preferredState: string;
  favoriteRoutes: FavoriteRoute[];
}

export interface DriverProfile {
  id: number;
  userId: number;
  licenseNumber: string;
  vehicleMake: string;
  vehicleModel: string;
  plateNumber: string;
  serviceCity: 'Lagos' | 'Abuja' | 'Port Harcourt' | string;
  isOnline: boolean;
  currentLat: number;
  currentLng: number;
  earningsNgn: number;
  completedTrips: number;
  verificationStatus: string;
}

export interface RideRecord {
  id: number;
  passengerUserId: number;
  driverId: number | null;
  serviceCity: string;
  pickupLabel: string;
  pickupLat: number;
  pickupLng: number;
  destLabel: string;
  destLat: number;
  destLng: number;
  rideType: string;
  fareNgn: number;
  safetyScore: number;
  status: 'requested' | 'accepted' | 'en_route' | 'completed' | 'cancelled' | string;
  driverLat: number | null;
  driverLng: number | null;
  driverName: string | null;
  driverVehicle: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TravelCheckResult {
  verdict: 'Safe' | 'Caution' | 'Not Safe';
  recommendedMode: 'road' | 'air' | 'train' | 'sea';
  safetyScore: number;
  headline: string;
  advice: string;
  riskFactors: string[];
  bestDepartureWindow: string;
  sources: Array<{ url: string; title?: string }>;
}

export interface TripCheckinRecord {
  id: number;
  shareToken: string;
  ownerUid: string | null;
  travelerName: string;
  contactName: string;
  contactPhone: string;
  originLabel: string;
  destLabel: string;
  transportMode: string;
  expectedMinutes: number;
  lastLat: number;
  lastLng: number;
  status: 'active' | 'safe_arrived' | 'sos' | string;
  lastNote: string;
  lastPingAt: string;
  createdAt: string;
}

export interface AlertCacheMeta {
  lastSyncedAt: string | null;
  nextRefreshAt: string | null;
  cacheTtlMinutes: number;
  summary: string | null;
  sources: Array<{ url: string; title?: string }>;
}

export type AppTab = 'map' | 'alerts' | 'rides' | 'travel' | 'hotels' | 'plans';
