import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export interface FavoriteRoute {
  id: string;
  origin: string;
  destination: string;
  mode: string;
  savedAt: string;
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull().default('Traveler'),
  phone: text('phone').notNull().default(''),
  role: text('role').notNull().default('passenger'), // 'passenger' | 'driver'
  preferredState: text('preferred_state').notNull().default('Lagos'),
  favoriteRoutes: jsonb('favorite_routes').$type<FavoriteRoute[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const drivers = pgTable('drivers', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  licenseNumber: text('license_number').notNull(),
  vehicleMake: text('vehicle_make').notNull(),
  vehicleModel: text('vehicle_model').notNull(),
  plateNumber: text('plate_number').notNull(),
  serviceCity: text('service_city').notNull(), // 'Lagos' | 'Abuja' | 'Port Harcourt'
  isOnline: boolean('is_online').notNull().default(false),
  currentLat: doublePrecision('current_lat').notNull().default(6.5244),
  currentLng: doublePrecision('current_lng').notNull().default(3.3792),
  earningsNgn: integer('earnings_ngn').notNull().default(0),
  completedTrips: integer('completed_trips').notNull().default(0),
  verificationStatus: text('verification_status').notNull().default('verified'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const rides = pgTable('rides', {
  id: serial('id').primaryKey(),
  passengerUserId: integer('passenger_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  driverId: integer('driver_id').references(() => drivers.id, { onDelete: 'set null' }),
  serviceCity: text('service_city').notNull(),
  pickupLabel: text('pickup_label').notNull(),
  pickupLat: doublePrecision('pickup_lat').notNull(),
  pickupLng: doublePrecision('pickup_lng').notNull(),
  destLabel: text('dest_label').notNull(),
  destLat: doublePrecision('dest_lat').notNull(),
  destLng: doublePrecision('dest_lng').notNull(),
  rideType: text('ride_type').notNull().default('Standard Safe'),
  fareNgn: integer('fare_ngn').notNull(),
  safetyScore: integer('safety_score').notNull().default(85),
  status: text('status').notNull().default('requested'), // requested | accepted | en_route | completed | cancelled
  driverLat: doublePrecision('driver_lat'),
  driverLng: doublePrecision('driver_lng'),
  driverName: text('driver_name'),
  driverVehicle: text('driver_vehicle'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const incidents = pgTable('incidents', {
  id: serial('id').primaryKey(),
  reporterUid: text('reporter_uid'),
  reporterName: text('reporter_name').notNull().default('Sentrya Community'),
  state: text('state').notNull(),
  city: text('city').notNull(),
  category: text('category').notNull(), // accident | traffic | bad_road | security | fight | kidnapping | protest | roadblock | safe_clear
  severity: text('severity').notNull(), // danger | caution | safe
  title: text('title').notNull(),
  description: text('description').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  photoUrl: text('photo_url'),
  sourceType: text('source_type').notNull().default('community'), // community | google_news
  sourceUrl: text('source_url'),
  verifiedCount: integer('verified_count').notNull().default(1),
  moderationStatus: text('moderation_status').notNull().default('verified'), // pending_review | verified | rejected
  reviewedBy: text('reviewed_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const hotels = pgTable('hotels', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  state: text('state').notNull(),
  city: text('city').notNull(),
  address: text('address').notNull(),
  priceMinNgn: integer('price_min_ngn').notNull(),
  priceMaxNgn: integer('price_max_ngn').notNull(),
  safetyLevel: text('safety_level').notNull().default('safe'), // safe | caution | danger
  safetyScore: integer('safety_score').notNull().default(90),
  amenities: jsonb('amenities').$type<string[]>().notNull().default([]),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  imageUrl: text('image_url').notNull(),
  contactPhone: text('contact_phone').notNull(),
});

export const travelOptions = pgTable('travel_options', {
  id: serial('id').primaryKey(),
  originCity: text('origin_city').notNull(),
  destCity: text('dest_city').notNull(),
  mode: text('mode').notNull(), // road | air | train | sea
  provider: text('provider').notNull(),
  title: text('title').notNull(),
  durationLabel: text('duration_label').notNull(),
  distanceKm: integer('distance_km').notNull(),
  fareMinNgn: integer('fare_min_ngn').notNull(),
  fareMaxNgn: integer('fare_max_ngn').notNull(),
  scheduleText: text('schedule_text').notNull(),
  safetyScore: integer('safety_score').notNull(),
  safetyLevel: text('safety_level').notNull(), // safe | caution | danger
  bookingUrl: text('booking_url').notNull(),
  advisory: text('advisory').notNull(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid'),
  alertType: text('alert_type').notNull(), // incident | traffic | travel_warning | ride
  state: text('state').notNull(),
  location: text('location').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  severity: text('severity').notNull(), // danger | caution | safe
  sourceUrl: text('source_url'),
  isDismissed: boolean('is_dismissed').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ one, many }) => ({
  driverProfile: one(drivers, {
    fields: [users.id],
    references: [drivers.userId],
  }),
  passengerRides: many(rides),
}));

export const driversRelations = relations(drivers, ({ one, many }) => ({
  user: one(users, {
    fields: [drivers.userId],
    references: [users.id],
  }),
  rides: many(rides),
}));

export const ridesRelations = relations(rides, ({ one }) => ({
  passenger: one(users, {
    fields: [rides.passengerUserId],
    references: [users.id],
  }),
  driver: one(drivers, {
    fields: [rides.driverId],
    references: [drivers.id],
  }),
}));

export const tripCheckins = pgTable('trip_checkins', {
  id: serial('id').primaryKey(),
  shareToken: text('share_token').notNull().unique(),
  ownerUid: text('owner_uid'),
  travelerName: text('traveler_name').notNull(),
  contactName: text('contact_name').notNull(),
  contactPhone: text('contact_phone').notNull(),
  originLabel: text('origin_label').notNull(),
  destLabel: text('dest_label').notNull(),
  transportMode: text('transport_mode').notNull().default('road'),
  expectedMinutes: integer('expected_minutes').notNull().default(60),
  lastLat: doublePrecision('last_lat').notNull(),
  lastLng: doublePrecision('last_lng').notNull(),
  status: text('status').notNull().default('active'), // active | safe_arrived | sos
  lastNote: text('last_note').notNull().default('Trip started — live check-in enabled.'),
  lastPingAt: timestamp('last_ping_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const planInquiries = pgTable('plan_inquiries', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid'),
  name: text('name').notNull(),
  email: text('email').notNull(),
  company: text('company').notNull().default(''),
  planTier: text('plan_tier').notNull(), // pro | b2b
  billingCycle: text('billing_cycle').notNull().default('monthly'),
  fleetSize: text('fleet_size').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
