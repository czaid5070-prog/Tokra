// Cohesive Refunds & Returns Route Handler (Khata-integrated, zero sales corruption)
import type { AuthTokenPayload, D1DatabaseLike, D1PreparedStatementLike } from '../../apiHandler';
import type { PaymentChannel, RefundMode, RefundRecord } from '../../types';
import { getTodayDateKey, normalizeCustomerKhataKey, normalizePakistaniPhone } from '../../utils/calculations';
import { recordAuditLog } from '../audit';

export interface RefundRouteDeps {
  db: D1DatabaseLike;
  user: AuthTokenPayload;
  readJsonBody: <T>(request: Request, maxBytes?: number) => Promise<T | null>;
  jsonResponse: (data: unknown, status?: number) => Response;
  errorResponse: (message: string, status?: number) => Response;
  isValidDateKey: (dk: string) => boolean;
  buildUpsertCashbookStmt: (
    db: D1DatabaseLike,
    entry: {
      refId: string;
      dateKey: string;
      direction: 'in' | 'out';
      amount: number;
      paymentMode: PaymentChannel;
      category: string;
      sourceType: string;
      sourceId: string;
      partyName?: string;
      note?: string;
      receiptImage?: string;
    }
  ) => D1PreparedStatementLike;
  buildDeleteCashbookStmt: (db: D1DatabaseLike, refId: string) => D1PreparedStatementLike;
  sanitizePlainText: (val: unknown, maxLen: number) => string;
  adminJsonMaxBytes: number;
  onWalletMutated?: () => void;
}

function mapRefundRow(row: Record<string, unknown>): RefundRecord {
  const modeRaw = String(row.refund_mode ?? 'cash');
  const refundMode: RefundMode =
    modeRaw === 'bank' || modeRaw === 'customer_credit' ? modeRaw : 'cash';
  return {
    id: String(row.id ?? ''),
    orderId: String(row.order_id ?? ''),
    orderNumber: String(row.order_number ?? ''),
    customerName: String(row.customer_name ?? ''),
    customerPhone: String(row.customer_phone ?? ''),
    amount: Number(row.amount ?? 0),
    refundMode,
    reason: String(row.reason ?? ''),
    dateKey: String(row.date_key ?? ''),
    createdAt: String(row.created_at ?? ''),
  };
}

