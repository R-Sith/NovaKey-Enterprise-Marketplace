/**
 * Runtime-portable Order, Coupon, Payment Transaction, and Webhook Idempotency repository.
 * Supports both Cloudflare D1 (parameterized SQL + atomic db.batch()) and local Memory preview.
 */

import { generateId } from '../crypto';
import { AppError, conflict, forbidden, notFound } from '../errors';
import {
  generateOrderNumber,
  type CouponRecord,
  type OrderItemRecord,
  type OrderRecord,
  type PaymentProvider,
  type PaymentStatus,
  type PaymentTransactionRecord,
} from '../orders';
import type { D1DatabaseLike, OrderStatus } from '../types';

export interface CreateOrderParams {
  userId: string;
  currency: string;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  couponId: string | null;
  items: Array<{
    productId: string;
    productTitle?: string;
    quantity: number;
    unitPriceCents: number;
    assignedCodeIds: string[];
  }>;
}

export interface RecordPaymentParams {
  orderId: string;
  provider: PaymentProvider;
  providerTxId: string | null;
  amountCents: number;
  currency: string;
  status: PaymentStatus;
  verifiedServerSideAt: string | null;
  webhookEventId: string | null;
}

export interface RecordWebhookEventParams {
  provider: string;
  externalEventId: string;
  signatureValid: boolean;
  payloadHash: string;
}

export interface WebhookEventResult {
  id: string;
  alreadyProcessed: boolean;
}

export interface OrderRepository {
  getCouponByCode(code: string): Promise<CouponRecord | null>;
  incrementCouponUsage(couponId: string): Promise<void>;
  createOrderWithItems(params: CreateOrderParams): Promise<OrderRecord>;
  getOrderById(orderId: string): Promise<OrderRecord | null>;
  listOrdersByUser(userId: string, limit?: number): Promise<OrderRecord[]>;
  listAllOrders(limit?: number): Promise<OrderRecord[]>;
  updateOrderStatus(orderId: string, status: OrderStatus): Promise<void>;
  setOrderWalletApplied(orderId: string, amountCents: number): Promise<void>;
  recordPaymentTransaction(params: RecordPaymentParams): Promise<PaymentTransactionRecord>;
  listPaymentsByOrder(orderId: string): Promise<PaymentTransactionRecord[]>;
  recordWebhookEvent(params: RecordWebhookEventParams): Promise<WebhookEventResult>;
  markWebhookProcessed(webhookEventId: string): Promise<void>;
  markCodesSoldAndDeliverOrder(
    orderId: string,
    userId: string,
    paymentId: string,
  ): Promise<{ deliveredCodeIds: string[]; status: OrderStatus }>;
  cancelPendingOrder(orderId: string, userId: string): Promise<{ releasedCodeIds: string[]; order: OrderRecord }>;
}

/**
 * Callback interface so MemoryOrderRepository can atomically flip reserved codes
 * in the shared MemoryMarketplaceRepository without circular dependencies.
 */
export interface MemoryCodeStateBridge {
  markCodesSold(codeIds: string[], userId: string, orderId: string, nowIso: string): Promise<boolean>;
  releaseCodesByIds(codeIds: string[], orderId: string, nowIso: string): Promise<number>;
}

export class MemoryOrderRepository implements OrderRepository {
  private readonly coupons = new Map<string, CouponRecord>();
  private readonly orders = new Map<string, OrderRecord>();
  private readonly payments = new Map<string, PaymentTransactionRecord>();
  private readonly webhookEvents = new Map<
    string,
    { id: string; provider: string; externalEventId: string; signatureValid: boolean; processedAt: string | null }
  >();
  private readonly txIdIndex = new Set<string>();

  constructor(private readonly codeBridge: MemoryCodeStateBridge, seedDefaultCoupons = true) {
    if (seedDefaultCoupons) {
      const defaults: CouponRecord[] = [
        {
          id: 'cpn_welcome10',
          code: 'WELCOME10',
          discountType: 'PERCENT_BPS',
          discountValue: 1000, // 10%
          minOrderCents: 1000, // $10
          maxUses: 1000,
          usedCount: 0,
          expiresAt: null,
          isActive: true,
        },
        {
          id: 'cpn_save5',
          code: 'SAVE5',
          discountType: 'FIXED_CENTS',
          discountValue: 500, // $5
          minOrderCents: 2500, // $25
          maxUses: 500,
          usedCount: 0,
          expiresAt: null,
          isActive: true,
        },
      ];
      for (const coupon of defaults) {
        this.coupons.set(coupon.code, coupon);
      }
    }
  }

