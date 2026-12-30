// Cohesive 3-step top progress indicator shared across Cart, Checkout, and Order Confirmed popups
import React from 'react';
import { Check, ChevronRight } from 'lucide-react';

export type CheckoutFlowStep = 1 | 2 | 3;

interface CheckoutStepperProps {
  activeStep: CheckoutFlowStep;
}

const STEPS: Array<{ num: CheckoutFlowStep; label: string }> = [
  { num: 1, label: 'Cart' },
  { num: 2, label: 'Checkout' },
  { num: 3, label: 'Order placed' },
];

export const CheckoutStepper: React.FC<CheckoutStepperProps> = ({ activeStep }) => {
  return (
    <nav
      aria-label="Order progress"
      data-testid="checkout-progress-stepper"
      className="px-4 sm:px-6 py-2.5 bg-[#F8F6F0] border-b border-[#EAE4D8] shrink-0"
    >
      <ol className="flex items-center justify-center gap-1.5 sm:gap-3 text-[11px] sm:text-xs">
        {STEPS.map((step, index) => {
          const isCompleted = step.num < activeStep;
          const isActive = step.num === activeStep;
          return (
            <li key={step.num} className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
              <div
                aria-current={isActive ? 'step' : undefined}
                className="inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 transition-colors ${
                    isActive
                      ? 'bg-[#2E7D32] text-[#F8F6F0]'
                      : isCompleted
                      ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]/30'
                      : 'bg-[#FFFFFF] text-[#5B635D] border border-[#CFC8B8]'
                  }`}
                >
                  {isCompleted ? <Check className="w-3 h-3 stroke-[2.6]" aria-hidden="true" /> : step.num}
                </span>
                <span
                  className={`font-semibold ${
                    isActive
                      ? 'text-[#1E2420] font-bold'
                      : isCompleted
                      ? 'text-[#2E7D32]'
                      : 'text-[#5B635D]'
                  }`}
                >
                  {step.label}
                </span>
              </div>
              {index < STEPS.length - 1 && (
                <ChevronRight className="w-3.5 h-3.5 text-[#CFC8B8] shrink-0" aria-hidden="true" />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};

export default CheckoutStepper;
