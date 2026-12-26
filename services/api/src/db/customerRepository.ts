/**
 * Runtime-portable Customer Dashboard & Double-Entry Wallet repository (Stage 7).
 * Supports Cloudflare D1 (parameterized SQL + conditional atomic balance updates)
 * and local Memory preview (per-user serialized promise queue to prevent overdraft races).
 */

import { generateId } from '../crypto';
import {
  REFERRAL_REWARD_CENTS,
  REFERRAL_WELCOME_BONUS_CENTS,
  generateReferralCodeFromSeed,
  normalizeReferralCode,
  type ReferralSummaryRecord,
  type ReviewRecord,
  type SupportTicketMessageRecord,
  type SupportTicketRecord,
  type TicketPriority,
  type TicketStatus,
  type WalletEntryType,
  type WalletLedgerEntry,
  type WalletRecord,
  type WishlistItemRecord,
} from '../customer';
import { badRequest, conflict, forbidden, notFound } from '../errors';
import type { D1DatabaseLike } from '../types';

export interface ApplyWalletEntryParams {
  userId: string;
  currency?: string;
  entryType: WalletEntryType;
  amountCents: number; // positive credit, negative debit
  referenceType: string;
  referenceId: string;
  idempotencyKey: string;
  actorId: string | null;
  note?: string | null;
}

export interface ApplyWalletEntryResult {
  entry: WalletLedgerEntry;
  wallet: WalletRecord;
  replayed: boolean;
}

export interface UpsertReviewParams {
  productId: string;
  userId: string;
  username: string;
  rating: number;
  comment: string;
  verifiedPurchase: boolean;
}

export interface CreateTicketParams {
  userId: string;
  subject: string;
  priority: TicketPriority;
  message: string;
  senderRole: string;
}

export interface AddTicketMessageParams {
  ticketId: string;
  senderId: string;
  senderRole: string;
  isStaff: boolean;
  body: string;
}

export interface CustomerRepository {
  getOrCreateWallet(userId: string, currency?: string): Promise<WalletRecord>;
  listWalletLedger(userId: string, limit?: number): Promise<WalletLedgerEntry[]>;
  applyWalletEntry(params: ApplyWalletEntryParams): Promise<ApplyWalletEntryResult>;

  listWishlist(userId: string): Promise<WishlistItemRecord[]>;
  addWishlist(userId: string, productId: string): Promise<WishlistItemRecord>;
  removeWishlist(userId: string, productId: string): Promise<boolean>;

  listReviewsByProduct(productId: string): Promise<ReviewRecord[]>;
  listReviewsByUser(userId: string): Promise<ReviewRecord[]>;
  upsertReview(params: UpsertReviewParams): Promise<ReviewRecord>;

  getOrCreateReferralSummary(userId: string): Promise<ReferralSummaryRecord>;
  applyReferralCode(
    referredUserId: string,
    codeRaw: string,
  ): Promise<{
    summary: ReferralSummaryRecord;
    bonusCreditedCents: number;
    wallet: WalletRecord;
  }>;

  listTicketsByUser(userId: string): Promise<SupportTicketRecord[]>;
  getTicketById(ticketId: string): Promise<SupportTicketRecord | null>;
  createTicket(params: CreateTicketParams): Promise<SupportTicketRecord>;
  addTicketMessage(params: AddTicketMessageParams): Promise<SupportTicketRecord>;
  listAllTickets(limit?: number): Promise<SupportTicketRecord[]>;
  updateTicketStatus(ticketId: string, status: TicketStatus): Promise<SupportTicketRecord>;
}

export class MemoryCustomerRepository implements CustomerRepository {
  private readonly wallets = new Map<string, WalletRecord>();
  private readonly ledger: WalletLedgerEntry[] = [];
  private readonly ledgerByIdempotency = new Map<string, WalletLedgerEntry>();
  private readonly walletLocks = new Map<string, Promise<unknown>>();

  private readonly wishlists = new Map<string, Map<string, WishlistItemRecord>>();
  private readonly reviews = new Map<string, ReviewRecord>(); // key: `${productId}:${userId}`

