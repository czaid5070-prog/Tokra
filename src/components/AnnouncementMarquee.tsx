// Guaranteed GPU-accelerated Top Announcement Marquee powered by Web Animations API (element.animate)
// Immune to CSS purging, mobile sticky :hover taps, and OS reduced-motion stylesheet overrides.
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
        duration: 22000,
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
            <span className="text-[rgba(168,124,40,0.45)]" aria-hidden="true">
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
      className="w-full h-[30px] overflow-hidden flex items-center bg-[linear-gradient(90deg,#F6FAF7_0%,#EFF6F1_100%)] border-b border-[#E2EDE6] text-[#A87C28] text-[10.5px] font-normal uppercase tracking-[0.09em] no-print select-none"
    >
      <div
        ref={trackRef}
        data-testid="tokra-marquee-track"
        className="flex flex-nowrap items-center w-max will-change-transform"
      >
        <div className="flex shrink-0 items-center whitespace-nowrap gap-[28px] pr-[28px]">
          {renderRepeatedPhrase('half-a')}
        </div>
        <div
          className="flex shrink-0 items-center whitespace-nowrap gap-[28px] pr-[28px]"
          aria-hidden="true"
        >
          {renderRepeatedPhrase('half-b')}
        </div>
      </div>
    </div>
  );
};

export default AnnouncementMarquee;
