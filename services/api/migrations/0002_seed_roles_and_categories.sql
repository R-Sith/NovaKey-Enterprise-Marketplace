-- NovaKey Enterprise Marketplace
-- Migration 0002: Seed RBAC Roles, Permissions & Core Digital Product Categories

INSERT OR IGNORE INTO roles (id, name, description, requires_mfa, created_at) VALUES
  ('role_super_admin', 'SUPER_ADMIN', 'Full platform control including custom code publishing and role governance', 1, '2026-12-25T00:00:00.000Z'),
  ('role_security_admin', 'SECURITY_ADMIN', 'Account Security Center operations, session revocation, suspensions, and audit review', 1, '2026-12-25T00:00:00.000Z'),
  ('role_product_admin', 'PRODUCT_ADMIN', 'Product catalog, categories, digital code imports, and theme drafts', 1, '2026-12-25T00:00:00.000Z'),
  ('role_order_admin', 'ORDER_ADMIN', 'Order fulfillment monitoring, failed delivery triage, and order lookups', 1, '2026-12-25T00:00:00.000Z'),
  ('role_finance_admin', 'FINANCE_ADMIN', 'Payments, reconciliation, wallet ledger adjustments, and refunds', 1, '2026-12-25T00:00:00.000Z'),
  ('role_support', 'CUSTOMER_SUPPORT', 'Ticket handling and read-only masked customer lookups', 1, '2026-12-25T00:00:00.000Z'),
  ('role_reseller', 'RESELLER', 'Wholesale pricing, commissions, and API key order placement', 0, '2026-12-25T00:00:00.000Z'),
  ('role_customer', 'CUSTOMER', 'Standard storefront purchasing, code library, wallet, and account security', 0, '2026-12-25T00:00:00.000Z');

INSERT OR IGNORE INTO categories (id, slug, name, description, icon, sort_order, is_active, created_at) VALUES
  ('cat_steam_wallet', 'steam-wallet', 'Steam Wallet', 'Instant Steam Wallet gift codes by region', 'Wallet', 1, 1, '2026-12-25T00:00:00.000Z'),
  ('cat_steam_keys', 'steam-keys', 'Steam Keys', 'Official PC game activation keys for Steam', 'Gamepad2', 2, 1, '2026-12-25T00:00:00.000Z'),
  ('cat_xbox', 'xbox-gift-cards', 'Xbox Gift Cards', 'Xbox Live, Game Pass, and Microsoft Store credit', 'Tv', 3, 1, '2026-12-25T00:00:00.000Z'),
  ('cat_playstation', 'playstation-gift-cards', 'PlayStation Gift Cards', 'PSN Wallet top-ups and PlayStation Plus memberships', 'Disc3', 4, 1, '2026-12-25T00:00:00.000Z'),
  ('cat_nintendo', 'nintendo-gift-cards', 'Nintendo Gift Cards', 'Nintendo eShop balances and Switch Online codes', 'Sparkles', 5, 1, '2026-12-25T00:00:00.000Z'),
  ('cat_google_play', 'google-play', 'Google Play', 'Regional Google Play Store credit vouchers', 'Smartphone', 6, 1, '2026-12-25T00:00:00.000Z'),
  ('cat_apple', 'apple-gift-cards', 'Apple Gift Cards', 'App Store, iTunes, and iCloud digital gift cards', 'Apple', 7, 1, '2026-12-25T00:00:00.000Z'),
  ('cat_mobile_topup', 'mobile-top-ups', 'Mobile Top-ups', 'Direct game diamonds, UC, VP, and prepaid top-ups', 'Zap', 8, 1, '2026-12-25T00:00:00.000Z'),
  ('cat_software', 'software-licenses', 'Software Licenses', 'Productivity, OS, antivirus, and developer keys', 'KeyRound', 9, 1, '2026-12-25T00:00:00.000Z'),
  ('cat_subscriptions', 'subscriptions', 'Subscriptions', 'Streaming, cloud storage, and SaaS memberships', 'Repeat', 10, 1, '2026-12-25T00:00:00.000Z'),
  ('cat_other', 'other-digital-products', 'Other Digital Products', 'Prepaid vouchers, creator tools, and digital bundles', 'Package', 11, 1, '2026-12-25T00:00:00.000Z');
