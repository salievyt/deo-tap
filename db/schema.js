import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, index, primaryKey, check } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(), email: text('email').notNull(), createdAt: text('created_at').notNull(),
});
export const organizations = sqliteTable('organizations', {
  id: integer('id').primaryKey(), name: text('name').notNull(),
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
