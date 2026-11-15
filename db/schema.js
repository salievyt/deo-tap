import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, index, uniqueIndex, primaryKey, check } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(), email: text('email').notNull(), createdAt: text('created_at').notNull(),
});
export const organizations = sqliteTable('organizations', {
  id: integer('id').primaryKey(), name: text('name').notNull(),
  businessType: text('business_type'), modules: text('modules'),
  // Brand theme layer (shared/theme.js validateTheme output) as JSON; null = not set.
  themeJson: text('theme_json'),
  createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull(),
});
export const memberships = sqliteTable('memberships', {
  organizationId: integer('organization_id').notNull().references(() => organizations.id, {onDelete: 'cascade'}),
  userId: text('user_id').notNull().references(() => users.id, {onDelete: 'cascade'}),
  role: text('role').notNull(),
}, table => [primaryKey({columns: [table.organizationId, table.userId]}), index('memberships_user_idx').on(table.userId), check('membership_role', sql`${table.role} IN ('owner','admin','editor')`)]);
export const pages = sqliteTable('pages', {
  id: integer('id').primaryKey(), organizationId: integer('organization_id').notNull().references(() => organizations.id, {onDelete: 'restrict'}),
  slug: text('slug').notNull().unique(), draftJson: text('draft_json').notNull(), publishedJson: text('published_json'),
  publishedAt: text('published_at'), createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull(),
}, table => [index('pages_org_idx').on(table.organizationId)]);
export const menus = sqliteTable('menus', {
  id: integer('id').primaryKey(), organizationId: integer('organization_id').notNull().references(() => organizations.id, {onDelete: 'restrict'}),
  slug: text('slug').notNull().unique(), draftJson: text('draft_json').notNull(), publishedJson: text('published_json'),
  publishedAt: text('published_at'), createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull(),
}, table => [index('menus_org_idx').on(table.organizationId)]);
export const tags = sqliteTable('tags', {
  id: integer('id').primaryKey(), organizationId: integer('organization_id').notNull().references(() => organizations.id, {onDelete: 'restrict'}),
  publicCode: text('public_code').notNull().unique(), name: text('name').notNull(), status: text('status').notNull().default('draft'),
  targetUrl: text('target_url').notNull().default(''), targetPage: integer('target_page').references(() => pages.id, {onDelete: 'restrict'}),
  targetMenu: integer('target_menu').references(() => menus.id, {onDelete: 'restrict'}), chipType: text('chip_type').notNull().default(''),
  createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull(),
}, table => [index('tags_org_idx').on(table.organizationId), check('tag_status', sql`${table.status} IN ('draft','active','suspended','archived')`), check('tag_exactly_one_target', sql`(${table.targetUrl} != '' AND ${table.targetPage} IS NULL AND ${table.targetMenu} IS NULL) OR (${table.targetUrl} = '' AND ${table.targetPage} IS NOT NULL AND ${table.targetMenu} IS NULL) OR (${table.targetUrl} = '' AND ${table.targetPage} IS NULL AND ${table.targetMenu} IS NOT NULL)`)]);
export const auditLogs = sqliteTable('audit_logs', {
  id: integer('id').primaryKey(), userId: text('user_id').references(() => users.id, {onDelete: 'set null'}),
  organizationId: integer('organization_id').notNull().references(() => organizations.id, {onDelete: 'restrict'}),
  entityType: text('entity_type').notNull(), entityId: integer('entity_id').notNull(), action: text('action').notNull(),
  changesJson: text('changes_json').notNull().default('{}'), createdAt: text('created_at').notNull(),
}, table => [index('audit_org_time_idx').on(table.organizationId, table.createdAt)]);
export const rateLimits = sqliteTable('rate_limits', {
  key: text('key').primaryKey(), attempts: integer('attempts').notNull().default(0), expiresAt: integer('expires_at').notNull(),
}, table => [index('rate_expiry_idx').on(table.expiresAt)]);

