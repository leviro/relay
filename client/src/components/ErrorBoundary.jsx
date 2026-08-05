import { Component } from "react";

/**
 * Catches render-time errors so one broken page doesn't blank the whole app.
 *
 * Without a boundary anywhere in the tree, React unmounts the entire root on an
 * uncaught render error: the user gets a white screen with no message, no way
 * back, and nothing in the UI to say what happened. That is the failure mode
 * for any `undefined.map()` in any page — and every page here renders data
 * fetched from the API, so a shape that changed server-side takes the app down
 * rather than one route.
 *
 * This has to be a class: `componentDidCatch`/`getDerivedStateFromError` have
 * no hook equivalent.
 *
 * @param {object} props
 * @param {import("react").ReactNode} props.children
 * @param {string} [props.title]
 * @param {() => void} [props.onReset] extra work to do when the user retries
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.reset = this.reset.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // The browser console is the only sink the SPA has; keeping the component
    // stack makes an otherwise anonymous minified trace locatable.
    console.error("Unhandled render error", error, info?.componentStack);
  }

  reset() {
    this.setState({ error: null });
    this.props.onReset?.();
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="flex min-h-72 items-center justify-center p-6">
        <div
          role="alert"
          className="card w-full max-w-lg border border-error/30 bg-base-100 shadow-xl"
        >
          <div className="card-body items-center text-center">
            <i className="fa-solid fa-triangle-exclamation text-4xl text-error" />
            <h2 className="card-title">
              {this.props.title || "This page failed to load"}
            </h2>
            <p className="text-sm text-base-content/70">
              Something in this view broke while rendering. The rest of the app
              is still working — try again, or move to another page.
            </p>
            {/* The message is the one clue a user can pass on in a bug report,
                so it is shown rather than swallowed. */}
            <pre className="mt-2 max-h-32 w-full overflow-auto whitespace-pre-wrap break-words rounded-box bg-base-200 p-3 text-left font-mono text-xs">
              {String(error.message || error)}
            </pre>
            <div className="card-actions mt-2">
              <button
                type="button"
                className="btn btn-primary gap-2"
                onClick={this.reset}
              >
                <i className="fa-solid fa-rotate" />
                Try again
              </button>
              <button
                type="button"
                className="btn btn-ghost gap-2"
                onClick={() => window.location.reload()}
              >
                Reload the app
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