export async function handleAdminRefundRoutes(
  path: string,
  method: string,
  request: Request,
  deps: RefundRouteDeps
): Promise<Response | null> {
  const {
    db,
    user,
    readJsonBody,
    jsonResponse,
    errorResponse,
    isValidDateKey,
    buildUpsertCashbookStmt,
    buildDeleteCashbookStmt,
    sanitizePlainText,
    adminJsonMaxBytes,
    onWalletMutated,
  } = deps;

  if (path === '/api/admin/refunds' && method === 'GET') {
    const res = await db
      .prepare('SELECT * FROM refunds ORDER BY date_key DESC, created_at DESC LIMIT 200')
      .all();
    return jsonResponse({ refunds: (res.results ?? []).map(mapRefundRow) });
  }

  if (path === '/api/admin/refunds' && method === 'POST') {
    const body = await readJsonBody<{
      orderId?: string;
      orderNumber?: string;
      customerName?: string;
      customerPhone?: string;
      amount?: number;
      refundMode?: RefundMode;
      reason?: string;
      dateKey?: string;
    }>(request, adminJsonMaxBytes);

    const amount = Math.round(Number(body?.amount ?? 0));
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
      return errorResponse('Valid positive refund amount is required.', 400);
    }

    const refundMode: RefundMode =
      body?.refundMode === 'bank' || body?.refundMode === 'customer_credit'
        ? body.refundMode
        : 'cash';

    const dateKey =
      typeof body?.dateKey === 'string' && isValidDateKey(body.dateKey.trim())
        ? body.dateKey.trim()
        : getTodayDateKey();

    let orderId = sanitizePlainText(body?.orderId ?? '', 80);
    let orderNumber = sanitizePlainText(body?.orderNumber ?? '', 60);
    let customerName = sanitizePlainText(body?.customerName ?? '', 100);
    let customerPhone = normalizePakistaniPhone(sanitizePlainText(body?.customerPhone ?? '', 32)) || sanitizePlainText(body?.customerPhone ?? '', 32);
    const reason = sanitizePlainText(body?.reason ?? '', 300);

    // If orderId or orderNumber provided, hydrate order info safely when available
    if (orderId || orderNumber) {
      const ordRow = orderId
        ? await db
            .prepare('SELECT id, order_number, customer_name, customer_phone FROM orders WHERE id = ? LIMIT 1')
            .bind(orderId)
            .first<{ id: string; order_number: string; customer_name: string; customer_phone: string }>()
        : await db
            .prepare('SELECT id, order_number, customer_name, customer_phone FROM orders WHERE order_number = ? LIMIT 1')
            .bind(orderNumber)
            .first<{ id: string; order_number: string; customer_name: string; customer_phone: string }>();
      if (ordRow) {
        orderId = ordRow.id;
        orderNumber = ordRow.order_number;
        if (!customerName) customerName = sanitizePlainText(ordRow.customer_name, 100);
        if (!customerPhone) {
          const ordPh = sanitizePlainText(ordRow.customer_phone, 32);
          customerPhone = normalizePakistaniPhone(ordPh) || ordPh;
        }
      }
    }

    if (!customerName) {
      return errorResponse('Customer name (or valid order) is required to record a refund.', 400);
    }

    const id = `ref_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
    const stmts: D1PreparedStatementLike[] = [
      db
        .prepare(
          `INSERT INTO refunds (
             id, order_id, order_number, customer_name, customer_phone,
             amount, refund_mode, reason, date_key, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
        )
        .bind(id, orderId, orderNumber, customerName, customerPhone, amount, refundMode, reason, dateKey),
    ];

    const labelSuffix = [orderNumber ? `Order #${orderNumber}` : '', reason].filter(Boolean).join(' · ');

    if (refundMode === 'cash' || refundMode === 'bank') {
      // Deducts cleanly from Cash or Bank without corrupting sales totals
      stmts.push(
        buildUpsertCashbookStmt(db, {
          refId: `refund_${id}`,
          dateKey,
          direction: 'out',
          amount,
          paymentMode: refundMode,
          category: 'refund',
          sourceType: 'refund',
          sourceId: id,
          partyName: customerName,
          note: labelSuffix ? `Refund · ${labelSuffix}` : 'Customer Refund / Return',
        })
      );
    } else if (refundMode === 'customer_credit') {
      // Reduces open customer udhaar balance cleanly without moving physical Cash or Bank
      const targetKey = normalizeCustomerKhataKey(customerPhone, customerName);
      const phoneDigits = normalizePakistaniPhone(customerPhone).replace(/\D/g, '');
      const phoneMatchSuffix = phoneDigits.length >= 10 ? phoneDigits.slice(-10) : '';
      const openCreditsRes = await db
        .prepare(
          `SELECT id, amount_due, amount_paid, balance, customer_name, customer_phone
           FROM customer_credit
           WHERE balance > 0
             AND (
               (? != '' AND REPLACE(REPLACE(REPLACE(customer_phone, '-', ''), ' ', ''), '+', '') LIKE '%' || ?)
               OR LOWER(TRIM(customer_name)) = LOWER(TRIM(?))
             )
           ORDER BY date_key ASC, updated_at ASC`
        )
        .bind(phoneMatchSuffix, phoneMatchSuffix, customerName)
        .all<{
          id: string;
          amount_due: number;
          amount_paid: number;
          balance: number;
          customer_name: string;
          customer_phone: string;
        }>();

      let remaining = amount;
      let idx = 0;
      const creditPaymentsToInsert: Array<{ creditId: string; applied: number; suffix: string }> = [];
      for (const row of openCreditsRes.results ?? []) {
        if (remaining <= 0) break;
        const rowKey = normalizeCustomerKhataKey(String(row.customer_phone ?? ''), String(row.customer_name ?? ''));
        if (phoneMatchSuffix && rowKey !== targetKey) continue;
        const rowBal = Math.max(0, Number(row.balance ?? 0));
        if (rowBal <= 0) continue;
        const applyAmt = Math.min(rowBal, remaining);
        // Atomic relative SQL adjustment avoids stale overwrite under concurrent updates
        stmts.push(
          db
            .prepare(
              `UPDATE customer_credit
               SET amount_paid = MIN(amount_due, amount_paid + ?),
                   balance = MAX(0, balance - ?),
                   updated_at = datetime('now')
               WHERE id = ? AND balance > 0`
            )
            .bind(applyAmt, applyAmt, row.id)
        );
        creditPaymentsToInsert.push({
          creditId: row.id,
          applied: applyAmt,
          suffix: idx === 0 ? '' : `_${idx}`,
        });
        idx += 1;
        remaining -= applyAmt;
      }

      if (creditPaymentsToInsert.length === 0) {
        creditPaymentsToInsert.push({ creditId: '', applied: amount, suffix: '' });
      } else if (remaining > 0) {
        creditPaymentsToInsert.push({ creditId: '', applied: remaining, suffix: `_${idx}` });
      }

      for (const cp of creditPaymentsToInsert) {
        const payId = `ccp_${id}${cp.suffix}`;
        stmts.push(
          db
            .prepare(
              `INSERT INTO customer_credit_payments (
                 id, credit_id, customer_key, customer_name, customer_phone,
                 amount, payment_method, date_key, note, created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
            )
            .bind(
              payId,
              cp.creditId,
              targetKey,
              customerName,
              customerPhone,
              cp.applied,
              'refund_credit',
              dateKey,
              labelSuffix ? `Refund Credit Adjustment · ${labelSuffix}` : 'Refund Credit Adjustment'
            )
        );
      }
    }

    await db.batch(stmts);
    onWalletMutated?.();

    await recordAuditLog(db, {
      actorId: user.username || user.uid,
      actorRole: user.role,
      action: 'refund_create',
      entityType: 'refund',
      entityId: id,
      details: {
        orderId,
        orderNumber,
        customerName,
        amount,
        refundMode,
        reason,
        dateKey,
      },
    });

    return jsonResponse(
      {
        ok: true,
        refund: {
          id,
          orderId,
          orderNumber,
          customerName,
          customerPhone,
          amount,
          refundMode,
          reason,
          dateKey,
          createdAt: new Date().toISOString(),
        } satisfies RefundRecord,
      },
      201
    );
  }

  if (path.startsWith('/api/admin/refunds/') && method === 'DELETE') {
    const id = decodeURIComponent(path.slice('/api/admin/refunds/'.length)).trim();
    if (!id || id.length > 100) return errorResponse('Valid refund ID is required.', 400);

    const existing = await db
      .prepare('SELECT * FROM refunds WHERE id = ? LIMIT 1')
      .bind(id)
      .first<Record<string, unknown>>();
    if (!existing) return errorResponse('Refund record not found.', 404);

    // Atomically delete the refund row first; if changes === 0, another concurrent request already deleted it
    const delRes = await db.prepare('DELETE FROM refunds WHERE id = ?').bind(id).run();
    if (Number(delRes.meta?.changes ?? 1) === 0) {
      return errorResponse('Refund record was already deleted.', 409);
    }

    const stmts: D1PreparedStatementLike[] = [
      buildDeleteCashbookStmt(db, `refund_${id}`),
    ];

    if (String(existing.refund_mode) === 'customer_credit') {
      const payId = `ccp_${id}`;
      const payRows = await db
        .prepare('SELECT id, credit_id, amount FROM customer_credit_payments WHERE id = ? OR id LIKE ?')
        .bind(payId, `${payId}_%`)
        .all<{ id: string; credit_id?: string; amount?: number }>();
      stmts.push(
        db
          .prepare('DELETE FROM customer_credit_payments WHERE id = ? OR id LIKE ?')
          .bind(payId, `${payId}_%`)
      );
      for (const payRow of payRows.results ?? []) {
        const amt = Number(payRow.amount ?? 0);
        if (payRow.credit_id && amt > 0) {
          stmts.push(
            db
              .prepare(
                `UPDATE customer_credit
                 SET amount_paid = MAX(0, amount_paid - ?),
                     balance = MIN(amount_due, balance + ?),
                     updated_at = datetime('now')
                 WHERE id = ?`
              )
              .bind(amt, amt, payRow.credit_id)
          );
        }
      }
    }

    await db.batch(stmts);
    onWalletMutated?.();

    await recordAuditLog(db, {
      actorId: user.username || user.uid,
      actorRole: user.role,
      action: 'refund_delete',
      entityType: 'refund',
      entityId: id,
      details: {
        customerName: String(existing.customer_name ?? ''),
        amount: Number(existing.amount ?? 0),
        refundMode: String(existing.refund_mode ?? 'cash'),
      },
    });

    return jsonResponse({ ok: true });
  }

  return null;
}