  async getCouponByCode(code: string): Promise<CouponRecord | null> {
    const found = this.coupons.get(code.trim().toUpperCase());
    return found ? { ...found } : null;
  }

  async incrementCouponUsage(couponId: string): Promise<void> {
    for (const coupon of this.coupons.values()) {
      if (coupon.id === couponId) {
        coupon.usedCount += 1;
        return;
      }
    }
  }

  async createOrderWithItems(params: CreateOrderParams): Promise<OrderRecord> {
    const orderId = generateId('ord');
    const now = new Date().toISOString();
    const items: OrderItemRecord[] = params.items.map((item) => ({
      id: generateId('oi'),
      orderId,
      productId: item.productId,
      productTitle: item.productTitle,
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents,
      assignedCodeIds: [...item.assignedCodeIds],
    }));

    const order: OrderRecord = {
      id: orderId,
      orderNumber: generateOrderNumber(),
      userId: params.userId,
      currency: params.currency,
      subtotalCents: params.subtotalCents,
      discountCents: params.discountCents,
      walletAppliedCents: 0,
      totalCents: params.totalCents,
      couponId: params.couponId,
      status: 'PENDING_PAYMENT',
      items,
      createdAt: now,
      updatedAt: now,
    };
    this.orders.set(orderId, order);
    return structuredClone(order);
  }

  async getOrderById(orderId: string): Promise<OrderRecord | null> {
    const order = this.orders.get(orderId);
    return order ? structuredClone(order) : null;
  }

  async listOrdersByUser(userId: string, limit = 50): Promise<OrderRecord[]> {
    return Array.from(this.orders.values())
      .filter((o) => o.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, Math.max(1, Math.min(200, limit)))
      .map((o) => structuredClone(o));
  }