  private readonly referralCodesByUser = new Map<string, string>();
  private readonly referralUsersByCode = new Map<string, string>();
  private readonly referralRedemptionsByReferred = new Map<
    string,
    { referrerUserId: string; referredUserId: string; codeUsed: string; bonusCents: number; createdAt: string }
  >();

  private readonly tickets = new Map<string, SupportTicketRecord>();

  private runSerialized<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.walletLocks.get(userId) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    this.walletLocks.set(userId, next);
    return next;
  }

  async getOrCreateWallet(userId: string, currency = 'USD'): Promise<WalletRecord> {
    const existing = this.wallets.get(userId);
    if (existing) return { ...existing };
    const created: WalletRecord = {
      userId,
      currency,
      balanceCents: 0,
      updatedAt: new Date().toISOString(),
    };
    this.wallets.set(userId, created);
    return { ...created };
  }

  async listWalletLedger(userId: string, limit = 50): Promise<WalletLedgerEntry[]> {
    const safeLimit = Math.max(1, Math.min(200, limit));
    return this.ledger
      .filter((e) => e.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, safeLimit)
      .map((e) => ({ ...e }));
  }

  async applyWalletEntry(params: ApplyWalletEntryParams): Promise<ApplyWalletEntryResult> {
    return this.runSerialized(params.userId, async () => {
      if (!Number.isInteger(params.amountCents) || params.amountCents === 0) {
        throw badRequest('Wallet entry amountCents must be a non-zero integer.');
      }
      const existingEntry = this.ledgerByIdempotency.get(params.idempotencyKey);
      if (existingEntry) {
        const wallet = await this.getOrCreateWallet(existingEntry.userId, params.currency ?? 'USD');
        return { entry: { ...existingEntry }, wallet, replayed: true };
      }

      const wallet = await this.getOrCreateWallet(params.userId, params.currency ?? 'USD');
      const liveWallet = this.wallets.get(params.userId)!;
      const nextBalance = liveWallet.balanceCents + params.amountCents;
      if (nextBalance < 0) {
        throw conflict('Insufficient wallet balance for this transaction.');
      }

      const now = new Date().toISOString();
      liveWallet.balanceCents = nextBalance;
      liveWallet.updatedAt = now;

      const entry: WalletLedgerEntry = {
        id: generateId('wle'),
        userId: params.userId,
        entryType: params.entryType,
        amountCents: params.amountCents,
        balanceAfterCents: nextBalance,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        idempotencyKey: params.idempotencyKey,
        actorId: params.actorId,
        note: params.note ?? null,
        createdAt: now,
      };
      this.ledger.push(entry);
      this.ledgerByIdempotency.set(params.idempotencyKey, entry);

      return { entry: { ...entry }, wallet: { ...wallet, balanceCents: nextBalance, updatedAt: now }, replayed: false };
    });
  }

  async listWishlist(userId: string): Promise<WishlistItemRecord[]> {
    const map = this.wishlists.get(userId);
    if (!map) return [];
    return Array.from(map.values())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((item) => ({ ...item }));
  }

  async addWishlist(userId: string, productId: string): Promise<WishlistItemRecord> {
    let map = this.wishlists.get(userId);
    if (!map) {
      map = new Map();
      this.wishlists.set(userId, map);
    }
    const existing = map.get(productId);
    if (existing) return { ...existing };
    const record: WishlistItemRecord = {
      userId,
      productId,
      createdAt: new Date().toISOString(),
    };
    map.set(productId, record);
    return { ...record };
  }

  async removeWishlist(userId: string, productId: string): Promise<boolean> {
    const map = this.wishlists.get(userId);
    if (!map) return false;
    return map.delete(productId);
  }

  async listReviewsByProduct(productId: string): Promise<ReviewRecord[]> {
    return Array.from(this.reviews.values())
      .filter((r) => r.productId === productId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => ({ ...r }));
  }

  async listReviewsByUser(userId: string): Promise<ReviewRecord[]> {
    return Array.from(this.reviews.values())
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => ({ ...r }));
  }

  async upsertReview(params: UpsertReviewParams): Promise<ReviewRecord> {
    const key = `${params.productId}:${params.userId}`;
    const existing = this.reviews.get(key);
    const now = new Date().toISOString();
    const record: ReviewRecord = {
      id: existing?.id ?? generateId('rev'),
      productId: params.productId,
      userId: params.userId,
      username: params.username,
      rating: params.rating,
      comment: params.comment,
      verifiedPurchase: existing?.verifiedPurchase || params.verifiedPurchase,
      createdAt: existing?.createdAt ?? now,
    };
    this.reviews.set(key, record);
    return { ...record };
  }

  async getOrCreateReferralSummary(userId: string): Promise<ReferralSummaryRecord> {
    let code = this.referralCodesByUser.get(userId);
    if (!code) {
      let candidate = generateReferralCodeFromSeed(userId);
      while (this.referralUsersByCode.has(candidate)) {
        candidate = `NKREF-${generateId('r').slice(-8).toUpperCase()}`;
      }
      code = candidate;
      this.referralCodesByUser.set(userId, code);
      this.referralUsersByCode.set(code, userId);
    }

    const redemptions = Array.from(this.referralRedemptionsByReferred.values()).filter(
      (r) => r.referrerUserId === userId,
    );
    const ownClaim = this.referralRedemptionsByReferred.get(userId);

    return {
      userId,
      code,
      totalReferrals: redemptions.length,
      totalEarnedCents: redemptions.reduce((sum, r) => sum + r.bonusCents, 0),
      hasClaimedReferral: Boolean(ownClaim),
      claimedCode: ownClaim?.codeUsed ?? null,
    };
  }

  async applyReferralCode(
    referredUserId: string,
    codeRaw: string,
  ): Promise<{
    summary: ReferralSummaryRecord;
    bonusCreditedCents: number;
    wallet: WalletRecord;
  }> {
    const code = normalizeReferralCode(codeRaw);
    if (!code) {
      throw badRequest('Please enter a valid referral code.');
    }
    if (this.referralRedemptionsByReferred.has(referredUserId)) {
      throw conflict('Your account has already redeemed a referral code.');
    }
    const referrerUserId = this.referralUsersByCode.get(code);
    if (!referrerUserId) {
      throw notFound('Referral code was not found.');
    }
    if (referrerUserId === referredUserId) {
      throw badRequest('You cannot redeem your own referral code.');
    }

    const now = new Date().toISOString();
    this.referralRedemptionsByReferred.set(referredUserId, {
      referrerUserId,
      referredUserId,
      codeUsed: code,
      bonusCents: REFERRAL_REWARD_CENTS,
      createdAt: now,
    });

    const welcomeRes = await this.applyWalletEntry({
      userId: referredUserId,
      entryType: 'COMMISSION',
      amountCents: REFERRAL_WELCOME_BONUS_CENTS,
      referenceType: 'referral',
      referenceId: code,
      idempotencyKey: `ref_welcome_${referredUserId}`,
      actorId: referredUserId,
      note: `Welcome referral bonus (${code})`,
    });

    await this.applyWalletEntry({
      userId: referrerUserId,
      entryType: 'COMMISSION',
      amountCents: REFERRAL_REWARD_CENTS,
      referenceType: 'referral',
      referenceId: referredUserId,
      idempotencyKey: `ref_reward_${referredUserId}`,
      actorId: referredUserId,
      note: `Referral reward from invited member`,
    });

    const summary = await this.getOrCreateReferralSummary(referredUserId);
    return {
      summary,
      bonusCreditedCents: REFERRAL_WELCOME_BONUS_CENTS,
      wallet: welcomeRes.wallet,
    };
  }

  async listTicketsByUser(userId: string): Promise<SupportTicketRecord[]> {
    return Array.from(this.tickets.values())
      .filter((t) => t.userId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((t) => structuredClone(t));
  }

  async getTicketById(ticketId: string): Promise<SupportTicketRecord | null> {
    const found = this.tickets.get(ticketId);
    return found ? structuredClone(found) : null;
  }

  async createTicket(params: CreateTicketParams): Promise<SupportTicketRecord> {
    const now = new Date().toISOString();
    const ticketId = generateId('tkt');
    const firstMessage: SupportTicketMessageRecord = {
      id: generateId('tmsg'),
      ticketId,
      senderId: params.userId,
      senderRole: params.senderRole,
      body: params.message,
      createdAt: now,
    };
    const record: SupportTicketRecord = {
      id: ticketId,
      userId: params.userId,
      subject: params.subject,
      status: 'OPEN',
      priority: params.priority,
      messages: [firstMessage],
      createdAt: now,
      updatedAt: now,
    };
    this.tickets.set(ticketId, record);
    return structuredClone(record);
  }

  async addTicketMessage(params: AddTicketMessageParams): Promise<SupportTicketRecord> {
    const ticket = this.tickets.get(params.ticketId);
    if (!ticket) throw notFound('Support ticket not found');
    if (ticket.userId !== params.senderId && !params.isStaff) {
      throw forbidden('You do not have access to this support ticket');
    }
    const now = new Date().toISOString();
    ticket.messages.push({
      id: generateId('tmsg'),
      ticketId: ticket.id,
      senderId: params.senderId,
      senderRole: params.senderRole,
      body: params.body,
      createdAt: now,
    });
    if (params.isStaff && ticket.status === 'OPEN') {
      ticket.status = 'IN_PROGRESS';
    }
    ticket.updatedAt = now;
    return structuredClone(ticket);
  }

  async listAllTickets(limit = 100): Promise<SupportTicketRecord[]> {
    const safeLimit = Math.max(1, Math.min(200, limit));
    return Array.from(this.tickets.values())
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, safeLimit)
      .map((t) => structuredClone(t));
  }

  async updateTicketStatus(ticketId: string, status: TicketStatus): Promise<SupportTicketRecord> {
    const ticket = this.tickets.get(ticketId);
    if (!ticket) throw notFound('Support ticket not found');
    ticket.status = status;
    ticket.updatedAt = new Date().toISOString();
    return structuredClone(ticket);
  }
}

