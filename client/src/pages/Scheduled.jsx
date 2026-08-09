import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import DashboardLayout from "../components/DashboardLayout.jsx";
import { rowClickProps } from "../components/DetailsModal.jsx";
import JobDetails from "../components/JobDetails.jsx";
import { apiJson } from "../lib/api.js";
import {
  formatCount,
  formatDateTime,
  formatDayShort,
  parseDate,
} from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import { recipientIdentity } from "../lib/recipientIdentity.js";

const typeIcon = {
  text: "fa-message",
  image: "fa-image",
  video: "fa-video",
  audio: "fa-music",
};

function CountdownBadge({ scheduleAt }) {
  const { t } = useTranslation();
  const target = parseDate(scheduleAt);
  if (!target) {
    return (
      <span className="badge badge-ghost badge-sm">
        {t("scheduled.noSchedule")}
      </span>
    );
  }
  const diff = target.getTime() - Date.now();
  if (diff <= 0) {
    return (
      <span className="badge badge-info badge-sm gap-1">
        <i className="fa-solid fa-spinner fa-spin" />
        {t("scheduled.processingSoon")}
      </span>
    );
  }
  const hours = Math.floor(diff / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  return (
    <span className="badge badge-ghost badge-sm">
      <i className="fa-solid fa-hourglass-half me-1" />
      {hours > 0
        ? t("scheduled.inHoursMinutes", { hours, minutes: mins })
        : t("scheduled.inMinutes", { count: mins })}
    </span>
  );
}

/** How many upcoming dates the overview lists before deferring to the calendar. */
const OVERVIEW_DAYS = 10;

export default function Scheduled() {
  const { t } = useTranslation();
  const detailsModal = useRef(null);
  const [details, setDetails] = useState(null);
  const [upcoming, setUpcoming] = useState([]);
  const [countByDate, setCountByDate] = useState([]);
  const [error, setError] = useState(null);

  function openDetails(job) {
    setDetails(job);
    detailsModal.current?.showModal();
  }

  useEffect(() => {
    async function load() {
      try {
        const data = await apiJson("/scheduled");
        setUpcoming(data.upcoming || []);
        setCountByDate(data.countByDate || []);
      } catch (err) {
        setError(err.message || t("scheduled.loadFailed"));
      }
    }
    load();
  }, [t]);

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 flex flex-col items-start justify-between gap-4 sm:mb-8 sm:flex-row sm:items-center">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <i className="fa-solid fa-clock text-primary" />
              {t("scheduled.title")}
            </h1>
            <p className="text-base-content/60 mt-1">
              {t("scheduled.subtitle")}
            </p>
          </div>
          <Link
            to="/compose"
            className="btn btn-primary w-full gap-2 sm:w-auto"
          >
            <i className="fa-solid fa-plus" />
            {t("scheduled.scheduleNew")}
          </Link>
        </div>

        {error && (
          <div className="alert alert-error mb-6">
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-8">
          <div className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
            <div className="card-body">
              <h2 className="card-title gap-2">
                <i className="fa-solid fa-calendar-days text-info" />
                {t("scheduled.overview")}
              </h2>
              {countByDate.length > 0 ? (
                <>
                  {/* A summary, not an index: a weekly schedule produces a
                      year of dates, and the calendar link below is where the
                      rest belongs. */}
                  <ul className="menu mt-4 bg-base-200/50 rounded-lg">
                    {countByDate.slice(0, OVERVIEW_DAYS).map((item) => (
                      <li key={item.date}>
                        <div className="flex justify-between items-center">
                          <span className="flex items-center gap-2">
                            <i className="fa-solid fa-calendar-day text-primary" />
                            {formatDayShort(item.date)}
                          </span>
                          <span className="badge badge-primary">
                            {formatCount(item.count)}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                  {countByDate.length > OVERVIEW_DAYS && (
                    <p className="mt-2 text-xs text-base-content/50">
                      {t("scheduled.moreDates", {
                        count: countByDate.length - OVERVIEW_DAYS,
                      })}
                    </p>
                  )}
                  <div className="card-actions justify-end mt-4">
                    <Link to="/calendar" className="btn btn-ghost btn-sm gap-2">
                      <i className="fa-solid fa-calendar" />
                      {t("scheduled.viewCalendar")}
                    </Link>
                  </div>
                </>
              ) : (
                <div className="text-center py-8 text-base-content/60">
                  <i className="fa-solid fa-calendar-xmark text-4xl opacity-30 mb-4" />
                  <p className="text-sm">{t("scheduled.nothingToSummarize")}</p>
                </div>
              )}
            </div>
          </div>

          <div className="xl:col-span-2">
            <div className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
              <div className="card-body">
                <h2 className="card-title gap-2">
                  <i className="fa-solid fa-list-ol text-warning" />
                  {t("scheduled.upcoming")}
                </h2>
                {upcoming.length > 0 ? (
                  <div className="space-y-4 mt-4">
                    {upcoming.map((job) => (
                      <div
                        key={job.job_id}
                        className="card cursor-pointer bg-base-200 hover:bg-base-300 transition-colors animate-fade-in-up"
                        {...rowClickProps(() => openDetails(job))}
                      >
                        <div className="card-body p-4">
                          <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
                            <div className="flex-1">
                              <p className="font-semibold font-mono text-sm flex items-center gap-2">
                                <i className="fa-solid fa-user text-primary" />
                                {recipientIdentity(job).primary}
                              </p>
                              <p className="text-sm text-base-content/60 mt-2 flex items-center gap-2">
                                <span className="badge badge-sm badge-outline gap-1">
                                  <i
                                    className={`fa-solid ${typeIcon[job.type] || "fa-message"}`}
                                  />
                                  {t(`messageType.${job.type}`, {
                                    defaultValue: job.type,
                                  })}
                                </span>
                                {job.recurrence && (
                                  <span className="badge badge-sm badge-primary gap-1 capitalize">
                                    <i className="fa-solid fa-repeat" />
                                    {t(`recurrence.${job.recurrence}`, {
                                      defaultValue: job.recurrence,
                                    })}
                                  </span>
                                )}
                                {job.text && (
                                  <span className="truncate max-w-xs">
                                    {job.text.substring(0, 50)}
                                    {job.text.length > 50 ? "..." : ""}
                                  </span>
                                )}
                              </p>
                            </div>
                            <div className="shrink-0 text-start sm:text-end">
                              <p className="flex items-center justify-start gap-2 text-sm font-semibold sm:justify-end">
                                <i className="fa-solid fa-clock text-warning" />
                                {formatDateTime(job.schedule_at)}
                              </p>
                              <p className="text-xs text-base-content/60 mt-1">
                                <CountdownBadge scheduleAt={job.schedule_at} />
                              </p>
                              {/* One row per schedule, so the row itself has
                                  to say when it repeats. The date above is the
                                  next send; this is the one after it. */}
                              {job.nextOccurrenceAt && (
                                <p className="mt-1 text-xs text-primary">
                                  {t("scheduled.thenOn", {
                                    when: formatDateTime(job.nextOccurrenceAt),
                                  })}
                                </p>
                              )}
                              {job.projected && (
                                <p className="mt-1 text-xs text-primary">
                                  {t("scheduled.projected")}
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-12 text-base-content/60">
                    <i className="fa-solid fa-calendar-xmark text-6xl opacity-30 mb-4" />
                    <p className="text-xl">{t("dashboard.noScheduled")}</p>
                    <p className="text-sm mt-2 opacity-70">
                      {t("scheduled.emptyHint")}
                    </p>
                    <Link to="/compose" className="btn btn-primary mt-4 gap-2">
                      <i className="fa-solid fa-plus" />
                      {t("dashboard.scheduleMessage")}
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <JobDetails modalRef={detailsModal} job={details} />
      </div>
    </DashboardLayout>
  );
}
