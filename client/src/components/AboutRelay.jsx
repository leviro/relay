import { useId } from "react";
import { useTranslation } from "../lib/i18n.jsx";

const buildInfo = import.meta.env.RELAY_BUILD_INFO;
const ABOUT_FACTS = [
  {
    key: "settings.aboutVersion",
    icon: "fa-solid fa-code-branch text-primary",
    value: buildInfo.version,
  },
  {
    key: "settings.aboutBaileys",
    icon: "fa-brands fa-whatsapp text-success",
    value: `v${buildInfo.baileys}`,
  },
  {
    key: "settings.aboutFramework",
    icon: "fa-brands fa-node-js text-lime-500",
    value: `Express ${buildInfo.express}`,
  },
  {
    key: "settings.aboutDatabase",
    icon: "fa-solid fa-database text-info",
    value: "MongoDB",
  },
];

export default function AboutRelay() {
  const { t } = useTranslation();
  const headingId = useId();

  return (
    <section
      aria-labelledby={headingId}
      className="card bg-base-100 shadow-xl card-hover animate-fade-in-up"
    >
      <div className="card-body">
        <h2 id={headingId} className="card-title gap-2">
          <i
            className="fa-solid fa-circle-info text-primary"
            aria-hidden="true"
          />
          {t("settings.aboutTitle")}
        </h2>
        <p className="text-base-content/70 mt-4">{t("settings.aboutBody")}</p>
        <dl className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
          {ABOUT_FACTS.map((fact) => (
            <div
              key={fact.key}
              className="stat min-w-0 rounded-lg bg-base-200/50 p-3 sm:p-4"
            >
              <dt className="stat-title whitespace-normal text-xs">
                {t(fact.key)}
              </dt>
              <dd className="stat-value flex min-w-0 items-center gap-2 whitespace-normal text-lg">
                <i className={`${fact.icon} shrink-0`} aria-hidden="true" />
                <bdi dir="ltr" className="min-w-0 wrap-anywhere">
                  {fact.value}
                </bdi>
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-base-content/60 mt-4 text-center">
          🔒 {t("settings.aboutSelfHosted")}
        </p>
      </div>
    </section>
  );
}
