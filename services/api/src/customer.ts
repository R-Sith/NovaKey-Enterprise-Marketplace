/**
 * Pure Web-Standard domain types and validators for Customer Dashboard & Wallet (Stage 7).
 * Covers double-entry wallet ledger, wishlists, verified reviews, referrals, and support tickets.
 */

import { validationError } from './errors';

export type WalletEntryType =
  | 'DEPOSIT'
  | 'PURCHASE'
  | 'REFUND_CREDIT'
  | 'ADMIN_ADJUST'
  | 'COMMISSION';

export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
export type TicketPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';

export const REFERRAL_WELCOME_BONUS_CENTS = 200; // $2.00 welcome credit
export const REFERRAL_REWARD_CENTS = 200; // $2.00 referrer reward
export const MAX_SANDBOX_TOPUP_CENTS = 100_000; // $1,000 max per sandbox top-up
export const MIN_SANDBOX_TOPUP_CENTS = 100; // $1.00 min per sandbox top-up

export interface WalletRecord {
  userId: string;
  currency: string;
  balanceCents: number;
  updatedAt: string;
}

export interface WalletLedgerEntry {
  id: string;
  userId: string;
  entryType: WalletEntryType;
  amountCents: number; // positive credit, negative debit
  balanceAfterCents: number;
  referenceType: string;
  referenceId: string;
  idempotencyKey: string;
  actorId: string | null;
  note: string | null;
  createdAt: string;
}

export interface WishlistItemRecord {
  userId: string;
  productId: string;
  createdAt: string;
}

export interface ReviewRecord {
  id: string;
  productId: string;
  userId: string;
  username: string;
  rating: number;
  comment: string;
  verifiedPurchase: boolean;
  createdAt: string;
}

export interface SupportTicketMessageRecord {
  id: string;
  ticketId: string;
  senderId: string;
  senderRole: string;
  body: string;
  createdAt: string;
}

export interface SupportTicketRecord {
  id: string;
  userId: string;
  subject: string;
  status: TicketStatus;
  priority: TicketPriority;
  messages: SupportTicketMessageRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface ReferralSummaryRecord {
  userId: string;
  code: string;
  totalReferrals: number;
  totalEarnedCents: number;
  hasClaimedReferral: boolean;
  claimedCode: string | null;
}

export function validateSandboxTopupCents(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isInteger(raw)) {
    throw validationError('Invalid top-up amount', {
      amountCents: 'Amount must be an integer number of cents.',
    });
  }
  if (raw < MIN_SANDBOX_TOPUP_CENTS || raw > MAX_SANDBOX_TOPUP_CENTS) {
    throw validationError('Top-up amount out of range', {
      amountCents: 'Sandbox top-up must be between $1.00 and $1,000.00.',
    });
  }
  return raw;
}

export function validateReviewInput(raw: Record<string, unknown>): {
  productId: string;
  rating: number;
  comment: string;
} {
  const productId = typeof raw.productId === 'string' ? raw.productId.trim() : '';
  const rating = raw.rating;
  const comment = typeof raw.comment === 'string' ? raw.comment.trim() : '';

  const fields: Record<string, string> = {};
  if (!productId || productId.length > 120) {
    fields.productId = 'Valid productId is required.';
  }
  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    fields.rating = 'Rating must be a whole number between 1 and 5.';
  }
  if (comment.length < 3 || comment.length > 1000) {
    fields.comment = 'Review comment must be between 3 and 1,000 characters.';
  }

  if (Object.keys(fields).length > 0) {
    throw validationError('Invalid review submission', fields);
  }

  return { productId, rating: rating as number, comment };
}

export function parseTicketPriority(raw: unknown): TicketPriority | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  if (upper === 'LOW' || upper === 'NORMAL' || upper === 'HIGH' || upper === 'URGENT') {
    return upper;
  }
  return null;
}

export function validateCreateTicketInput(raw: Record<string, unknown>): {
  subject: string;
  priority: TicketPriority;
  message: string;
} {
  const subject = typeof raw.subject === 'string' ? raw.subject.trim() : '';
  const message = typeof raw.message === 'string' ? raw.message.trim() : '';
  const priorityRaw = raw.priority === undefined ? 'NORMAL' : raw.priority;
  const priority = parseTicketPriority(priorityRaw);

  const fields: Record<string, string> = {};
  if (subject.length < 3 || subject.length > 140) {
    fields.subject = 'Subject must be between 3 and 140 characters.';
  }
  if (!priority) {
    fields.priority = 'Priority must be LOW, NORMAL, HIGH, or URGENT.';
  }
  if (message.length < 5 || message.length > 2000) {
    fields.message = 'Message must be between 5 and 2,000 characters.';
  }

  if (Object.keys(fields).length > 0) {
    throw validationError('Invalid support ticket', fields);
  }

  return { subject, priority: priority!, message };
}

export function validateTicketMessageInput(raw: Record<string, unknown>): string {
  const body = typeof raw.body === 'string' ? raw.body.trim() : '';
  if (body.length < 2 || body.length > 2000) {
    throw validationError('Invalid reply message', {
      body: 'Reply must be between 2 and 2,000 characters.',
    });
  }
  return body;
}

export function normalizeReferralCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

export function generateReferralCodeFromSeed(userId: string): string {
  const clean = userId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const suffix = clean.slice(-8).padStart(8, 'K');
  return `NKREF-${suffix}`;
}

export function computeAverageRating(reviews: readonly Pick<ReviewRecord, 'rating'>[]): {
  average: number;
  count: number;
} {
  if (reviews.length === 0) return { average: 0, count: 0 };
  const sum = reviews.reduce((acc, r) => acc + r.rating, 0);
  return {
    average: Math.round((sum / reviews.length) * 10) / 10,
    count: reviews.length,
  };
}
