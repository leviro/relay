import { useTranslation } from "../../lib/i18n.jsx";
import WhatsAppAvatar from "../WhatsAppAvatar.jsx";

/**
 * WhatsApp's own channel directory, as cards rather than a table.
 *
 * Cards because a channel is mostly a picture and a name — the fields a table
 * would give columns to (id, invite code, created-at) are exactly the ones
 * that belong in the details dialog.
 *
 * @param {object} props
 * @param {object[]} props.channels
 * @param {boolean} props.loading
 * @param {(channel: object) => void} props.onSelect
 */
export default function ChannelGrid({ channels, loading, onSelect }) {
  const { t } = useTranslation();

  if (loading) {
    return (
      <div className="w-full">
        <div className="p-8 text-center text-base-content/50">
          <span className="loading loading-spinner loading-lg" />
          <p className="mt-2">{t("contacts.loadingChannels")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {channels.map((channel) => (
          <div
            role="button"
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                event.currentTarget.click();
              }
            }}
            key={channel.jid}
            className="card bg-base-200 hover:bg-base-300 transition-colors cursor-pointer border border-base-content/5"
            onClick={() => onSelect(channel)}
          >
            <div className="card-body p-4 flex-row gap-4 items-center">
              <WhatsAppAvatar
                image={channel.avatarUrl}
                name={channel.name}
                connected
                className="size-12 text-xl"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-lg truncate">{channel.name}</h3>
                  {channel.isVerified && (
                    <i className="fa-solid fa-circle-check text-success text-xs" />
                  )}
                </div>
                <div className="flex gap-2 text-xs opacity-70">
                  <span className="badge badge-sm badge-outline">
                    {t(`channelRole.${channel.role}`, {
                      defaultValue: channel.role,
                    })}
                  </span>
                  {channel.subscriberCount > 0 && (
                    <span>
                      {t("contacts.subsShort", {
                        count: channel.subscriberCount,
                      })}
                    </span>
                  )}
                </div>
              </div>
              <div>
                <i className="fa-solid fa-chevron-right opacity-30" />
              </div>
            </div>
          </div>
        ))}
      </div>
      {channels.length === 0 && (
        <div className="text-center py-12 opacity-50">
          <i className="fa-solid fa-bullhorn text-4xl mb-4 opacity-30 block" />
          {t("contacts.noChannels")}
        </div>
      )}
    </div>
  );
}
