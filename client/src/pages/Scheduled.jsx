import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import DashboardLayout from "../components/DashboardLayout.jsx";
import { rowClickProps } from "../components/DetailsModal.jsx";
import {
  JobActionMenu,
  JobDetailActions,
  useJobActions,
} from "../components/JobActions.jsx";
import JobDetails from "../components/JobDetails.jsx";
import Pager from "../components/Pager.jsx";
import { apiJson } from "../lib/api.js";
import {
  formatCount,
  formatDateTime,
  formatDayShort,
  parseDate,
} from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import { recipientLabel } from "../lib/recipientIdentity.js";
import usePagedList from "../lib/usePagedList.js";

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

  const load = useCallback(async () => {
    try {
      const data = await apiJson("/scheduled");
      setUpcoming(data.upcoming || []);
      setCountByDate(data.countByDate || []);
    } catch (err) {
      setError(err.message || t("scheduled.loadFailed"));
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  // Listing a scheduled send with no way to move, change or cancel it is a
  // dead end — the operator had to find the same message again in the queue.
  // Same menu, same endpoints. See `components/JobActions.jsx`.
  // Every pending send, in one column. A schedule with two hundred entries is
  // the normal case for a channel that posts daily.
  const upcomingPage = usePagedList(upcoming, 15);

  const { handlers, dialogs } = useJobActions({
    reload: load,
    onError: setError,
  });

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

        {/* `min-w-0` on the grid children: a grid track is `minmax(auto, 1fr)`,
            and `auto` means min-*content* — so one long unbroken message made
            the whole column wider than the page and every `truncate` below it a
            no-op. The clamp has to be able to resolve against a definite width
            to do anything at all. */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-8">
          <div className="card min-w-0 bg-base-100 shadow-xl card-hover animate-fade-in-up">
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
                  <ul className="menu mt-4 w-full flex-nowrap rounded-lg bg-base-200/50">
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

          <div className="min-w-0 xl:col-span-2">
            <div className="card min-w-0 bg-base-100 shadow-xl card-hover animate-fade-in-up">
              <div className="card-body min-w-0">
                <h2 className="card-title gap-2">
                  <i className="fa-solid fa-list-ol text-warning" />
                  {t("scheduled.upcoming")}
                </h2>
                {upcoming.length > 0 ? (
                  <div className="space-y-4 mt-4">
                    {upcomingPage.visible.map((job) => (
                      <div
                        key={job.job_id}
                        className="card min-w-0 cursor-pointer bg-base-200 hover:bg-base-300 transition-colors animate-fade-in-up"
                        {...rowClickProps(() => openDetails(job))}
                      >
                        <div className="card-body min-w-0 p-4">
                          {/* `min-w-0` on both columns: a flex item defaults to
                              `min-width: auto`, so a long message — Arabic
                              especially, which does not break at spaces the way
                              the truncation assumed — pushed the card wider
                              than the grid and out past the page. */}
                          {/* `items-stretch` while the row is stacked: with
                              `items-start` a column flex container sizes each
                              child to its *max-content* width, so the card grew
                              to fit the longest message and every `truncate`
                              inside it clamped nothing. `items-start` still
                              applies once the two columns sit side by side. */}
                          <div className="flex flex-col items-stretch justify-between gap-4 sm:flex-row sm:items-start">
                            <div className="min-w-0 flex-1">
                              <p className="flex items-center gap-2 text-sm font-semibold">
                                <i className="fa-solid fa-user text-primary shrink-0" />
                                <span className="truncate">
                                  {recipientLabel(job, t)}
                                </span>
                              </p>
                              <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2 text-sm text-base-content/60">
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
                              </div>
                              {/* One line of it, clamped by the box rather
                                  than by a character count: 50 characters of
                                  Arabic and 50 of English are not the same
                                  width, and the details dialog holds the rest. */}
                              {job.text && (
                                <p className="mt-2 truncate text-sm text-base-content/60">
                                  {job.text}
                                </p>
                              )}
                            </div>
                            {/* `shrink-0` only from `sm` up. Below it this
                                block is `w-full` and shares the row with the
                                action menu, so refusing to shrink made its
                                *content* the row's minimum width — and on a
                                320px phone in Arabic, where the date string is
                                longer, that pushed the menu button past the
                                screen edge. */}
                            <div className="flex w-full min-w-0 items-start justify-between gap-2 text-start sm:w-auto sm:shrink-0 sm:justify-end sm:text-end">
                              <div className="min-w-0">
                                {/* `truncate`, not `whitespace-nowrap`. Both
                                    keep the date on one line — which is the
                                    point, a wrapped timestamp is unreadable —
                                    but `truncate` also lets the box get
                                    narrower than its text instead of forcing
                                    everything beside it off the screen. */}
                                <p className="flex min-w-0 items-center justify-start gap-2 text-sm font-semibold sm:justify-end">
                                  <i className="fa-solid fa-clock text-warning shrink-0" />
                                  <span className="truncate">
                                    {formatDateTime(job.schedule_at)}
                                  </span>
                                </p>
                                <p className="text-xs text-base-content/60 mt-1">
                                  <CountdownBadge
                                    scheduleAt={job.schedule_at}
                                  />
                                </p>
                                {/* One row per schedule, so the row itself has
                                    to say when it repeats. The date above is
                                    the next send; this is the one after it. */}
                                {job.nextOccurrenceAt && (
                                  <p className="mt-1 text-xs text-primary">
                                    {t("scheduled.thenOn", {
                                      when: formatDateTime(
                                        job.nextOccurrenceAt,
                                      ),
                                    })}
                                  </p>
                                )}
                                {job.projected && (
                                  <p className="mt-1 text-xs text-primary">
                                    {t("scheduled.projected")}
                                  </p>
                                )}
                              </div>
                              {/* A projected occurrence is not a row the
                                  server holds — it is the next repeat computed
                                  from the series, and there is no job id to
                                  cancel or move. The series itself is the one
                                  above it in this same list. */}
                              {!job.projected && (
                                <JobActionMenu
                                  job={job}
                                  handlers={handlers(job)}
                                />
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                    <Pager {...upcomingPage} onChange={upcomingPage.setPage} />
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

        {dialogs}

        <JobDetails
          modalRef={detailsModal}
          job={details}
          actions={
            details && (
              <JobDetailActions
                job={details}
                handlers={handlers(details)}
                onDone={() => detailsModal.current?.close()}
              />
            )
          }
        />
      </div>
    </DashboardLayout>
  );
}
