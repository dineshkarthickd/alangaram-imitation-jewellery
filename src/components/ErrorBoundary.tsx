import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Unhandled application error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full flex flex-col items-center justify-center bg-[#FAF8F5] text-[#3F3A36] px-6 text-center">
          <div className="max-w-md w-full bg-white/80 backdrop-blur-md border border-[#3F3A36]/10 rounded-2xl p-8 md:p-10 shadow-sm">
            <img
              src="/Mock-Images/logo.webp"
              alt="Alangaram Logo"
              className="w-16 h-auto object-contain mx-auto mb-5"
            />
            <h1 className="font-serif text-2xl md:text-3xl text-[#3F3A36] mb-3">
              Something went wrong.
            </h1>
            <p className="text-xs md:text-sm text-[#3F3A36]/70 mb-6 font-light leading-relaxed">
              We encountered an unexpected issue displaying this page. Please reload to continue.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-luxury btn-luxury-solid px-8 py-3 text-xs md:text-sm"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