// Additive app-owned authentication. Existing Sites user IDs and memberships are immutable.
export const authIdentities = sqliteTable('auth_identities', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, {onDelete: 'cascade'}),
  provider: text('provider').notNull(), issuer: text('issuer').notNull(), subject: text('subject').notNull(),
  email: text('email').notNull().default(''), displayName: text('display_name').notNull().default(''),
  createdAt: integer('created_at').notNull(),
}, table => [
  index('auth_identity_user_idx').on(table.userId),
  uniqueIndex('auth_identity_subject_unique').on(table.provider, table.issuer, table.subject),
  check('auth_identity_provider', sql`${table.provider} IN ('email','google','telegram')`),
]);
export const appSessions = sqliteTable('app_sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, {onDelete: 'cascade'}),
  provider: text('provider').notNull(), createdAt: integer('created_at').notNull(), expiresAt: integer('expires_at').notNull(),
}, table => [index('app_session_expiry_idx').on(table.expiresAt), index('app_session_user_idx').on(table.userId)]);
export const authEmailChallenges = sqliteTable('auth_email_challenges', {
  id: text('id').primaryKey(), email: text('email').notNull(), emailHash: text('email_hash').notNull(),
  browserHash: text('browser_hash').notNull(), codeHash: text('code_hash').notNull(),
  attempts: integer('attempts').notNull().default(0), createdAt: integer('created_at').notNull(),
  expiresAt: integer('expires_at').notNull(), consumedAt: integer('consumed_at'),
}, table => [index('auth_email_address_time_idx').on(table.emailHash, table.createdAt), index('auth_email_expiry_idx').on(table.expiresAt)]);
export const authOauthTransactions = sqliteTable('auth_oauth_transactions', {
  stateHash: text('state_hash').primaryKey(), provider: text('provider').notNull(), browserHash: text('browser_hash').notNull(),
  verifier: text('verifier').notNull(), nonce: text('nonce').notNull(), returnTo: text('return_to').notNull(),
  createdAt: integer('created_at').notNull(), expiresAt: integer('expires_at').notNull(),
}, table => [index('auth_oauth_expiry_idx').on(table.expiresAt)]);

// Aggregate requests only: no IP addresses, cookies or visitor identifiers.
export const menuViews = sqliteTable('menu_views', {
  menuId: integer('menu_id').notNull().references(() => menus.id, {onDelete: 'cascade'}),
  day: text('day').notNull(), views: integer('views').notNull().default(0),
}, table => [primaryKey({columns: [table.menuId, table.day]})]);

export const subscriptions = sqliteTable('subscriptions', {
  featureOverridesJson:text('feature_overrides_json'),
  billingJson: text('billing_json'),
  userId: text('user_id').primaryKey().references(() => users.id, {onDelete: 'cascade'}),
  plan: text('plan').notNull().default('basic'),
  status: text('status').notNull().default('trial'),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull(),
}, table => [check('subscription_plan', sql`${table.plan} IN ('basic','smart','business')`), check('subscription_status', sql`${table.status} IN ('trial','active','suspended')`)]);
export const subscriptionEvents = sqliteTable('subscription_events', {
  id: text('id').primaryKey(), userId: text('user_id').notNull().references(() => users.id, {onDelete: 'cascade'}),
  actorId: text('actor_id').notNull().references(() => users.id, {onDelete: 'restrict'}),
  beforeJson: text('before_json'), afterJson: text('after_json').notNull(), createdAt: text('created_at').notNull(),
}, table => [index('subscription_events_user_time_idx').on(table.userId,table.createdAt)]);

export const subscriptionPlans = sqliteTable('subscription_plans', {
  id: text('id').primaryKey(), name:text('name').notNull(), description:text('description').notNull().default(''),
  monthlyPriceCents:integer('monthly_price_cents'), enabled:integer('enabled').notNull().default(1),
  featuresJson:text('features_json').notNull(), limitsJson:text('limits_json').notNull(), updatedAt:text('updated_at').notNull(),
}, table => [check('plan_price_nonnegative', sql`${table.monthlyPriceCents} IS NULL OR ${table.monthlyPriceCents} >= 0`),check('plan_enabled_boolean',sql`${table.enabled} IN (0,1)`)]);
export const planEvents = sqliteTable('plan_events', {
  id:text('id').primaryKey(),planId:text('plan_id').notNull(),actorId:text('actor_id').notNull().references(()=>users.id,{onDelete:'restrict'}),
  beforeJson:text('before_json'),afterJson:text('after_json').notNull(),createdAt:text('created_at').notNull(),
},table=>[index('plan_events_time_idx').on(table.planId,table.createdAt)]);
