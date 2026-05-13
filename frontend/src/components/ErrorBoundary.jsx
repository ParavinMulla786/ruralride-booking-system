import { Component } from "react";

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    console.error("RuralRide UI error", error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto mt-6 w-full max-w-2xl rounded-xl border border-red-200 bg-red-50 p-5 text-red-900">
          <h2 className="font-bold">Something went wrong</h2>
          <p className="mt-1 text-sm">Please refresh the page. Your account and ride data are safe on the server.</p>
          <button className="btn-primary mt-3" onClick={() => window.location.reload()}>Refresh</button>
        </div>
      );
    }
    return this.props.children;
  }
}
