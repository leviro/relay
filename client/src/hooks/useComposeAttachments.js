import { useCallback, useRef, useState } from "react";

/**
 * Everything Compose knows about the files being sent.
 *
 * Seven pieces of state moved here as one, because they are one thing: the
 * attachment list, the gallery picks, the save-to-gallery flag, the lightbox
 * target, and the three maps the audio scrubber needs. They were interleaved
 * with the recipient and scheduling state in the page, which made it hard to
 * see that removing an attachment has to touch four of them at once — and easy
 * to forget one, which is how a stale audio progress bar ends up attached to a
 * different file after a removal.
 *
 * The object-URL discipline is the reason this is a hook rather than a
 * reducer: every preview is an `URL.createObjectURL`, and every one has to be
 * revoked when its file goes away or the tab leaks the whole file until reload.
 * Keeping the create and the revoke in the same file is what makes that
 * checkable.
 *
 * @param {object} options
 * @param {string} options.messageType the current media kind
 * @param {(caption: string) => void} options.onClearCaption
 */
export function useComposeAttachments({ messageType, onClearCaption }) {
  /** @type {[Array<{uid: string, file: File, preview: string|null}>, Function]} */
  const [mediaFiles, setMediaFiles] = useState([]);
  const [galleryPicks, setGalleryPicks] = useState([]);
  const [saveToGallery, setSaveToGallery] = useState(false);
  const [viewingMedia, setViewingMedia] = useState(null);

  const [audioPlaying, setAudioPlaying] = useState(null);
  const [audioProgress, setAudioProgress] = useState({});
  const [audioDuration, setAudioDuration] = useState({});
  const audioElementRef = useRef(null);

  const stopAudioPreview = useCallback(() => {
    audioElementRef.current?.pause();
    audioElementRef.current = null;
    setAudioPlaying(null);
  }, []);

  const clearAllMedia = useCallback(() => {
    stopAudioPreview();
    setAudioProgress({});
    setAudioDuration({});
    setMediaFiles((current) => {
      for (const f of current) {
        if (f.preview) URL.revokeObjectURL(f.preview);
      }
      return [];
    });
    onClearCaption("");
  }, [onClearCaption, stopAudioPreview]);

  const removeMedia = useCallback((index) => {
    // The scrubber is keyed by index, so the playing clip has to be stopped
    // before the list shifts underneath it.
    setAudioPlaying((playing) => {
      if (playing === index) {
        audioElementRef.current?.pause();
        audioElementRef.current = null;
        return null;
      }
      return playing;
    });
    setMediaFiles((current) => {
      const file = current[index];
      if (file?.preview) URL.revokeObjectURL(file.preview);
      return current.filter((_, i) => i !== index);
    });
    setAudioProgress((p) => {
      const next = { ...p };
      delete next[index];
      return next;
    });
    setAudioDuration((d) => {
      const next = { ...d };
      delete next[index];
      return next;
    });
  }, []);

  /**
   * @param {Iterable<File>} files
   * @param {string} [kindOverride] the media kind these files are being added
   *   *as*, when the caller is changing it in the same tick. `messageType`
   *   here is whatever it was on the render this callback was created for, so
   *   a `setMessageType()` immediately followed by `addFiles()` would build
   *   previews for the previous kind — an imported image share with no
   *   thumbnail.
   */
  const addFiles = useCallback(
    (files, kindOverride) => {
      const kind = kindOverride ?? messageType;
      const additions = Array.from(files).map((file) => ({
        // Stable identity so React keys survive removal and reordering — the
        // list is keyed on this, while `removeMedia` still works by index.
        uid: `${file.name}-${file.size}-${file.lastModified}-${Math.random()
          .toString(36)
          .slice(2, 8)}`,
        file,
        // Only the kinds that can actually be shown get an object URL; a
        // document preview would allocate one nothing ever reads.
        preview: ["image", "video", "audio"].includes(kind)
          ? URL.createObjectURL(file)
          : null,
      }));
      setMediaFiles((current) => [...current, ...additions]);
    },
    [messageType],
  );

  const handleFileChange = useCallback(
    (event) => {
      addFiles(event.target.files);
      // Reset the input, or picking the same file twice in a row is a no-op:
      // the `change` event does not fire when the value has not changed.
      event.target.value = "";
    },
    [addFiles],
  );

  const viewMedia = useCallback((file, type) => {
    setViewingMedia({ type, src: file.preview });
  }, []);

  const toggleAudioPreview = useCallback(
    (file, index) => {
      if (audioPlaying === index && audioElementRef.current) {
        audioElementRef.current.pause();
        setAudioPlaying(null);
        return;
      }
      stopAudioPreview();
      const audio = new Audio(file.preview);
      audioElementRef.current = audio;
      setAudioPlaying(index);
      audio.addEventListener("timeupdate", () => {
        if (audio.duration) {
          setAudioProgress((p) => ({
            ...p,
            [index]: (audio.currentTime / audio.duration) * 100,
          }));
          setAudioDuration((d) => ({ ...d, [index]: audio.currentTime }));
        }
      });
      audio.addEventListener("ended", () => {
        setAudioPlaying(null);
        setAudioProgress((p) => ({ ...p, [index]: 0 }));
        setAudioDuration((d) => ({ ...d, [index]: 0 }));
      });
      audio.play();
    },
    [audioPlaying, stopAudioPreview],
  );

  /** Uploads and gallery picks are one attachment as far as the send goes. */
  const attachmentCount = mediaFiles.length + galleryPicks.length;

  return {
    mediaFiles,
    galleryPicks,
    setGalleryPicks,
    saveToGallery,
    setSaveToGallery,
    viewingMedia,
    setViewingMedia,
    attachmentCount,
    addFiles,
    handleFileChange,
    removeMedia,
    clearAllMedia,
    viewMedia,
    audioPlaying,
    audioProgress,
    audioDuration,
    toggleAudioPreview,
    stopAudioPreview,
  };
}

export default useComposeAttachments;
