// v2 - Tokra Silent Luxury Flat Customer Reviews (#E4DFD3 hairlines, #1E2420 rating stars, #EBF2EC verified pill, 2px #2E7D32 reply bar)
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
              ? 'fill-[#1E2420] text-[#1E2420]'
              : 'fill-[#E4DFD3] text-[#E4DFD3]'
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
      className={`max-w-2xl mx-auto space-y-6 ${hasFloatingCart ? 'pb-[92px]' : 'pb-8'}`}
    >
      {/* Header & Back link */}
      <div className="border-b border-[#E4DFD3] pb-4 space-y-1.5">
        <button
          type="button"
          onClick={onBackToShop}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#2E7D32] hover:text-[#256628] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back to Shop</span>
        </button>

        <h1 className="text-2xl sm:text-3xl font-bold text-[#1E2420] tracking-tight">
          Customer Reviews
        </h1>
        <p className="text-xs sm:text-sm text-[#5B635D]">
          Honest feedback from verified Tokra customers in Arifwala.
        </p>
      </div>

      {/* Top Rating Summary Strip (Flat hairline separated) */}
      <section
        data-testid="reviews-summary-strip"
        className="border-b border-[#E4DFD3] pb-5 flex flex-wrap items-center justify-between gap-4"
      >
        <div className="flex items-center gap-4">
          <div className="flex items-baseline gap-1.5">
            <span className="text-3xl sm:text-4xl font-extrabold text-[#1E2420] tabular-nums leading-none">
              {totalReviews > 0 ? averageRating.toFixed(1) : '—'}
            </span>
            <Star
              className="w-6 h-6 fill-[#1E2420] text-[#1E2420] shrink-0 translate-y-[-2px]"
              aria-hidden="true"
            />
          </div>

          <div className="space-y-0.5">
            <StarRow rating={totalReviews > 0 ? averageRating : 0} size="md" />
            <p className="text-xs sm:text-sm font-medium text-[#5B635D] tabular-nums">
              {totalReviews === 0
                ? 'No reviews yet'
                : `Based on ${totalReviews} verified ${totalReviews === 1 ? 'review' : 'reviews'}`}
            </p>
          </div>
        </div>

        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#EBF2EC] text-[#2E7D32] text-xs font-semibold">
          <BadgeCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>100% Verified Orders</span>
        </div>
      </section>

      {/* Write a Review Section */}
      <section className="border-b border-[#E4DFD3] pb-6 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base sm:text-lg font-bold text-[#1E2420]">
            Write a Review
          </h2>
          {isCustomer && (
            <span className="text-xs font-medium text-[#5B635D]">
              Posting as <strong className="text-[#1E2420]">{customerDisplayName}</strong>
            </span>
          )}
        </div>

        {!user ? (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5 py-1">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#1E2420]">
                Ordered from Tokra recently?
              </p>
              <p className="text-xs sm:text-sm text-[#5B635D] leading-relaxed">
                Customers who have placed at least one order can sign in to share their review.
              </p>
            </div>
            <button
              type="button"
              data-testid="reviews-login-cta"
              onClick={onGoToLogin}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-[#1E2420] hover:bg-[#1E2420]/90 text-[#F8F6F0] text-sm font-semibold transition-colors shrink-0"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <span>Login to Write a Review</span>
            </button>
          </div>
        ) : isAdmin ? (
          <div className="flex flex-wrap items-center justify-between gap-3 py-1">
            <p className="text-xs sm:text-sm text-[#5B635D]">
              You are signed in as <strong className="text-[#1E2420]">Admin</strong>. Reply to or moderate customer reviews from the Admin panel.
            </p>
            {onGoToAdminReviews && (
              <button
                type="button"
                onClick={onGoToAdminReviews}
                className="inline-flex items-center justify-center min-h-[40px] px-4 py-2 rounded-lg bg-[#1E2420] hover:bg-[#1E2420]/90 text-[#F8F6F0] text-xs sm:text-sm font-semibold transition-colors"
              >
                Manage Reviews
              </button>
            )}
          </div>
        ) : !isCustomer ? (
          <div className="py-1 text-xs sm:text-sm text-[#5B635D]">
            Customer reviews can be submitted using a customer account that has placed an order.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 pt-1">
            {/* Interactive 1–5 Star Selector (#1E2420 filled stars) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#5B635D]">
                  Your Rating
                </span>
                <span className="text-xs font-semibold text-[#2E7D32]">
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
                      className="w-10 h-10 rounded-lg border border-[#E4DFD3] bg-[#F8F6F0] hover:bg-[#F1EDE4] flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D32]"
                    >
                      <Star
                        className={`w-5 h-5 transition-colors ${
                          active
                            ? 'fill-[#1E2420] text-[#1E2420]'
                            : 'fill-[#E4DFD3] text-[#CFC8B8]'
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
                className="block text-xs font-semibold uppercase tracking-wide text-[#5B635D]"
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
                className="w-full bg-transparent border-0 border-b border-[#CFC8B8] focus:border-[#2E7D32] py-2 text-sm text-[#1E2420] placeholder:text-[#5B635D]/70 focus:outline-none resize-none"
              />
            </div>

            {submitError && (
              <div
                role="alert"
                data-testid="review-submit-error"
                className="flex items-start gap-2 rounded-lg bg-[#F9EFEF] px-3.5 py-2.5 text-xs sm:text-sm text-[#A63A3A]"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{submitError}</span>
              </div>
            )}

            {submitSuccess && (
              <div
                role="status"
                data-testid="review-submit-success"
                className="flex items-start gap-2 rounded-lg bg-[#EBF2EC] px-3.5 py-2.5 text-xs sm:text-sm text-[#2E7D32] font-medium"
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
              <span className="text-[11px] text-[#5B635D] tabular-nums">
                {comment.trim().length}/1000
              </span>
              <button
                type="submit"
                disabled={submitting}
                data-testid="review-submit-btn"
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-[#2E7D32] hover:bg-[#256628] disabled:opacity-50 text-[#F8F6F0] text-sm font-semibold transition-colors"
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
          <h2 className="text-base sm:text-lg font-bold text-[#1E2420]">
            All Reviews
          </h2>
          {totalReviews > 0 && (
            <span className="text-xs font-medium text-[#5B635D] tabular-nums">
              {totalReviews} {totalReviews === 1 ? 'review' : 'reviews'}
            </span>
          )}
        </div>

        {loading ? (
          <div className="divide-y divide-[#E4DFD3]">
            {[1, 2, 3].map((i) => (
              <div key={i} className="py-5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="h-4 tokra-shimmer rounded w-32" />
                  <div className="h-3 tokra-shimmer rounded w-20" />
                </div>
                <div className="h-3 tokra-shimmer rounded w-24" />
                <div className="h-4 tokra-shimmer rounded w-full" />
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="py-8 text-center space-y-2 border-y border-[#E4DFD3]">
            <p className="text-sm font-semibold text-[#1E2420]">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadReviews()}
              className="inline-flex items-center justify-center min-h-[40px] px-4 py-2 rounded-lg bg-[#1E2420] text-[#F8F6F0] text-xs font-semibold hover:bg-[#1E2420]/90"
            >
              Try Again
            </button>
          </div>
        ) : reviews.length === 0 ? (
          <div className="py-10 text-center space-y-2 border-y border-[#E4DFD3]">
            <MessageSquareHeart className="w-8 h-8 text-[#5B635D] mx-auto" aria-hidden="true" />
            <p className="text-sm sm:text-base font-semibold text-[#1E2420]">
              No customer reviews yet
            </p>
            <p className="text-xs sm:text-sm text-[#5B635D] max-w-sm mx-auto">
              Be the first verified Tokra customer to share your feedback on our fresh vegetables and fruits.
            </p>
          </div>
        ) : (
          <div data-testid="reviews-feed" className="divide-y divide-[#E4DFD3]">
            {reviews.map((rev) => (
              <article key={rev.id} className="py-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="text-sm sm:text-base font-bold text-[#1E2420] truncate">
                      {rev.customerName}
                    </span>
                    {rev.verifiedBuyer && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EBF2EC] text-[#2E7D32] text-[11px] font-semibold">
                        <BadgeCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>Verified</span>
                      </span>
                    )}
                  </div>
                  <time className="text-xs text-[#5B635D] tabular-nums shrink-0">
                    {formatReviewDate(rev.createdAt)}
                  </time>
                </div>

                <div className="flex items-center gap-2">
                  <StarRow rating={rev.rating} />
                  <span className="text-xs font-semibold text-[#5B635D] tabular-nums">
                    {rev.rating}.0
                  </span>
                </div>

                <p className="text-sm text-[#1E2420] leading-relaxed whitespace-pre-line">
                  {rev.comment}
                </p>

                {rev.adminReply && (
                  <div
                    data-testid={`tokra-reply-${rev.id}`}
                    className="ms-3 sm:ms-5 mt-2 border-s-2 border-[#2E7D32] ps-3.5 py-1 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2E7D32]">
                        <CornerDownRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Tokra Reply</span>
                      </span>
                      {rev.repliedAt && (
                        <time className="text-[11px] text-[#5B635D] tabular-nums">
                          {formatReviewDate(rev.repliedAt)}
                        </time>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-[#1E2420] leading-relaxed whitespace-pre-line">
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
