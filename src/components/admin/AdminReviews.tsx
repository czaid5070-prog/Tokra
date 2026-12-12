// v1 - Tokra Admin Reviews & Replies Moderation Screen (Flat Borderless Design)
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CornerDownRight,
  MessageSquare,
  Phone,
  RefreshCw,
  Send,
  Star,
  Trash2,
} from 'lucide-react';
import {
  deleteAdminReview,
  fetchAdminReviews,
  replyToAdminReview,
} from '../../lib/apiService';
import type { AdminReview } from '../../types';
import { computeReviewSummary } from '../../utils/calculations';

type FilterMode = 'all' | 'unanswered' | 'replied';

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
          s <= rating ? 'fill-amber-400 text-amber-400' : 'fill-gray-200 text-gray-200'
        }`}
        aria-hidden="true"
      />
    ))}
  </span>
);

export const AdminReviews: React.FC = () => {
  const [reviews, setReviews] = useState<AdminReview[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  // Inline reply state
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState<string>('');
  const [savingReply, setSavingReply] = useState<boolean>(false);

  // Two-step inline delete confirmation (no window.confirm)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadReviews = useCallback(async (isManual = false) => {
    setErrorMsg('');
    if (isManual) setRefreshing(true);
    try {
      const res = await fetchAdminReviews();
      setReviews(res.reviews);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load customer reviews.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadReviews(false);
  }, [loadReviews]);

  const summary = useMemo(() => computeReviewSummary(reviews), [reviews]);
  const unansweredCount = useMemo(
    () => reviews.filter((r) => !r.adminReply.trim()).length,
    [reviews]
  );

  const visibleReviews = useMemo(() => {
    if (filterMode === 'unanswered') return reviews.filter((r) => !r.adminReply.trim());
    if (filterMode === 'replied') return reviews.filter((r) => Boolean(r.adminReply.trim()));
    return reviews;
  }, [reviews, filterMode]);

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

  const handleDeleteReview = async (reviewId: string) => {
    setDeletingId(reviewId);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await deleteAdminReview(reviewId);
      setReviews((prev) => prev.filter((r) => r.id !== reviewId));
      setConfirmDeleteId(null);
      if (replyingId === reviewId) {
        setReplyingId(null);
        setReplyDraft('');
      }
      setSuccessMsg('Review deleted.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete review.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-4">
        <div className="space-y-0.5">
          <h1 className="text-xl sm:text-2xl font-bold text-[#111827] tracking-tight">
            Customer Reviews
          </h1>
          <p className="text-xs sm:text-sm text-gray-500">
            Answer customer feedback with official Tokra replies or remove spam.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadReviews(true)}
          disabled={refreshing}
          aria-label="Refresh reviews"
          className="w-10 h-10 rounded-xl bg-gray-100 hover:bg-gray-200/70 text-[#111827] flex items-center justify-center shrink-0 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* 3-Metric Tinted Summary Strip */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        <div className="rounded-2xl bg-emerald-50/70 px-3.5 py-3 space-y-0.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[#1B7F4B]">
            Average
          </p>
          <p className="text-lg sm:text-xl font-extrabold text-[#111827] tabular-nums flex items-center gap-1">
            <span>{summary.totalReviews > 0 ? summary.averageRating.toFixed(1) : '—'}</span>
            <Star className="w-4 h-4 fill-amber-400 text-amber-400" aria-hidden="true" />
          </p>
        </div>

        <div className="rounded-2xl bg-gray-50/80 px-3.5 py-3 space-y-0.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500">
            Total
          </p>
          <p className="text-lg sm:text-xl font-extrabold text-[#111827] tabular-nums">
            {summary.totalReviews}
          </p>
        </div>

        <div className="rounded-2xl bg-amber-50/70 px-3.5 py-3 space-y-0.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-amber-800">
            Needs Reply
          </p>
          <p className="text-lg sm:text-xl font-extrabold text-[#111827] tabular-nums">
            {unansweredCount}
          </p>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 pb-3.5">
        {(
          [
            { id: 'all', label: `All (${reviews.length})` },
            { id: 'unanswered', label: `Needs Reply (${unansweredCount})` },
            { id: 'replied', label: `Replied (${reviews.length - unansweredCount})` },
          ] as { id: FilterMode; label: string }[]
        ).map((tab) => {
          const active = filterMode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id)}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                active
                  ? 'bg-[#1B7F4B] text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200/70'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Feedback alerts */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm text-red-700"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm text-[#1B7F4B] font-medium"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Reviews List */}
      {loading ? (
        <div className="divide-y divide-gray-100 animate-pulse">
          {[1, 2, 3].map((i) => (
            <div key={i} className="py-5 space-y-2.5">
              <div className="h-4 bg-gray-100 rounded w-36" />
              <div className="h-3 bg-gray-100 rounded w-24" />
              <div className="h-4 bg-gray-100 rounded w-full" />
            </div>
          ))}
        </div>
      ) : visibleReviews.length === 0 ? (
        <div className="rounded-2xl bg-gray-50/70 p-8 text-center space-y-1.5">
          <MessageSquare className="w-7 h-7 text-gray-400 mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-[#111827]">No reviews in this view</p>
          <p className="text-xs text-gray-500">
            Verified customer reviews will appear here as shoppers share their feedback.
          </p>
        </div>
      ) : (
        <div data-testid="admin-reviews-list" className="divide-y divide-gray-100">
          {visibleReviews.map((rev) => {
            const isReplying = replyingId === rev.id;
            const isConfirmingDelete = confirmDeleteId === rev.id;
            const hasReply = Boolean(rev.adminReply.trim());

            return (
              <article key={rev.id} className="py-5 space-y-3">
                {/* Top Meta Row */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm sm:text-base font-bold text-[#111827]">
                        {rev.customerName}
                      </span>
                      <StarRow rating={rev.rating} />
                      <span className="text-xs font-semibold text-gray-600 tabular-nums">
                        {rev.rating}.0
                      </span>
                    </div>

                    {rev.phone && (
                      <div className="inline-flex items-center gap-1.5 text-xs text-gray-500 tabular-nums">
                        <Phone className="w-3 h-3 text-gray-400" aria-hidden="true" />
                        <span>{rev.phone}</span>
                      </div>
                    )}
                  </div>

                  <time className="text-xs text-gray-400 tabular-nums shrink-0">
                    {formatReviewDate(rev.createdAt)}
                  </time>
                </div>

                {/* Review Comment */}
                <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-line">
                  {rev.comment}
                </p>

                {/* Existing Official Tokra Reply */}
                {hasReply && !isReplying && (
                  <div className="ms-2 sm:ms-4 rounded-xl bg-emerald-50/60 border-s-2 border-[#1B7F4B] px-3.5 py-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1B7F4B]">
                        <CornerDownRight className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Tokra Reply</span>
                      </span>
                      {rev.repliedAt && (
                        <time className="text-[11px] text-emerald-700/70 tabular-nums">
                          {formatReviewDate(rev.repliedAt)}
                        </time>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-gray-700 leading-relaxed whitespace-pre-line">
                      {rev.adminReply}
                    </p>
                  </div>
                )}

                {/* Inline Reply Composer */}
                {isReplying && (
                  <div className="rounded-2xl bg-gray-50/80 p-3.5 space-y-2.5">
                    <label
                      htmlFor={`admin-reply-${rev.id}`}
                      className="block text-xs font-semibold text-[#111827]"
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
                      className="w-full rounded-xl bg-white border border-gray-200 px-3 py-2 text-sm text-[#111827] placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#1B7F4B] focus:border-transparent resize-none"
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setReplyingId(null);
                          setReplyDraft('');
                        }}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-gray-200/70 hover:bg-gray-200 text-xs font-semibold text-gray-700 transition-colors"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingReply}
                        data-testid={`admin-reply-save-${rev.id}`}
                        onClick={() => void handleSaveReply(rev.id)}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
                      >
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{savingReply ? 'Saving...' : 'Save Reply'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Action Row */}
                {!isReplying && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      data-testid={`answer-review-btn-${rev.id}`}
                      onClick={() => openReplyEditor(rev)}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-semibold transition-colors"
                    >
                      <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{hasReply ? 'Edit Reply' : 'Answer Review'}</span>
                    </button>

                    {isConfirmingDelete ? (
                      <div className="inline-flex items-center gap-2">
                        <span className="text-xs font-medium text-red-700">Delete review?</span>
                        <button
                          type="button"
                          disabled={deletingId === rev.id}
                          data-testid={`confirm-delete-review-${rev.id}`}
                          onClick={() => void handleDeleteReview(rev.id)}
                          className="min-h-[34px] px-3 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                        >
                          {deletingId === rev.id ? 'Deleting...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg bg-gray-100 hover:bg-gray-200 text-xs font-semibold text-gray-700"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        data-testid={`delete-review-btn-${rev.id}`}
                        onClick={() => setConfirmDeleteId(rev.id)}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AdminReviews;