  async listAllOrders(limit = 50): Promise<OrderRecord[]> {
    return Array.from(this.orders.values())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, Math.max(1, Math.min(200, limit)))
      .map((o) => structuredClone(o));
  }

  async updateOrderStatus(orderId: string, status: OrderStatus): Promise<void> {
    const order = this.orders.get(orderId);
    if (!order) throw notFound('Order not found');
    order.status = status;
    order.updatedAt = new Date().toISOString();
  }

  async setOrderWalletApplied(orderId: string, amountCents: number): Promise<void> {
    const order = this.orders.get(orderId);
    if (!order) throw notFound('Order not found');
    order.walletAppliedCents = Math.max(0, Math.round(amountCents));
    order.updatedAt = new Date().toISOString();
  }

  async recordPaymentTransaction(params: RecordPaymentParams): Promise<PaymentTransactionRecord> {
    if (params.providerTxId && this.txIdIndex.has(params.providerTxId)) {
      throw conflict('Payment transaction ID already recorded');
    }
    if (params.providerTxId) {
      this.txIdIndex.add(params.providerTxId);
    }
    const now = new Date().toISOString();
    const record: PaymentTransactionRecord = {
      id: generateId('pay'),
      orderId: params.orderId,
      provider: params.provider,
      providerTxId: params.providerTxId,
      amountCents: params.amountCents,
      currency: params.currency,
      status: params.status,
      verifiedServerSideAt: params.verifiedServerSideAt,
      webhookEventId: params.webhookEventId,
      createdAt: now,
      updatedAt: now,
    };
    this.payments.set(record.id, record);
    return { ...record };
  }

  async listPaymentsByOrder(orderId: string): Promise<PaymentTransactionRecord[]> {
    return Array.from(this.payments.values())
      .filter((p) => p.orderId === orderId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((p) => ({ ...p }));
  }

  async recordWebhookEvent(params: RecordWebhookEventParams): Promise<WebhookEventResult> {
    const key = `${params.provider}:${params.externalEventId}`;
    const existing = this.webhookEvents.get(key);
    if (existing) {
      return { id: existing.id, alreadyProcessed: existing.processedAt !== null };
    }
    const id = generateId('whe');
    this.webhookEvents.set(key, {
      id,
      provider: params.provider,
      externalEventId: params.externalEventId,
      signatureValid: params.signatureValid,
      processedAt: null,
    });
    return { id, alreadyProcessed: false };
  }

  async markWebhookProcessed(webhookEventId: string): Promise<void> {
    for (const evt of this.webhookEvents.values()) {
      if (evt.id === webhookEventId) {
        evt.processedAt = new Date().toISOString();
        return;
      }
    }
  }

  async markCodesSoldAndDeliverOrder(
    orderId: string,
    userId: string,
    _paymentId: string,
  ): Promise<{ deliveredCodeIds: string[]; status: OrderStatus }> {
    const order = this.orders.get(orderId);
    if (!order) throw notFound('Order not found');
    if (order.status === 'DELIVERED') {
      const existingIds = order.items.flatMap((i) => i.assignedCodeIds);
      return { deliveredCodeIds: existingIds, status: 'DELIVERED' };
    }
    if (order.status !== 'PENDING_PAYMENT' && order.status !== 'PAID' && order.status !== 'FULFILLING') {
      throw conflict(`Order cannot be fulfilled from status ${order.status}`);
    }

    const codeIds = order.items.flatMap((i) => i.assignedCodeIds);
    const now = new Date().toISOString();
    const ok = await this.codeBridge.markCodesSold(codeIds, userId, orderId, now);
    if (!ok) {
      order.status = 'FAILED_DELIVERY';
      order.updatedAt = now;
      throw new AppError(409, 'DELIVERY_CONFLICT', 'Reserved codes are no longer available for fulfillment');
    }

    order.status = 'DELIVERED';
    order.updatedAt = now;
    if (order.couponId) {
      await this.incrementCouponUsage(order.couponId);
    }
    return { deliveredCodeIds: codeIds, status: 'DELIVERED' };
  }

  async cancelPendingOrder(
    orderId: string,
    userId: string,
  ): Promise<{ releasedCodeIds: string[]; order: OrderRecord }> {
    const order = this.orders.get(orderId);
    if (!order) throw notFound('Order not found');
    if (order.userId !== userId) throw forbidden('You do not own this order');
    if (order.status !== 'PENDING_PAYMENT') {
      throw conflict(`Only PENDING_PAYMENT orders can be cancelled (current: ${order.status})`);
    }
    const codeIds = order.items.flatMap((i) => i.assignedCodeIds);
    const now = new Date().toISOString();
    await this.codeBridge.releaseCodesByIds(codeIds, orderId, now);
    order.status = 'CANCELLED';
    order.updatedAt = now;
    return { releasedCodeIds: codeIds, order: structuredClone(order) };
  }
}

export class D1OrderRepository implements OrderRepository {
  constructor(private readonly db: D1DatabaseLike) {}

