// v1 - Tokra Flat, Borderless Public Customer Reviews Page
import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  CornerDownRight,
  LogIn,
  MessageSquareHeart,
  Send,
  Star,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { fetchPublicReviews, submitCustomerReview } from '../lib/apiService';
import { TurnstileWidget, getTurnstileSiteKey } from './TurnstileWidget';
import type { CustomerReview } from '../types';
import { computeReviewSummary } from '../utils/calculations';

interface CustomerReviewsProps {
  hasFloatingCart?: boolean;
  onBackToShop: () => void;
  onGoToLogin: () => void;
  onGoToAdminReviews?: () => void;
}

const RATING_LABELS: Record<number, string> = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Very Good',
  5: 'Excellent',
};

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

const StarRow: React.FC<{ rating: number; size?: 'sm' | 'md' }> = ({ rating, size = 'sm' }) => {
  const iconCls = size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';
  const filledCount = Math.round(rating);
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={`${iconCls} ${
            star <= filledCount
              ? 'fill-amber-400 text-amber-400'
              : 'fill-gray-200 text-gray-200'
          }`}
          aria-hidden="true"
        />
      ))}
    </span>
  );
};

export const CustomerReviews: React.FC<CustomerReviewsProps> = ({
  hasFloatingCart = false,
  onBackToShop,
  onGoToLogin,
  onGoToAdminReviews,
}) => {
  const { user, role, customerProfile } = useAuth();
  const effectiveRole = role ?? user?.role ?? null;
  const isCustomer = Boolean(user && effectiveRole === 'customer');
  const isAdmin = Boolean(user && effectiveRole === 'admin');

  const [reviews, setReviews] = useState<CustomerReview[]>([]);
  const [averageRating, setAverageRating] = useState<number>(0);
  const [totalReviews, setTotalReviews] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');

  // Write a Review form state
  const [selectedRating, setSelectedRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [comment, setComment] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string>('');
  const [submitSuccess, setSubmitSuccess] = useState<string>('');
  const [turnstileToken, setTurnstileToken] = useState<string>('');
  const [turnstileResetKey, setTurnstileResetKey] = useState<number>(0);

  const loadReviews = useCallback(async () => {
    setLoadError('');
    try {
      const res = await fetchPublicReviews();
      setReviews(res.reviews);
      setAverageRating(res.averageRating);
      setTotalReviews(res.totalReviews);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load customer reviews.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  const customerDisplayName =
    customerProfile?.name?.trim() || user?.username || 'Tokra Customer';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    setSubmitSuccess('');

    const trimmed = comment.trim();
    if (trimmed.length < 3) {
      setSubmitError('Please write a short comment (at least 3 characters) about your experience.');
      return;
    }

    if (getTurnstileSiteKey() && !turnstileToken) {
      setSubmitError('Please complete the security verification check before submitting.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitCustomerReview({
        rating: selectedRating,
        comment: trimmed,
        ...(turnstileToken ? { turnstileToken } : {}),
      });
      const nextList = [res.review, ...reviews];
      const nextSummary = computeReviewSummary(nextList);
      setReviews(nextList);
      setAverageRating(nextSummary.averageRating);
      setTotalReviews(nextSummary.totalReviews);
      setComment('');
      setSelectedRating(5);
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      setSubmitSuccess('Thank you! Your verified review is now live.');
    } catch (err) {
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      setSubmitError(
        err instanceof Error ? err.message : 'Could not submit your review. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const activeStarPreview = hoverRating || selectedRating;

  return (
    <div
      data-testid="customer-reviews-page"
      className={`max-w-2xl mx-auto space-y-6 ${hasFloatingCart ? 'pb-[92px]' : 'pb-10'}`}
    >
      {/* Header & Back link */}
      <div className="border-b border-gray-100 pb-4 space-y-1.5">
        <button
          type="button"
          onClick={onBackToShop}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#1B7F4B] hover:text-[#15663C] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back to Shop</span>
        </button>

        <h1 className="text-2xl sm:text-3xl font-bold text-[#111827] tracking-tight">
          Customer Reviews
        </h1>
        <p className="text-xs sm:text-sm text-gray-500">
          Honest feedback from verified Tokra customers in Arifwala.
        </p>
      </div>

      {/* Top Rating Summary Strip (Visible to all visitors) */}
      <section
        data-testid="reviews-summary-strip"
        className="rounded-2xl bg-gray-50/70 px-5 py-4 flex flex-wrap items-center justify-between gap-4"
      >
        <div className="flex items-center gap-4">
          <div className="flex items-baseline gap-1">
            <span className="text-3xl sm:text-4xl font-extrabold text-[#111827] tabular-nums leading-none">
              {totalReviews > 0 ? averageRating.toFixed(1) : '—'}
            </span>
            <Star
              className="w-6 h-6 fill-amber-400 text-amber-400 shrink-0 translate-y-[-2px]"
              aria-hidden="true"
            />
          </div>

          <div className="space-y-0.5">
            <StarRow rating={totalReviews > 0 ? averageRating : 0} size="md" />
            <p className="text-xs sm:text-sm font-medium text-gray-600 tabular-nums">
              {totalReviews === 0
                ? 'No reviews yet'
                : `Based on ${totalReviews} verified ${totalReviews === 1 ? 'review' : 'reviews'}`}
            </p>
          </div>
        </div>

        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 text-[#1B7F4B] text-xs font-semibold">
          <BadgeCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>100% Verified Orders</span>
        </div>
      </section>

      {/* Write a Review Section */}
      <section className="border-b border-gray-100 pb-6 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base sm:text-lg font-bold text-[#111827]">
            Write a Review
          </h2>
          {isCustomer && (
            <span className="text-xs font-medium text-gray-500">
              Posting as <strong className="text-[#111827]">{customerDisplayName}</strong>
            </span>
          )}
        </div>

        {!user ? (
          <div className="rounded-2xl bg-gray-50/70 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#111827]">
                Ordered from Tokra recently?
              </p>
              <p className="text-xs sm:text-sm text-gray-500 leading-relaxed">
                Customers who have placed at least one order can sign in to share their review.
              </p>
            </div>
            <button
              type="button"
              data-testid="reviews-login-cta"
              onClick={onGoToLogin}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-sm font-semibold transition-colors active:scale-[0.98] shrink-0"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <span>Login to Write a Review</span>
            </button>
          </div>
        ) : isAdmin ? (
          <div className="rounded-2xl bg-emerald-50/60 p-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs sm:text-sm text-gray-700">
              You are signed in as <strong className="text-[#111827]">Admin</strong>. Reply to or moderate customer reviews from the Admin panel.
            </p>
            {onGoToAdminReviews && (
              <button
                type="button"
                onClick={onGoToAdminReviews}
                className="inline-flex items-center justify-center min-h-[40px] px-4 py-2 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs sm:text-sm font-semibold transition-colors"
              >
                Manage Reviews
              </button>
            )}
          </div>
        ) : !isCustomer ? (
          <div className="rounded-2xl bg-gray-50/70 p-4 text-xs sm:text-sm text-gray-600">
            Customer reviews can be submitted using a customer account that has placed an order.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="rounded-2xl bg-gray-50/70 p-4 sm:p-5 space-y-4">
            {/* Interactive 1–5 Star Selector */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Your Rating
                </span>
                <span className="text-xs font-semibold text-[#1B7F4B]">
                  {RATING_LABELS[activeStarPreview] || 'Excellent'} ({activeStarPreview}/5)
                </span>
              </div>

              <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Star rating">
                {[1, 2, 3, 4, 5].map((star) => {
                  const active = star <= activeStarPreview;
                  return (
                    <button
                      key={star}
                      type="button"
                      role="radio"
                      aria-checked={selectedRating === star}
                      aria-label={`${star} ${star === 1 ? 'star' : 'stars'}`}
                      data-testid={`review-star-${star}`}
                      onMouseEnter={() => setHoverRating(star)}
                      onMouseLeave={() => setHoverRating(0)}
                      onClick={() => setSelectedRating(star)}
                      className="w-10 h-10 rounded-xl bg-white hover:bg-amber-50 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B7F4B]"
                    >
                      <Star
                        className={`w-6 h-6 transition-colors ${
                          active
                            ? 'fill-amber-400 text-amber-400'
                            : 'fill-gray-200 text-gray-300'
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Comment Textarea */}
            <div className="space-y-1.5">
              <label
                htmlFor="customer-review-comment"
                className="block text-xs font-semibold uppercase tracking-wide text-gray-500"
              >
                Your Experience
              </label>
              <textarea
                id="customer-review-comment"
                data-testid="review-comment-input"
                rows={3}
                maxLength={1000}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Share how fresh the vegetables & fruits were, delivery speed, or packaging..."
                className="w-full rounded-xl bg-white border border-gray-200 px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#1B7F4B] focus:border-transparent resize-none"
              />
            </div>

            {submitError && (
              <div
                role="alert"
                data-testid="review-submit-error"
                className="flex items-start gap-2 rounded-xl bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm text-red-700"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{submitError}</span>
              </div>
            )}

            {submitSuccess && (
              <div
                role="status"
                data-testid="review-submit-success"
                className="flex items-start gap-2 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm text-[#1B7F4B] font-medium"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{submitSuccess}</span>
              </div>
            )}

            <TurnstileWidget
              onToken={setTurnstileToken}
              resetKey={turnstileResetKey}
              className="pt-1"
            />

            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-[11px] text-gray-400 tabular-nums">
                {comment.trim().length}/1000
              </span>
              <button
                type="submit"
                disabled={submitting}
                data-testid="review-submit-btn"
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] disabled:opacity-60 text-white text-sm font-semibold transition-colors active:scale-[0.98]"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                <span>{submitting ? 'Submitting...' : 'Submit Review'}</span>
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Public Reviews Feed */}
      <section className="space-y-2">
        <div className="flex items-center justify-between pb-1">
          <h2 className="text-base sm:text-lg font-bold text-[#111827]">
            All Reviews
          </h2>
          {totalReviews > 0 && (
            <span className="text-xs font-medium text-gray-500 tabular-nums">
              {totalReviews} {totalReviews === 1 ? 'review' : 'reviews'}
            </span>
          )}
        </div>

        {loading ? (
          <div className="divide-y divide-gray-100 animate-pulse">
            {[1, 2, 3].map((i) => (
              <div key={i} className="py-5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="h-4 bg-gray-100 rounded w-32" />
                  <div className="h-3 bg-gray-100 rounded w-20" />
                </div>
                <div className="h-3 bg-gray-100 rounded w-24" />
                <div className="h-4 bg-gray-100 rounded w-full" />
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="rounded-2xl bg-gray-50/70 p-6 text-center space-y-2">
            <p className="text-sm font-semibold text-[#111827]">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadReviews()}
              className="inline-flex items-center justify-center min-h-[40px] px-4 py-2 rounded-xl bg-[#1B7F4B] text-white text-xs font-semibold hover:bg-[#15663C]"
            >
              Try Again
            </button>
          </div>
        ) : reviews.length === 0 ? (
          <div className="rounded-2xl bg-gray-50/70 p-8 text-center space-y-2">
            <MessageSquareHeart className="w-8 h-8 text-gray-400 mx-auto" aria-hidden="true" />
            <p className="text-sm sm:text-base font-semibold text-[#111827]">
              No customer reviews yet
            </p>
            <p className="text-xs sm:text-sm text-gray-500 max-w-sm mx-auto">
              Be the first verified Tokra customer to share your feedback on our fresh vegetables and fruits.
            </p>
          </div>
        ) : (
          <div data-testid="reviews-feed" className="divide-y divide-gray-100">
            {reviews.map((rev) => (
              <article key={rev.id} className="py-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="text-sm sm:text-base font-bold text-[#111827] truncate">
                      {rev.customerName}
                    </span>
                    {rev.verifiedBuyer && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-[#1B7F4B] text-[11px] font-semibold">
                        <BadgeCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>Verified</span>
                      </span>
                    )}
                  </div>
                  <time className="text-xs text-gray-400 tabular-nums shrink-0">
                    {formatReviewDate(rev.createdAt)}
                  </time>
                </div>

                <div className="flex items-center gap-2">
                  <StarRow rating={rev.rating} />
                  <span className="text-xs font-semibold text-gray-600 tabular-nums">
                    {rev.rating}.0
                  </span>
                </div>

                <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-line">
                  {rev.comment}
                </p>

                {rev.adminReply && (
                  <div
                    data-testid={`tokra-reply-${rev.id}`}
                    className="ms-3 sm:ms-5 mt-2 rounded-xl bg-emerald-50/60 border-s-2 border-[#1B7F4B] px-3.5 py-3 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1B7F4B]">
                        <CornerDownRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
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
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export default CustomerReviews;
