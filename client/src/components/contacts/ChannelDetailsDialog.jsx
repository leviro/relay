import { formatDateTime } from "../../lib/date.js";
import { useTranslation } from "../../lib/i18n.jsx";
import ModalBackdrop from "../ModalBackdrop.jsx";
import WhatsAppAvatar from "../WhatsAppAvatar.jsx";

/**
 * Everything about a channel that did not fit on its card.
 *
 * @param {object} props
 * @param {import("react").RefObject<HTMLDialogElement>} props.modalRef
 * @param {object|null} props.channel
 * @param {(message: string, tone: string) => void} props.notify
 */
export default function ChannelDetailsDialog({ modalRef, channel, notify }) {
  const { t } = useTranslation();
  const inviteUrl = channel?.inviteCode
    ? `https://whatsapp.com/channel/${channel.inviteCode}`
    : null;

  return (
    <dialog ref={modalRef} className="modal modal-bottom sm:modal-middle">
      <div className="modal-box max-w-lg">
        <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
          <i className="fa-solid fa-bullhorn text-primary" />
          {t("contacts.channelDetails")}
        </h3>
        {channel && (
          <div className="py-2 space-y-4">
            <div className="flex items-center gap-4 p-4 bg-base-200 rounded-lg">
              <WhatsAppAvatar
                image={channel.avatarUrl}
                name={channel.name}
                connected
                className="size-16 text-2xl"
              />
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-xl">{channel.name}</h3>
                  {channel.isVerified && (
                    <i className="fa-solid fa-circle-check text-success" />
                  )}
                </div>
                <div className="flex flex-wrap gap-2 mt-1">
                  <span className="badge badge-primary">
                    {t(`channelRole.${channel.role}`, {
                      defaultValue: channel.role,
                    })}
                  </span>
                  {channel.subscriberCount > 0 && (
                    <span className="badge badge-ghost">
                      {t("contacts.subscribers", {
                        count: channel.subscriberCount,
                      })}
                    </span>
                  )}
                  {channel.isMuted && (
                    <span className="badge badge-warning gap-1">
                      <i className="fa-solid fa-bell-slash text-xs" />
                      {t("contacts.muted")}
                    </span>
                  )}
                </div>
              </div>
            </div>
            {channel.description && (
              <div className="p-3 bg-base-200 rounded-lg">
                <div className="text-xs uppercase opacity-50 mb-2">
                  {t("contacts.description")}
                </div>
                {/* `break-words`: a channel description is mostly links, and
                    a URL has no space in it to wrap at — so `pre-wrap` alone
                    ran every `https://whatsapp.com/channel/0029Va…` straight
                    off the edge of the dialog, clipping the half that
                    identifies which channel it points at. */}
                <p className="whitespace-pre-wrap break-words text-sm">
                  {channel.description}
                </p>
              </div>
            )}
            <div className="flex items-center gap-3 p-3 bg-base-200 rounded-lg">
              <i className="fa-solid fa-fingerprint text-info" />
              <div className="flex-1 min-w-0">
                <div className="text-xs uppercase opacity-50">
                  {t("contacts.channelId")}
                </div>
                {/* Truncated, not wrapped: the JID is an 18-digit id plus a
                    suffix, and letting it wrap to three lines pushed the rest of
                    the dialog down for a value nobody reads by eye. The copy
                    button hands over the whole thing. */}
                <span
                  className="block truncate font-mono text-sm"
                  dir="ltr"
                  title={channel.jid}
                >
                  {channel.jid}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-ghost btn-square"
                aria-label={t("contacts.copyChannelId")}
                title={t("contacts.copyChannelId")}
                onClick={() => {
                  navigator.clipboard.writeText(channel.jid);
                  notify(t("contacts.idCopied"), "success");
                }}
              >
                <i className="fa-solid fa-copy" />
              </button>
            </div>
            {inviteUrl && (
              <div className="flex items-center gap-3 p-3 bg-base-200 rounded-lg">
                <i className="fa-solid fa-link text-success" />
                <div className="flex-1 min-w-0">
                  <div className="text-xs uppercase opacity-50">
                    {t("contacts.inviteLink")}
                  </div>
                  <a
                    href={inviteUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="link link-primary text-sm break-all"
                  >
                    {`whatsapp.com/channel/${channel.inviteCode}`}
                  </a>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost btn-square"
                  aria-label={t("contacts.copyInviteLink", {
                    defaultValue: t("contacts.inviteLink"),
                  })}
                  onClick={() => {
                    navigator.clipboard.writeText(inviteUrl);
                    notify(t("contacts.linkCopied"), "success");
                  }}
                >
                  <i className="fa-solid fa-copy" />
                </button>
              </div>
            )}
            {channel.createdAt && (
              <div className="flex items-center gap-3 p-3 bg-base-200 rounded-lg">
                <i className="fa-solid fa-calendar-plus text-warning" />
                <div>
                  <div className="text-xs uppercase opacity-50">
                    {t("contacts.addedToDb")}
                  </div>
                  <span className="text-sm">
                    {formatDateTime(channel.createdAt)}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
        <div className="modal-action">
          {inviteUrl && (
            <a
              href={inviteUrl}
              target="_blank"
              rel="noreferrer"
              className="btn btn-success gap-2"
            >
              <i className="fa-brands fa-whatsapp" />
              {t("contacts.openInWhatsApp")}
            </a>
          )}
          <button
            type="button"
            className="btn btn-ghost gap-2"
            onClick={() => modalRef.current?.close()}
          >
            <i className="fa-solid fa-xmark" />
            {t("common.close")}
          </button>
        </div>
      </div>
      <ModalBackdrop
        modalRef={modalRef}
        label={t("contacts.closeChannelDetails")}
      />
    </dialog>
  );
}
