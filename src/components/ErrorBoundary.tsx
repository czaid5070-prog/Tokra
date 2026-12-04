// v2
import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMessage: error.message || 'Unexpected error' };
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'Something went wrong while loading data.';
      if (this.state.errorMessage.toLowerCase().includes('unauthorized') || this.state.errorMessage.toLowerCase().includes('required')) {
        friendly = 'Access denied. Please verify you are signed in with the right account.';
      }
      return (
        <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-2xl border border-stone-200 p-6 shadow-sm text-center space-y-4">
            <h2 className="text-lg font-bold text-[#1A201C]">Notice</h2>
            <p className="text-sm text-[#5C665F]">{friendly}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
                window.location.href = '/';
              }}
              className="w-full py-2.5 px-4 rounded-xl bg-[#15803d] text-white text-sm font-semibold hover:bg-[#166534] transition"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