export class D1CustomerRepository implements CustomerRepository {
  constructor(private readonly db: D1DatabaseLike) {}

  async getOrCreateWallet(userId: string, currency = 'USD'): Promise<WalletRecord> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO wallets (user_id, currency, balance_cents, updated_at)
         VALUES (?1, ?2, 0, ?3)`,
      )
      .bind(userId, currency, now)
      .run();

    const row = await this.db
      .prepare(
        `SELECT user_id, currency, balance_cents, updated_at
         FROM wallets WHERE user_id = ?1`,
      )
      .bind(userId)
      .first<{ user_id: string; currency: string; balance_cents: number; updated_at: string }>();

    if (!row) {
      throw notFound('Wallet could not be initialized');
    }
    return {
      userId: row.user_id,
      currency: row.currency,
      balanceCents: row.balance_cents,
      updatedAt: row.updated_at,
    };
  }

  async listWalletLedger(userId: string, limit = 50): Promise<WalletLedgerEntry[]> {
    const safeLimit = Math.max(1, Math.min(200, limit));
    const { results } = await this.db
      .prepare(
        `SELECT id, user_id, entry_type, amount_cents, balance_after_cents,
                reference_type, reference_id, idempotency_key, actor_id, note, created_at
         FROM wallet_ledger_entries
         WHERE user_id = ?1
         ORDER BY created_at DESC
         LIMIT ?2`,
      )
      .bind(userId, safeLimit)
      .all<{
        id: string;
        user_id: string;
        entry_type: WalletEntryType;
        amount_cents: number;
        balance_after_cents: number;
        reference_type: string;
        reference_id: string;
        idempotency_key: string;
        actor_id: string | null;
        note: string | null;
        created_at: string;
      }>();

    return results.map((r) => ({
      id: r.id,
      userId: r.user_id,
      entryType: r.entry_type,
      amountCents: r.amount_cents,
      balanceAfterCents: r.balance_after_cents,
      referenceType: r.reference_type,
      referenceId: r.reference_id,
      idempotencyKey: r.idempotency_key,
      actorId: r.actor_id,
      note: r.note,
      createdAt: r.created_at,
    }));
  }

  async applyWalletEntry(params: ApplyWalletEntryParams): Promise<ApplyWalletEntryResult> {
    if (!Number.isInteger(params.amountCents) || params.amountCents === 0) {
      throw badRequest('Wallet entry amountCents must be a non-zero integer.');
    }

    // Idempotency replay check first
    const existing = await this.db
      .prepare(
        `SELECT id, user_id, entry_type, amount_cents, balance_after_cents,
                reference_type, reference_id, idempotency_key, actor_id, note, created_at
         FROM wallet_ledger_entries WHERE idempotency_key = ?1`,
      )
      .bind(params.idempotencyKey)
      .first<{
        id: string;
        user_id: string;
        entry_type: WalletEntryType;
        amount_cents: number;
        balance_after_cents: number;
        reference_type: string;
        reference_id: string;
        idempotency_key: string;
        actor_id: string | null;
        note: string | null;
        created_at: string;
      }>();

    if (existing) {
      const wallet = await this.getOrCreateWallet(existing.user_id, params.currency ?? 'USD');
      return {
        replayed: true,
        wallet,
        entry: {
          id: existing.id,
          userId: existing.user_id,
          entryType: existing.entry_type,
          amountCents: existing.amount_cents,
          balanceAfterCents: existing.balance_after_cents,
          referenceType: existing.reference_type,
          referenceId: existing.reference_id,
          idempotencyKey: existing.idempotency_key,
          actorId: existing.actor_id,
          note: existing.note,
          createdAt: existing.created_at,
        },
      };
    }

    await this.getOrCreateWallet(params.userId, params.currency ?? 'USD');
    const now = new Date().toISOString();
    const updateRes = await this.db
      .prepare(
        `UPDATE wallets
         SET balance_cents = balance_cents + ?1, updated_at = ?2
         WHERE user_id = ?3 AND (balance_cents + ?1) >= 0`,
      )
      .bind(params.amountCents, now, params.userId)
      .run();

    if ((updateRes.meta?.changes ?? 0) === 0) {
      throw conflict('Insufficient wallet balance for this transaction.');
    }

    const updatedWallet = await this.getOrCreateWallet(params.userId, params.currency ?? 'USD');
    const entryId = generateId('wle');
    await this.db
      .prepare(
        `INSERT INTO wallet_ledger_entries
          (id, user_id, entry_type, amount_cents, balance_after_cents,
           reference_type, reference_id, idempotency_key, actor_id, note, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
      )
      .bind(
        entryId,
        params.userId,
        params.entryType,
        params.amountCents,
        updatedWallet.balanceCents,
        params.referenceType,
        params.referenceId,
        params.idempotencyKey,
        params.actorId,
        params.note ?? null,
        now,
      )
      .run();

