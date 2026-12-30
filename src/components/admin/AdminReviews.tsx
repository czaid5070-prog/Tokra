// Flat zero-dabba Admin Reviews & Ratings (Page 27) with Feature toggle & crimson Delete on every row
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  CornerDownRight,
  MessageSquare,
  Phone,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import {
  deleteAdminReview,
  fetchAdminReviews,
  replyToAdminReview,
  toggleAdminReviewFeatured,
} from '../../lib/adminApi';
import { createRefund } from '../../lib/khataApi';
import type { AdminReview, RefundMode } from '../../types';
import { computeReviewSummary, formatRs } from '../../utils/calculations';
import { FlatBottomSheet } from '../ui/FlatBottomSheet';
import { FlatListSkeleton } from '../ui/FlatSkeleton';

interface AdminReviewsProps {
  refreshNonce?: number;
}

type FilterMode = 'all' | 'pending' | 'critical';

function formatReviewDate(isoOrSql: string): string {
  if (!isoOrSql) return '';
  const normalized = isoOrSql.includes('T') ? isoOrSql : `${isoOrSql.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return isoOrSql.slice(0, 10);
  return d.toLocaleDateString('en-PK', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

const StarRow: React.FC<{ rating: number }> = ({ rating }) => (
  <span className="inline-flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
    {[1, 2, 3, 4, 5].map((s) => (
      <Star
        key={s}
        className={`w-3.5 h-3.5 ${
          s <= rating ? 'fill-[#1E2420] text-[#1E2420]' : 'fill-[#E4DFD3] text-[#E4DFD3]'
        }`}
        aria-hidden="true"
      />
    ))}
  </span>
);

export const AdminReviews: React.FC<AdminReviewsProps> = ({ refreshNonce = 0 }) => {
  const [reviews, setReviews] = useState<AdminReview[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [search, setSearch] = useState<string>('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState<string>('');
  const [savingReply, setSavingReply] = useState<boolean>(false);

  const [featuringId, setFeaturingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [exitingReviewId, setExitingReviewId] = useState<string | null>(null);

  // Page 27: Issue Refund / Credit Bottom Sheet (wired to POST /api/admin/refunds)
  const [refundReview, setRefundReview] = useState<AdminReview | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundMode, setRefundMode] = useState<RefundMode>('cash');
  const [refundOrderNo, setRefundOrderNo] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [savingRefund, setSavingRefund] = useState(false);

  const loadReviews = useCallback(async () => {
    setErrorMsg('');
    try {
      const res = await fetchAdminReviews();
      setReviews(res.reviews);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load customer reviews.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews, refreshNonce]);

  const summary = useMemo(() => computeReviewSummary(reviews), [reviews]);
  const unansweredCount = useMemo(
    () => reviews.filter((r) => !r.adminReply.trim()).length,
    [reviews]
  );
  const fiveStarCount = useMemo(() => reviews.filter((r) => r.rating === 5).length, [reviews]);
  const fourStarCount = useMemo(() => reviews.filter((r) => r.rating === 4).length, [reviews]);
  const criticalCount = useMemo(
    () => reviews.filter((r) => r.rating <= 3).length,
    [reviews]
  );
  const positiveSplitPct = useMemo(() => {
    if (reviews.length === 0) return 0;
    const positive = reviews.filter((r) => r.rating >= 4).length;
    return Math.round((positive / reviews.length) * 100);
  }, [reviews]);

  const visibleReviews = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reviews.filter((r) => {
      if (filterMode === 'pending' && r.adminReply.trim()) return false;
      if (filterMode === 'critical' && r.rating > 3) return false;
      if (!q) return true;
      return (
        r.customerName.toLowerCase().includes(q) ||
        r.comment.toLowerCase().includes(q) ||
        (r.phone || '').toLowerCase().includes(q)
      );
    });
  }, [reviews, filterMode, search]);

  const openReplyEditor = (rev: AdminReview) => {
    setErrorMsg('');
    setSuccessMsg('');
    setConfirmDeleteId(null);
    setReplyingId(rev.id);
    setReplyDraft(rev.adminReply || '');
  };

  const handleSaveReply = async (reviewId: string) => {
    const trimmed = replyDraft.trim();
    if (!trimmed) {
      setErrorMsg('Please enter a reply before saving.');
      return;
    }

    setSavingReply(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await replyToAdminReview(reviewId, trimmed);
      setReviews((prev) => prev.map((r) => (r.id === reviewId ? res.review : r)));
      setReplyingId(null);
      setReplyDraft('');
      setSuccessMsg('Official Tokra reply saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save reply.');
    } finally {
      setSavingReply(false);
    }
  };

  const handleToggleFeatured = async (rev: AdminReview) => {
    setFeaturingId(rev.id);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const next = !rev.featured;
      await toggleAdminReviewFeatured(rev.id, next);
      setReviews((prev) =>
        prev.map((r) => (r.id === rev.id ? { ...r, featured: next } : r))
      );
      setSuccessMsg(next ? 'Review featured on storefront.' : 'Review removed from featured.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update featured status.');
    } finally {
      setFeaturingId(null);
    }
  };

  const handleDeleteReview = async (reviewId: string) => {
    setDeletingId(reviewId);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await deleteAdminReview(reviewId);
      setExitingReviewId(reviewId);
      setConfirmDeleteId(null);
      if (replyingId === reviewId) {
        setReplyingId(null);
        setReplyDraft('');
      }
      window.setTimeout(() => {
        setReviews((prev) => prev.filter((r) => r.id !== reviewId));
        setExitingReviewId(null);
      }, 190);
      setSuccessMsg('Review deleted permanently.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete review.');
    } finally {
      setDeletingId(null);
    }
  };

  const openRefundSheet = (rev: AdminReview) => {
    setErrorMsg('');
    setSuccessMsg('');
    setRefundReview(rev);
    setRefundAmount('');
    setRefundMode('cash');
    setRefundOrderNo('');
    setRefundReason(`Quality refund / credit for ${rev.rating}★ review`);
  };

  const handleSubmitRefund = async () => {
    if (!refundReview) return;
    const amount = Math.round(Number(refundAmount));
    if (!Number.isFinite(amount) || amount <= 0) {
      setErrorMsg('Please enter a valid refund / credit amount in Rs.');
      return;
    }
    setSavingRefund(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await createRefund({
        customerName: refundReview.customerName,
        customerPhone: refundReview.phone || undefined,
        orderNumber: refundOrderNo.trim() || undefined,
        amount,
        refundMode,
        reason: refundReason.trim() || 'Quality guarantee refund',
      });
      setRefundReview(null);
      setRefundAmount('');
      setRefundOrderNo('');
      setRefundReason('');
      setSuccessMsg(
        `Issued ${formatRs(amount)} ${
          refundMode === 'customer_credit' ? 'credit' : 'refund'
        } to ${refundReview.customerName} and logged in Khata Book.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to issue refund / credit.');
    } finally {
      setSavingRefund(false);
    }
  };

  return (
    <div className="bg-[#F8F6F0] pb-12">
      {/* Header */}
      <div className="pt-3 pb-3 border-b border-[#E4DFD3]">
        <p className="text-[11px] font-bold uppercase tracking-wider text-[#2E7D32]">
          Tokra Admin
        </p>
        <h2 className="text-[20px] sm:text-2xl font-extrabold text-[#1E2420] mt-0.5">
          Reviews &amp; Ratings
        </h2>
      </div>

      {/* 3-Column Flat Hairline KPI Strip (Page 27) */}
      <div className="grid grid-cols-3 divide-x divide-[#E4DFD3] border-b border-[#E4DFD3]">
        <div className="pr-2 sm:pr-5 py-3.5 min-w-0">
          <p className="kpi-label">Avg Rating</p>
          <p className="mt-1 kpi-value text-[#1E2420] inline-flex items-center gap-1">
            <span>{summary.totalReviews > 0 ? summary.averageRating.toFixed(1) : '—'}</span>
            <Star className="w-4 h-4 fill-[#1E2420] text-[#1E2420] shrink-0" aria-hidden="true" />
          </p>
          <p className="text-[10px] text-[#5B635D] tabular-nums truncate">
            {summary.totalReviews} reviews
          </p>
        </div>

        <div className="px-2.5 sm:px-5 py-3.5 min-w-0">
          <p className="kpi-label">Positive</p>
          <p className="mt-1 kpi-value text-[#2E7D32]">{positiveSplitPct}%</p>
          <p className="text-[10px] text-[#5B635D] tabular-nums truncate">
            5★ {fiveStarCount} · 4★ {fourStarCount}
          </p>
        </div>

        <div className="pl-2.5 sm:pl-5 py-3.5 min-w-0">
          <p className="kpi-label">Unreplied</p>
          <p
            className={`mt-1 kpi-value ${
              unansweredCount > 0 ? 'text-[#A63A3A]' : 'text-[#1E2420]'
            }`}
          >
            {unansweredCount}
          </p>
          <p className="text-[10px] text-[#5B635D] truncate">
            {unansweredCount > 0 ? 'Needs reply' : 'All caught up'}
          </p>
        </div>
      </div>

      {/* Search + Underline Filter Tabs (All | Pending | Critical 1-3★) */}
      <div className="pt-3 space-y-3 border-b border-[#E4DFD3]">
        <div className="flex items-center border-b border-[#E4DFD3] pb-1">
          <Search className="w-4 h-4 text-[#5B635D] shrink-0 me-2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer name, phone, or review text..."
            className="w-full py-1.5 bg-transparent text-sm text-[#1E2420] placeholder:text-[#5B635D] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-5 overflow-x-auto whitespace-nowrap no-scrollbar -mx-1 px-1">
          {(
            [
              { id: 'all', label: `All (${reviews.length})` },
              { id: 'pending', label: `Pending (${unansweredCount})` },
              { id: 'critical', label: `Critical 1-3★ (${criticalCount})` },
            ] as { id: FilterMode; label: string }[]
          ).map((tab) => {
            const active = filterMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`shrink-0 pb-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#2E7D32] text-[#2E7D32]'
                    : 'border-transparent text-[#5B635D] hover:text-[#1E2420]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Feedback Alerts */}
      {errorMsg && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 border-l-2 border-[#A63A3A] pl-3 py-1.5 text-xs font-semibold text-[#A63A3A] tokra-toast-in"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="mt-3 flex items-start gap-2 border-l-2 border-[#2E7D32] pl-3 py-1.5 text-xs font-semibold text-[#2E7D32] tokra-toast-in"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Flat Borderless Reviews List */}
      {loading ? (
        <FlatListSkeleton rows={3} />
      ) : visibleReviews.length === 0 ? (
        <div className="py-12 text-center space-y-1.5">
          <MessageSquare className="w-7 h-7 text-[#5B635D] mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-[#1E2420]">No reviews in this view</p>
          <p className="text-xs text-[#5B635D]">
            Verified customer reviews will appear here as shoppers share their feedback.
          </p>
        </div>
      ) : (
        <div
          key={filterMode}
          data-testid="admin-reviews-list"
          className="divide-y divide-[#E4DFD3] tokra-tab-panel"
        >
          {visibleReviews.map((rev) => {
            const isReplying = replyingId === rev.id;
            const isConfirmingDelete = confirmDeleteId === rev.id;
            const hasReply = Boolean(rev.adminReply.trim());
            const isExiting = exitingReviewId === rev.id;

            return (
              <article
                key={rev.id}
                className={`py-5 space-y-3 bg-[#F8F6F0] ${isExiting ? 'tokra-row-exit' : ''}`}
              >
                {/* Top Meta Row */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm sm:text-base font-bold text-[#1E2420]">
                        {rev.customerName}
                      </span>
                      <StarRow rating={rev.rating} />
                      <span className="text-xs font-semibold text-[#5B635D] tabular-nums">
                        {rev.rating}.0
                      </span>
                      {rev.featured && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EBF2EC] text-[#2E7D32] text-[10px] font-bold">
                          <Sparkles className="w-2.5 h-2.5" />
                          Featured
                        </span>
                      )}
                    </div>

                    {rev.phone && (
                      <div className="inline-flex items-center gap-1.5 text-xs text-[#5B635D] tabular-nums">
                        <Phone className="w-3 h-3 text-[#5B635D]" aria-hidden="true" />
                        <span>{rev.phone}</span>
                      </div>
                    )}
                  </div>

                  <div className="text-right shrink-0 space-y-1">
                    {rev.rating <= 3 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F9EFEF] text-[#A63A3A] text-[10px] font-bold">
                        <AlertTriangle className="w-2.5 h-2.5" />
                        Critical
                      </span>
                    )}
                    <time className="block text-xs text-[#5B635D] tabular-nums">
                      {formatReviewDate(rev.createdAt)}
                    </time>
                  </div>
                </div>

                {/* Review Comment */}
                <p className="text-sm text-[#1E2420] leading-relaxed whitespace-pre-line">
                  {rev.comment}
                </p>

                {/* Existing Official Tokra Reply */}
                {hasReply && !isReplying && (
                  <div className="border-l-2 border-[#2E7D32] pl-3 py-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2E7D32]">
                        <CornerDownRight className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Tokra Reply</span>
                      </span>
                      {rev.repliedAt && (
                        <time className="text-[11px] text-[#5B635D] tabular-nums">
                          {formatReviewDate(rev.repliedAt)}
                        </time>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-[#5B635D] leading-relaxed whitespace-pre-line">
                      {rev.adminReply}
                    </p>
                  </div>
                )}

                {/* Inline Reply Composer */}
                {isReplying && (
                  <div className="border-t border-[#E4DFD3] pt-3 space-y-3">
                    <label
                      htmlFor={`admin-reply-${rev.id}`}
                      className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D]"
                    >
                      Official Tokra Reply
                    </label>
                    <textarea
                      id={`admin-reply-${rev.id}`}
                      data-testid={`admin-reply-input-${rev.id}`}
                      rows={3}
                      maxLength={1000}
                      value={replyDraft}
                      onChange={(e) => setReplyDraft(e.target.value)}
                      placeholder="Write a warm, helpful reply from Tokra..."
                      className="w-full border-b border-[#E4DFD3] focus:border-[#2E7D32] bg-transparent py-2 text-sm text-[#1E2420] placeholder:text-[#5B635D] focus:outline-none resize-none"
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setReplyingId(null);
                          setReplyDraft('');
                        }}
                        className="min-h-[36px] px-3.5 rounded-full border border-[#E4DFD3] text-xs font-semibold text-[#5B635D]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingReply}
                        data-testid={`admin-reply-save-${rev.id}`}
                        onClick={() => void handleSaveReply(rev.id)}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-4 rounded-full bg-[#2E7D32] hover:bg-[#256628] disabled:opacity-60 text-[#F8F6F0] text-xs font-bold"
                      >
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{savingReply ? 'Saving...' : 'Save Reply'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Action Row — Compact Single-Line Controls + Right-Aligned Crimson Delete (Page 27) */}
                {!isReplying && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      data-testid={`answer-review-btn-${rev.id}`}
                      onClick={() => openReplyEditor(rev)}
                      className={`inline-flex items-center gap-1 min-h-[30px] px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                        hasReply
                          ? 'bg-[#EBF2EC] text-[#2E7D32] hover:bg-[#EBF2EC]'
                          : 'bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0]'
                      }`}
                    >
                      <MessageSquare className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{hasReply ? 'Edit Reply' : 'Reply'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={featuringId === rev.id}
                      onClick={() => void handleToggleFeatured(rev)}
                      className={`inline-flex items-center gap-1 min-h-[30px] px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                        rev.featured
                          ? 'bg-[#EBF2EC] text-[#2E7D32]'
                          : 'border border-[#E4DFD3] text-[#5B635D] hover:border-[#2E7D32]'
                      }`}
                    >
                      <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{rev.featured ? 'Featured' : 'Feature'}</span>
                    </button>

                    <button
                      type="button"
                      data-testid={`issue-refund-btn-${rev.id}`}
                      onClick={() => openRefundSheet(rev)}
                      className={`inline-flex items-center gap-1 min-h-[30px] px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                        rev.rating <= 3
                          ? 'bg-[#F1EDE4] text-[#1E2420] hover:bg-[#F1EDE4]'
                          : 'border border-[#E4DFD3] text-[#5B635D] hover:border-[#1E2420] hover:text-[#1E2420]'
                      }`}
                    >
                      <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>Refund / Credit</span>
                    </button>

                    {rev.phone && (
                      <a
                        href={`tel:${rev.phone.replace(/[^\d+]/g, '')}`}
                        className="inline-flex items-center gap-1 min-h-[30px] px-2.5 py-1 rounded-full border border-[#E4DFD3] hover:border-[#CFC8B8] text-[#5B635D] text-xs font-semibold whitespace-nowrap"
                      >
                        <Phone className="w-3 h-3 text-[#2E7D32] shrink-0" aria-hidden="true" />
                        <span>Call</span>
                      </a>
                    )}

                    {/* Right-Aligned Crimson Red Delete Text Action */}
                    <div className="ms-auto">
                      {isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={deletingId === rev.id}
                            data-testid={`confirm-delete-review-${rev.id}`}
                            onClick={() => void handleDeleteReview(rev.id)}
                            className="min-h-[30px] px-2.5 py-1 rounded-full bg-[#A63A3A] hover:bg-[#8E2F2F] text-[#F8F6F0] text-xs font-bold whitespace-nowrap"
                          >
                            {deletingId === rev.id ? 'Deleting...' : 'Confirm Delete'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[30px] px-2.5 py-1 rounded-full border border-[#E4DFD3] text-xs font-semibold text-[#5B635D]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          data-testid={`delete-review-btn-${rev.id}`}
                          onClick={() => setConfirmDeleteId(rev.id)}
                          className="inline-flex items-center gap-1 min-h-[30px] px-2 py-1 rounded-full text-[#A63A3A] hover:bg-[#F9EFEF] text-xs font-semibold whitespace-nowrap transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Page 27: Issue Refund / Credit Flat Bottom Sheet */}
      <FlatBottomSheet
        open={Boolean(refundReview)}
        title="Issue Refund / Credit"
        subtitle={
          refundReview
            ? `${refundReview.customerName}${refundReview.phone ? ` · ${refundReview.phone}` : ''}`
            : undefined
        }
        onClose={() => setRefundReview(null)}
        onSubmit={handleSubmitRefund}
        submitLabel="Confirm Refund / Credit"
        saving={savingRefund}
        helperNote="Refund is automatically logged in Khata Book daily activity."
      >
        <div className="space-y-4">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
              Refund / Credit Amount (Rs) *
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              required
              placeholder="e.g. 250"
              value={refundAmount}
              onChange={(e) => setRefundAmount(e.target.value)}
              className="flat-input text-xl font-extrabold tabular-nums"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-2">
              Refund Method *
            </label>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'cash', label: 'Cash Galla' },
                  { id: 'bank', label: 'Bank / Easypaisa' },
                  { id: 'customer_credit', label: 'Customer Credit (Udhaar)' },
                ] as { id: RefundMode; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setRefundMode(m.id)}
                  className={`min-h-[36px] px-3.5 rounded-full text-xs font-bold transition ${
                    refundMode === m.id
                      ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]'
                      : 'border border-[#E4DFD3] text-[#5B635D]'
                  }`}
                >
                  {refundMode === m.id ? '✓ ' : ''}
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
              Order Number (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. TK-1225-0014"
              value={refundOrderNo}
              onChange={(e) => setRefundOrderNo(e.target.value)}
              className="flat-input font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
              Reason / Quality Note
            </label>
            <input
              type="text"
              placeholder="e.g. Overripe fruit replacement credit"
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              className="flat-input"
            />
          </div>
        </div>
      </FlatBottomSheet>
    </div>
  );
};

export default AdminReviews;