  async getCouponByCode(code: string): Promise<CouponRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT id, code, discount_type, discount_value, min_order_cents, max_uses,
                used_count, expires_at, is_active
         FROM coupons WHERE code = ?1`,
      )
      .bind(code.trim().toUpperCase())
      .first<{
        id: string;
        code: string;
        discount_type: 'PERCENT_BPS' | 'FIXED_CENTS';
        discount_value: number;
        min_order_cents: number;
        max_uses: number | null;
        used_count: number;
        expires_at: string | null;
        is_active: number;
      }>();
    if (!row) return null;
    return {
      id: row.id,
      code: row.code,
      discountType: row.discount_type,
      discountValue: Number(row.discount_value),
      minOrderCents: Number(row.min_order_cents),
      maxUses: row.max_uses === null ? null : Number(row.max_uses),
      usedCount: Number(row.used_count),
      expiresAt: row.expires_at,
      isActive: row.is_active === 1,
    };
  }

  async incrementCouponUsage(couponId: string): Promise<void> {
    await this.db
      .prepare('UPDATE coupons SET used_count = used_count + 1 WHERE id = ?1')
      .bind(couponId)
      .run();
  }

  async createOrderWithItems(params: CreateOrderParams): Promise<OrderRecord> {
    const orderId = generateId('ord');
    const orderNumber = generateOrderNumber();
    const now = new Date().toISOString();

    const statements = [
      this.db
        .prepare(
          `INSERT INTO orders (
            id, order_number, user_id, currency, subtotal_cents, discount_cents,
            wallet_applied_cents, total_cents, coupon_id, status, created_at, updated_at
          ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8, 'PENDING_PAYMENT', ?9, ?9)`,
        )
        .bind(
          orderId,
          orderNumber,
          params.userId,
          params.currency,
          params.subtotalCents,
          params.discountCents,
          params.totalCents,
          params.couponId,
          now,
        ),
    ];

    for (const item of params.items) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO order_items (
              id, order_id, product_id, quantity, unit_price_cents, assigned_code_ids_json
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
          )
          .bind(
            generateId('oi'),
            orderId,
            item.productId,
            item.quantity,
            item.unitPriceCents,
            JSON.stringify(item.assignedCodeIds),
          ),
      );
    }

    await this.db.batch(statements);
    const created = await this.getOrderById(orderId);
    if (!created) throw new AppError(500, 'INTERNAL_ERROR', 'Failed to read created order');
    return created;
  }

  private async loadItems(orderId: string): Promise<OrderItemRecord[]> {
    const { results } = await this.db
      .prepare(
        `SELECT oi.id, oi.order_id, oi.product_id, p.title AS product_title,
                oi.quantity, oi.unit_price_cents, oi.assigned_code_ids_json
         FROM order_items oi
         LEFT JOIN products p ON p.id = oi.product_id
         WHERE oi.order_id = ?1`,
      )
      .bind(orderId)
      .all<{
        id: string;
        order_id: string;
        product_id: string;
        product_title: string | null;
        quantity: number;
        unit_price_cents: number;
        assigned_code_ids_json: string;
      }>();

    return results.map((row) => {
      let assignedCodeIds: string[] = [];
      try {
        const parsed: unknown = JSON.parse(row.assigned_code_ids_json);
        if (Array.isArray(parsed)) {
          assignedCodeIds = parsed.filter((v): v is string => typeof v === 'string');
        }
      } catch {
        assignedCodeIds = [];
      }
      return {
        id: row.id,
        orderId: row.order_id,
        productId: row.product_id,
        productTitle: row.product_title ?? undefined,
        quantity: Number(row.quantity),
        unitPriceCents: Number(row.unit_price_cents),
        assignedCodeIds,
      };
    });
  }

  async getOrderById(orderId: string): Promise<OrderRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT id, order_number, user_id, currency, subtotal_cents, discount_cents,
                wallet_applied_cents, total_cents, coupon_id, status, created_at, updated_at
         FROM orders WHERE id = ?1`,
      )
      .bind(orderId)
      .first<{
        id: string;
        order_number: string;
        user_id: string;
        currency: string;
        subtotal_cents: number;
        discount_cents: number;
        wallet_applied_cents: number;
        total_cents: number;
        coupon_id: string | null;
        status: OrderStatus;
        created_at: string;
        updated_at: string;
      }>();
    if (!row) return null;
    const items = await this.loadItems(row.id);
    return {
      id: row.id,
      orderNumber: row.order_number,
      userId: row.user_id,
      currency: row.currency,
      subtotalCents: Number(row.subtotal_cents),
      discountCents: Number(row.discount_cents),
      walletAppliedCents: Number(row.wallet_applied_cents),
      totalCents: Number(row.total_cents),
      couponId: row.coupon_id,
      status: row.status,
      items,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async listOrdersByUser(userId: string, limit = 50): Promise<OrderRecord[]> {
    const safeLimit = Math.max(1, Math.min(200, limit));
    const { results } = await this.db
      .prepare(
        `SELECT id FROM orders WHERE user_id = ?1 ORDER BY created_at DESC LIMIT ?2`,
      )
      .bind(userId, safeLimit)
      .all<{ id: string }>();
    const orders: OrderRecord[] = [];
    for (const r of results) {
      const full = await this.getOrderById(r.id);
      if (full) orders.push(full);
    }
    return orders;
  }

  async listAllOrders(limit = 50): Promise<OrderRecord[]> {
    const safeLimit = Math.max(1, Math.min(200, limit));
    const { results } = await this.db
      .prepare('SELECT id FROM orders ORDER BY created_at DESC LIMIT ?1')
      .bind(safeLimit)
      .all<{ id: string }>();
    const orders: OrderRecord[] = [];
    for (const r of results) {
      const full = await this.getOrderById(r.id);
      if (full) orders.push(full);
    }
    return orders;
  }

  async updateOrderStatus(orderId: string, status: OrderStatus): Promise<void> {
    await this.db
      .prepare('UPDATE orders SET status = ?1, updated_at = ?2 WHERE id = ?3')
      .bind(status, new Date().toISOString(), orderId)
      .run();
  }

  async recordPaymentTransaction(params: RecordPaymentParams): Promise<PaymentTransactionRecord> {
    const id = generateId('pay');
    const now = new Date().toISOString();
    try {
      await this.db
        .prepare(
          `INSERT INTO payment_transactions (
            id, order_id, provider, provider_tx_id, amount_cents, currency, status,
            verified_server_side_at, webhook_event_id, created_at, updated_at
          ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)`,
        )
        .bind(
          id,
          params.orderId,
          params.provider,
          params.providerTxId,
          params.amountCents,
          params.currency,
          params.status,
          params.verifiedServerSideAt,
          params.webhookEventId,
          now,
        )
        .run();
    } catch (error) {
      if (String(error).includes('UNIQUE constraint')) {
        throw conflict('Payment transaction ID already recorded');
      }
      throw error;
    }

    return {
      id,
      orderId: params.orderId,
      provider: params.provider,
      providerTxId: params.providerTxId,
      amountCents: params.amountCents,
      currency: params.currency,
      status: params.status,
      verifiedServerSideAt: params.verifiedServerSideAt,
      webhookEventId: params.webhookEventId,
      createdAt: now,
      updatedAt: now,
    };
  }

  async listPaymentsByOrder(orderId: string): Promise<PaymentTransactionRecord[]> {
    const { results } = await this.db
      .prepare(
        `SELECT id, order_id, provider, provider_tx_id, amount_cents, currency, status,
                verified_server_side_at, webhook_event_id, created_at, updated_at
         FROM payment_transactions WHERE order_id = ?1 ORDER BY created_at DESC`,
      )
      .bind(orderId)
      .all<{
        id: string;
        order_id: string;
        provider: PaymentProvider;
        provider_tx_id: string | null;
        amount_cents: number;
        currency: string;
        status: PaymentStatus;
        verified_server_side_at: string | null;
        webhook_event_id: string | null;
        created_at: string;
        updated_at: string;
      }>();

    return results.map((row) => ({
      id: row.id,
      orderId: row.order_id,
      provider: row.provider,
      providerTxId: row.provider_tx_id,
      amountCents: Number(row.amount_cents),
      currency: row.currency,
      status: row.status,
      verifiedServerSideAt: row.verified_server_side_at,
      webhookEventId: row.webhook_event_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  async recordWebhookEvent(params: RecordWebhookEventParams): Promise<WebhookEventResult> {
    const existing = await this.db
      .prepare(
        `SELECT id, processed_at FROM payment_webhook_events
         WHERE provider = ?1 AND external_event_id = ?2`,
      )
      .bind(params.provider, params.externalEventId)
      .first<{ id: string; processed_at: string | null }>();

    if (existing) {
      return { id: existing.id, alreadyProcessed: existing.processed_at !== null };
    }

    const id = generateId('whe');
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO payment_webhook_events (
          id, provider, external_event_id, signature_valid, payload_hash, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
      )
      .bind(id, params.provider, params.externalEventId, params.signatureValid ? 1 : 0, params.payloadHash, now)
      .run();

    return { id, alreadyProcessed: false };
  }

  async markWebhookProcessed(webhookEventId: string): Promise<void> {
    await this.db
      .prepare('UPDATE payment_webhook_events SET processed_at = ?1 WHERE id = ?2')
      .bind(new Date().toISOString(), webhookEventId)
      .run();
  }

  async setOrderWalletApplied(orderId: string, amountCents: number): Promise<void> {
    await this.db
      .prepare('UPDATE orders SET wallet_applied_cents = ?1, updated_at = ?2 WHERE id = ?3')
      .bind(Math.max(0, Math.round(amountCents)), new Date().toISOString(), orderId)
      .run();
  }

  async markCodesSoldAndDeliverOrder(
    orderId: string,
    userId: string,
    _paymentId: string,
  ): Promise<{ deliveredCodeIds: string[]; status: OrderStatus }> {
    const order = await this.getOrderById(orderId);
    if (!order) throw notFound('Order not found');
    if (order.status === 'DELIVERED') {
      return { deliveredCodeIds: order.items.flatMap((i) => i.assignedCodeIds), status: 'DELIVERED' };
    }
    if (order.status !== 'PENDING_PAYMENT' && order.status !== 'PAID' && order.status !== 'FULFILLING') {
      throw conflict(`Order cannot be fulfilled from status ${order.status}`);
    }

    const codeIds = order.items.flatMap((i) => i.assignedCodeIds);
    const now = new Date().toISOString();
    const results = await this.db.batch(
      codeIds.map((codeId) =>
        this.db
          .prepare(
            `UPDATE digital_codes
             SET status = 'SOLD', sold_to_user_id = ?1, delivered_at = ?2,
                 reserved_by_order_id = NULL, reserved_until = NULL, updated_at = ?2
             WHERE id = ?3 AND status = 'RESERVED' AND reserved_by_order_id = ?4`,
          )
          .bind(userId, now, codeId, orderId),
      ),
    );
    const claimed = results.reduce((sum, r) => sum + (r.meta?.changes ?? 0), 0);
    if (claimed !== codeIds.length) {
      await this.updateOrderStatus(orderId, 'FAILED_DELIVERY');
      throw new AppError(409, 'DELIVERY_CONFLICT', 'Reserved codes are no longer available for fulfillment');
    }

    await this.updateOrderStatus(orderId, 'DELIVERED');
    if (order.couponId) {
      await this.incrementCouponUsage(order.couponId);
    }
    return { deliveredCodeIds: codeIds, status: 'DELIVERED' };
  }

  async cancelPendingOrder(
    orderId: string,
    userId: string,
  ): Promise<{ releasedCodeIds: string[]; order: OrderRecord }> {
    const order = await this.getOrderById(orderId);
    if (!order) throw notFound('Order not found');
    if (order.userId !== userId) throw forbidden('You do not own this order');
    if (order.status !== 'PENDING_PAYMENT') {
      throw conflict(`Only PENDING_PAYMENT orders can be cancelled (current: ${order.status})`);
    }
    const codeIds = order.items.flatMap((i) => i.assignedCodeIds);
    const touchedProducts = new Set(order.items.map((i) => i.productId));
    const now = new Date().toISOString();

    const statements = codeIds.map((codeId) =>
      this.db
        .prepare(
          `UPDATE digital_codes
           SET status = 'AVAILABLE', reserved_by_order_id = NULL, reserved_until = NULL, updated_at = ?1
           WHERE id = ?2 AND status = 'RESERVED' AND reserved_by_order_id = ?3`,
        )
        .bind(now, codeId, orderId),
    );
    for (const productId of touchedProducts) {
      statements.push(
        this.db
          .prepare(
            `UPDATE products
             SET stock_available = (SELECT COUNT(*) FROM digital_codes WHERE product_id = ?1 AND status = 'AVAILABLE'),
                 updated_at = ?2
             WHERE id = ?1`,
          )
          .bind(productId, now),
      );
    }
    statements.push(
      this.db
        .prepare(`UPDATE orders SET status = 'CANCELLED', updated_at = ?1 WHERE id = ?2`)
        .bind(now, orderId),
    );
    await this.db.batch(statements);

    const updated = await this.getOrderById(orderId);
    if (!updated) throw new AppError(500, 'INTERNAL_ERROR', 'Failed to read cancelled order');
    return { releasedCodeIds: codeIds, order: updated };
  }
}
