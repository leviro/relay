import { Link } from "react-router-dom";

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-base-200 px-4">
      <div className="card w-full max-w-md bg-base-100 shadow-xl">
        <div className="card-body items-center text-center">
          <i className="fa-solid fa-compass text-6xl text-primary/40 mb-2" />
          <h1 className="text-3xl font-bold">404</h1>
          <p className="text-base-content/60">Page not found.</p>
          <Link to="/" className="btn btn-primary mt-4 gap-2">
            <i className="fa-solid fa-house" />
            Back to Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
