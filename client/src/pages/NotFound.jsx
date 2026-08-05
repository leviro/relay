import { Link } from "react-router-dom";
import { useTranslation } from "../lib/i18n.jsx";

export default function NotFound() {
  const { t } = useTranslation();

  return (
    <div className="min-h-dvh flex items-center justify-center bg-base-200 px-4">
      <div className="card w-full max-w-md bg-base-100 shadow-xl">
        <div className="card-body items-center text-center">
          <i className="fa-solid fa-compass text-6xl text-primary/40 mb-2" />
          <h1 className="text-3xl font-bold">404</h1>
          <p className="text-base-content/60">{t("notFound.body")}</p>
          <Link to="/" className="btn btn-primary mt-4 gap-2">
            <i className="fa-solid fa-house" />
            {t("notFound.back")}
          </Link>
        </div>
      </div>
    </div>
  );
}
