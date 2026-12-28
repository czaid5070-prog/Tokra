// Ultra-light 100% flat hairline shimmer loading skeletons (zero shadows, zero boxed cards — Silent Luxury 60-30-10)
import React from 'react';

export const FlatKpiSkeleton: React.FC = () => (
  <div
    aria-hidden="true"
    className="grid grid-cols-3 divide-x divide-[#E4DFD3] border-b border-[#E4DFD3]"
  >
    {[0, 1, 2].map((i) => (
      <div key={i} className="px-3 first:pl-0 last:pr-0 py-4 space-y-2">
        <div className="h-2.5 w-14 rounded-full tokra-shimmer" />
        <div className="h-5 w-20 rounded-md tokra-shimmer" />
        <div className="h-2.5 w-16 rounded-full tokra-shimmer" />
      </div>
    ))}
  </div>
);

export const FlatListSkeleton: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div aria-hidden="true" className="divide-y divide-[#E4DFD3]">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="py-4 space-y-2.5">
        <div className="flex items-center justify-between gap-4">
          <div className="h-4 w-40 rounded-md tokra-shimmer" />
          <div className="h-4 w-16 rounded-md tokra-shimmer" />
        </div>
        <div className="h-3 w-2/3 rounded-full tokra-shimmer" />
        <div className="h-3 w-1/3 rounded-full tokra-shimmer" />
      </div>
    ))}
  </div>
);

export const FlatPanelSkeleton: React.FC<{ withKpis?: boolean; rows?: number }> = ({
  withKpis = true,
  rows = 4,
}) => (
  <div aria-hidden="true" className="w-full py-4 space-y-4">
    <div className="space-y-2 pb-3 border-b border-[#E4DFD3]">
      <div className="h-2.5 w-20 rounded-full tokra-shimmer" />
      <div className="h-6 w-48 rounded-md tokra-shimmer" />
      <div className="h-3 w-56 rounded-full tokra-shimmer" />
    </div>
    {withKpis && <FlatKpiSkeleton />}
    <FlatListSkeleton rows={rows} />
  </div>
);
