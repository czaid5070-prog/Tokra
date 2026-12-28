// Guaranteed GPU-accelerated Top Announcement Marquee powered by Web Animations API (element.animate)
// Silent Luxury 60-30-10 styling: #F8F6F0 base, #2E7D32 accent text, #E4DFD3 hairline, slow calm 48s loop.
import React, { useEffect, useMemo, useRef } from 'react';

interface AnnouncementMarqueeProps {
  text: string;
}

export const AnnouncementMarquee: React.FC<AnnouncementMarqueeProps> = ({ text }) => {
  const trackRef = useRef<HTMLDivElement | null>(null);

  const segments = useMemo(
    () =>
      text
        .split('•')
        .map((segment) => segment.trim())
        .filter(Boolean),
    [text]
  );

  useEffect(() => {
    const el = trackRef.current;
    if (!el || typeof el.animate !== 'function') return;

    const anim = el.animate(
      [
        { transform: 'translate3d(0, 0, 0)' },
        { transform: 'translate3d(-50%, 0, 0)' },
      ],
      {
        duration: 48000,
        iterations: Infinity,
        easing: 'linear',
      }
    );

    return () => {
      anim.cancel();
    };
  }, [text]);

  const renderRepeatedPhrase = (halfKey: string) =>
    [0, 1].map((repeatIdx) => (
      <React.Fragment key={`${halfKey}-rep-${repeatIdx}`}>
        {segments.map((segment, segIdx) => (
          <React.Fragment key={`${halfKey}-rep-${repeatIdx}-seg-${segIdx}`}>
            <span>{segment}</span>
            <span className="text-[rgba(46,125,50,0.4)]" aria-hidden="true">
              •
            </span>
          </React.Fragment>
        ))}
      </React.Fragment>
    ));

  return (
    <div
      role="region"
      aria-label="Store Announcement"
      data-testid="tokra-announcement-bar"
      className="w-full h-[32px] overflow-hidden flex items-center bg-[#F8F6F0] border-b border-[#E4DFD3] text-[#2E7D32] text-[11px] font-medium uppercase tracking-[0.08em] no-print select-none"
    >
      <div
        ref={trackRef}
        data-testid="tokra-marquee-track"
        className="flex flex-nowrap items-center w-max will-change-transform"
      >
        <div className="flex shrink-0 items-center whitespace-nowrap gap-[32px] pr-[32px]">
          {renderRepeatedPhrase('half-a')}
        </div>
        <div
          className="flex shrink-0 items-center whitespace-nowrap gap-[32px] pr-[32px]"
          aria-hidden="true"
        >
          {renderRepeatedPhrase('half-b')}
        </div>
      </div>
    </div>
  );
};

export default AnnouncementMarquee;