    return {
      replayed: false,
      wallet: updatedWallet,
      entry: {
        id: entryId,
        userId: params.userId,
        entryType: params.entryType,
        amountCents: params.amountCents,
        balanceAfterCents: updatedWallet.balanceCents,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        idempotencyKey: params.idempotencyKey,
        actorId: params.actorId,
        note: params.note ?? null,
        createdAt: now,
      },
    };
  }

  async listWishlist(userId: string): Promise<WishlistItemRecord[]> {
    const { results } = await this.db
      .prepare(
        `SELECT user_id, product_id, created_at
         FROM wishlists WHERE user_id = ?1 ORDER BY created_at DESC`,
      )
      .bind(userId)
      .all<{ user_id: string; product_id: string; created_at: string }>();

    return results.map((r) => ({
      userId: r.user_id,
      productId: r.product_id,
      createdAt: r.created_at,
    }));
  }

  async addWishlist(userId: string, productId: string): Promise<WishlistItemRecord> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO wishlists (user_id, product_id, created_at)
         VALUES (?1, ?2, ?3)`,
      )
      .bind(userId, productId, now)
      .run();
    return { userId, productId, createdAt: now };
  }

  async removeWishlist(userId: string, productId: string): Promise<boolean> {
    const res = await this.db
      .prepare(`DELETE FROM wishlists WHERE user_id = ?1 AND product_id = ?2`)
      .bind(userId, productId)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  async listReviewsByProduct(productId: string): Promise<ReviewRecord[]> {
    const { results } = await this.db
      .prepare(
        `SELECT r.id, r.product_id, r.user_id, COALESCE(u.username, 'Member') AS username,
                r.rating, r.comment, r.verified_purchase, r.created_at
         FROM reviews r
         LEFT JOIN users u ON u.id = r.user_id
         WHERE r.product_id = ?1
         ORDER BY r.created_at DESC`,
      )
      .bind(productId)
      .all<{
        id: string;
        product_id: string;
        user_id: string;
        username: string;
        rating: number;
        comment: string;
        verified_purchase: number;
        created_at: string;
      }>();

    return results.map((r) => ({
      id: r.id,
      productId: r.product_id,
      userId: r.user_id,
      username: r.username,
      rating: r.rating,
      comment: r.comment,
      verifiedPurchase: r.verified_purchase === 1,
      createdAt: r.created_at,
    }));
  }

  async listReviewsByUser(userId: string): Promise<ReviewRecord[]> {
    const { results } = await this.db
      .prepare(
        `SELECT r.id, r.product_id, r.user_id, COALESCE(u.username, 'Member') AS username,
                r.rating, r.comment, r.verified_purchase, r.created_at
         FROM reviews r
         LEFT JOIN users u ON u.id = r.user_id
         WHERE r.user_id = ?1
         ORDER BY r.created_at DESC`,
      )
      .bind(userId)
      .all<{
        id: string;
        product_id: string;
        user_id: string;
        username: string;
        rating: number;
        comment: string;
        verified_purchase: number;
        created_at: string;
      }>();

    return results.map((r) => ({
      id: r.id,
      productId: r.product_id,
      userId: r.user_id,
      username: r.username,
      rating: r.rating,
      comment: r.comment,
      verifiedPurchase: r.verified_purchase === 1,
      createdAt: r.created_at,
    }));
  }

  async upsertReview(params: UpsertReviewParams): Promise<ReviewRecord> {
    const id = generateId('rev');
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO reviews (id, product_id, user_id, rating, comment, verified_purchase, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT (product_id, user_id) DO UPDATE SET
           rating = excluded.rating,
           comment = excluded.comment,
           verified_purchase = MAX(reviews.verified_purchase, excluded.verified_purchase)`,
      )
      .bind(id, params.productId, params.userId, params.rating, params.comment, params.verifiedPurchase ? 1 : 0, now)
      .run();

    const row = await this.db
      .prepare(
        `SELECT id, product_id, user_id, rating, comment, verified_purchase, created_at
         FROM reviews WHERE product_id = ?1 AND user_id = ?2`,
      )
      .bind(params.productId, params.userId)
      .first<{
        id: string;
        product_id: string;
        user_id: string;
        rating: number;
        comment: string;
        verified_purchase: number;
        created_at: string;
      }>();

    return {
      id: row?.id ?? id,
      productId: params.productId,
      userId: params.userId,
      username: params.username,
      rating: row?.rating ?? params.rating,
      comment: row?.comment ?? params.comment,
      verifiedPurchase: (row?.verified_purchase ?? (params.verifiedPurchase ? 1 : 0)) === 1,
      createdAt: row?.created_at ?? now,
    };
  }

  async getOrCreateReferralSummary(userId: string): Promise<ReferralSummaryRecord> {
    const now = new Date().toISOString();
    const candidate = generateReferralCodeFromSeed(userId);
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO referral_codes (user_id, code, created_at)
         VALUES (?1, ?2, ?3)`,
      )
      .bind(userId, candidate, now)
      .run();

    const codeRow = await this.db
      .prepare(`SELECT code FROM referral_codes WHERE user_id = ?1`)
      .bind(userId)
      .first<{ code: string }>();

    const statsRow = await this.db
      .prepare(
        `SELECT COUNT(*) AS cnt, COALESCE(SUM(bonus_cents), 0) AS total
         FROM referral_redemptions WHERE referrer_user_id = ?1`,
      )
      .bind(userId)
      .first<{ cnt: number; total: number }>();

    const claimRow = await this.db
      .prepare(`SELECT code_used FROM referral_redemptions WHERE referred_user_id = ?1`)
      .bind(userId)
      .first<{ code_used: string }>();

    return {
      userId,
      code: codeRow?.code ?? candidate,
      totalReferrals: statsRow?.cnt ?? 0,
      totalEarnedCents: statsRow?.total ?? 0,
      hasClaimedReferral: Boolean(claimRow),
      claimedCode: claimRow?.code_used ?? null,
    };
  }

  async applyReferralCode(
    referredUserId: string,
    codeRaw: string,
  ): Promise<{
    summary: ReferralSummaryRecord;
    bonusCreditedCents: number;
    wallet: WalletRecord;
  }> {
    const code = normalizeReferralCode(codeRaw);
    if (!code) throw badRequest('Please enter a valid referral code.');

    const existing = await this.db
      .prepare(`SELECT id FROM referral_redemptions WHERE referred_user_id = ?1`)
      .bind(referredUserId)
      .first<{ id: string }>();
    if (existing) throw conflict('Your account has already redeemed a referral code.');

    const owner = await this.db
      .prepare(`SELECT user_id FROM referral_codes WHERE code = ?1`)
      .bind(code)
      .first<{ user_id: string }>();
    if (!owner) throw notFound('Referral code was not found.');
    if (owner.user_id === referredUserId) {
      throw badRequest('You cannot redeem your own referral code.');
    }

    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO referral_redemptions (id, referrer_user_id, referred_user_id, code_used, bonus_cents, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
      )
      .bind(generateId('rfr'), owner.user_id, referredUserId, code, REFERRAL_REWARD_CENTS, now)
      .run();

    const welcomeRes = await this.applyWalletEntry({
      userId: referredUserId,
      entryType: 'COMMISSION',
      amountCents: REFERRAL_WELCOME_BONUS_CENTS,
      referenceType: 'referral',
      referenceId: code,
      idempotencyKey: `ref_welcome_${referredUserId}`,
      actorId: referredUserId,
      note: `Welcome referral bonus (${code})`,
    });

    await this.applyWalletEntry({
      userId: owner.user_id,
      entryType: 'COMMISSION',
      amountCents: REFERRAL_REWARD_CENTS,
      referenceType: 'referral',
      referenceId: referredUserId,
      idempotencyKey: `ref_reward_${referredUserId}`,
      actorId: referredUserId,
      note: 'Referral reward from invited member',
    });

    const summary = await this.getOrCreateReferralSummary(referredUserId);
    return { summary, bonusCreditedCents: REFERRAL_WELCOME_BONUS_CENTS, wallet: welcomeRes.wallet };
  }

  private async loadTicketMessages(ticketId: string): Promise<SupportTicketMessageRecord[]> {
    const { results } = await this.db
      .prepare(
        `SELECT id, ticket_id, sender_id, sender_role, body, created_at
         FROM support_ticket_messages
         WHERE ticket_id = ?1
         ORDER BY created_at ASC`,
      )
      .bind(ticketId)
      .all<{
        id: string;
        ticket_id: string;
        sender_id: string;
        sender_role: string;
        body: string;
        created_at: string;
      }>();

    return results.map((m) => ({
      id: m.id,
      ticketId: m.ticket_id,
      senderId: m.sender_id,
      senderRole: m.sender_role,
      body: m.body,
      createdAt: m.created_at,
    }));
  }

  async listTicketsByUser(userId: string): Promise<SupportTicketRecord[]> {
    const { results } = await this.db
      .prepare(
        `SELECT id, user_id, subject, status, priority, created_at, updated_at
         FROM support_tickets WHERE user_id = ?1 ORDER BY updated_at DESC`,
      )
      .bind(userId)
      .all<{
        id: string;
        user_id: string;
        subject: string;
        status: TicketStatus;
        priority: TicketPriority;
        created_at: string;
        updated_at: string;
      }>();

    return Promise.all(
      results.map(async (t) => ({
        id: t.id,
        userId: t.user_id,
        subject: t.subject,
        status: t.status,
        priority: t.priority,
        messages: await this.loadTicketMessages(t.id),
        createdAt: t.created_at,
        updatedAt: t.updated_at,
      })),
    );
  }

  async getTicketById(ticketId: string): Promise<SupportTicketRecord | null> {
    const t = await this.db
      .prepare(
        `SELECT id, user_id, subject, status, priority, created_at, updated_at
         FROM support_tickets WHERE id = ?1`,
      )
      .bind(ticketId)
      .first<{
        id: string;
        user_id: string;
        subject: string;
        status: TicketStatus;
        priority: TicketPriority;
        created_at: string;
        updated_at: string;
      }>();

    if (!t) return null;
    return {
      id: t.id,
      userId: t.user_id,
      subject: t.subject,
      status: t.status,
      priority: t.priority,
      messages: await this.loadTicketMessages(t.id),
      createdAt: t.created_at,
      updatedAt: t.updated_at,
    };
  }

  async createTicket(params: CreateTicketParams): Promise<SupportTicketRecord> {
    const now = new Date().toISOString();
    const ticketId = generateId('tkt');
    const msgId = generateId('tmsg');

    await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO support_tickets (id, user_id, subject, status, priority, created_at, updated_at)
           VALUES (?1, ?2, ?3, 'OPEN', ?4, ?5, ?5)`,
        )
        .bind(ticketId, params.userId, params.subject, params.priority, now),
      this.db
        .prepare(
          `INSERT INTO support_ticket_messages (id, ticket_id, sender_id, sender_role, body, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
        )
        .bind(msgId, ticketId, params.userId, params.senderRole, params.message, now),
    ]);

    return {
      id: ticketId,
      userId: params.userId,
      subject: params.subject,
      status: 'OPEN',
      priority: params.priority,
      messages: [
        {
          id: msgId,
          ticketId,
          senderId: params.userId,
          senderRole: params.senderRole,
          body: params.message,
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
  }

  async addTicketMessage(params: AddTicketMessageParams): Promise<SupportTicketRecord> {
    const ticket = await this.getTicketById(params.ticketId);
    if (!ticket) throw notFound('Support ticket not found');
    if (ticket.userId !== params.senderId && !params.isStaff) {
      throw forbidden('You do not have access to this support ticket');
    }

    const now = new Date().toISOString();
    const nextStatus: TicketStatus =
      params.isStaff && ticket.status === 'OPEN' ? 'IN_PROGRESS' : ticket.status;

    await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO support_ticket_messages (id, ticket_id, sender_id, sender_role, body, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
        )
        .bind(generateId('tmsg'), ticket.id, params.senderId, params.senderRole, params.body, now),
      this.db
        .prepare(`UPDATE support_tickets SET status = ?1, updated_at = ?2 WHERE id = ?3`)
        .bind(nextStatus, now, ticket.id),
    ]);

    return (await this.getTicketById(ticket.id))!;
  }

  async listAllTickets(limit = 100): Promise<SupportTicketRecord[]> {
    const safeLimit = Math.max(1, Math.min(200, limit));
    const { results } = await this.db
      .prepare(`SELECT id FROM support_tickets ORDER BY updated_at DESC LIMIT ?1`)
      .bind(safeLimit)
      .all<{ id: string }>();
    const out: SupportTicketRecord[] = [];
    for (const row of results) {
      const t = await this.getTicketById(String(row.id));
      if (t) out.push(t);
    }
    return out;
  }

  async updateTicketStatus(ticketId: string, status: TicketStatus): Promise<SupportTicketRecord> {
    const existing = await this.getTicketById(ticketId);
    if (!existing) throw notFound('Support ticket not found');
    await this.db
      .prepare(`UPDATE support_tickets SET status = ?1, updated_at = ?2 WHERE id = ?3`)
      .bind(status, new Date().toISOString(), ticketId)
      .run();
    return (await this.getTicketById(ticketId))!;
  }
}
