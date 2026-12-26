import { useEffect, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { Camera, ImagePlus, X } from "lucide-react";
import { ConfirmActionButton } from "../appShell/ConfirmActionButton";
import { friendlyDate, localToday } from "../appShell/dates";
import { useI18n } from "../i18n/react";
import { captureIntentLabel } from "./intents";
import type { MealEntry } from "./meals";
import { retainTemporaryScan, type TemporaryScan } from "./media";
import type { UploadQueueItem } from "./upload";

type PreviewUrls = Readonly<Record<string, string>>;

function MediaPanel({ title, hint, children }: Readonly<{ title: string; hint: string; children: ReactNode }>) {
  return (
    <article className="panel">
      <div className="panel-heading">
        <h2>{title}</h2>
      </div>
      <p className="field-help">{hint}</p>
      {children}
    </article>
  );
}

function ChoosePhotos({ id, label, onChoose }: Readonly<{ id: string; label: string; onChoose: (files: File[]) => void }>) {
  const { t } = useI18n();
  return (
    <label className="meal-file-action" htmlFor={id}>
      <ImagePlus size={18} aria-hidden="true" />
      <span>{t("meal.choosePhoto")}</span>
      <input
        id={id}
        aria-label={label}
        accept="image/*"
        multiple
        type="file"
        onChange={(event) => {
          onChoose(Array.from(event.target.files ?? []));
          // The same photo can be picked again after it was removed.
          event.target.value = "";
        }}
      />
    </label>
  );
}

function PhotoThumb({ url, name }: Readonly<{ url?: string; name: string }>) {
  const { t } = useI18n();
  return (
    <span className="photo-thumb">
      {url ? <img src={url} alt={t("scan.previewAlt", { name })} /> : <span>{t("scan.noPreview")}</span>}
    </span>
  );
}

/** Object URLs for photos that are picked but not saved yet. */
function useFilePreviews(files: readonly File[]): string[] {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const create = window.URL.createObjectURL?.bind(window.URL);
    const revoke = window.URL.revokeObjectURL?.bind(window.URL);
    const next = create ? files.map((file) => create(file)) : [];
    setUrls(next);
    return () => { if (revoke) next.forEach((url) => revoke(url)); };
  }, [files]);
  return urls;
}

type MealCapturePanelProps = Readonly<{
  meals: MealEntry[];
  previewUrls: PreviewUrls;
  mealOccurredAt: string;
  mealNote: string;
  mealPhotoFiles: File[];
  mealError: string;
  mealSavedMessage: string;
  isCameraOpen: boolean;
  cameraError: string;
  cameraVideoRef: RefObject<HTMLVideoElement>;
  onMealTimeChange: (value: string) => void;
  onMealNoteChange: (value: string) => void;
  onAppendPhotos: (files: File[]) => void;
  onRemovePhoto: (file: File) => void;
  onOpenCamera: () => Promise<void>;
  onCapturePhoto: () => void;
  onStopCamera: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onDeleteMeal: (meal: MealEntry) => void;
}>;

export function MealCapturePanel(props: MealCapturePanelProps) {
  const { t } = useI18n();
  const { mealPhotoFiles, cameraVideoRef } = props;
  const pickedUrls = useFilePreviews(mealPhotoFiles);
  return (
    <MediaPanel title={t("meal.panelTitle")} hint={t("meal.hint")}>
      <form className="meal-form" onSubmit={props.onSubmit}>
        <label>
          <span>{t("meal.time")}</span>
          <input required type="datetime-local" value={props.mealOccurredAt} onChange={(event) => props.onMealTimeChange(event.target.value)} />
        </label>
        <label>
          <span>{t("meal.note")}</span>
          <textarea value={props.mealNote} onChange={(event) => props.onMealNoteChange(event.target.value)} placeholder={t("meal.optionalPlaceholder")} />
        </label>
        <div className="meal-photo-picker">
          <span className="meal-field-label">{t("meal.photos")}</span>
          <div className="meal-photo-actions">
            <button className="meal-file-action" type="button" onClick={() => { props.onOpenCamera().catch(() => undefined); }}><Camera size={18} aria-hidden="true" /><span>{t("meal.takePhoto")}</span></button>
            <ChoosePhotos id="meal-photos" label={t("meal.photos")} onChoose={props.onAppendPhotos} />
          </div>
        </div>
        {props.isCameraOpen ? (
          <dialog className="camera-capture-dialog" aria-label={t("meal.dialogTitle")} open>
            <video className="camera-preview" ref={cameraVideoRef} autoPlay playsInline muted aria-label={t("meal.cameraAria")} />
            <div className="camera-capture-actions"><button className="primary-action" type="button" onClick={props.onCapturePhoto}>{t("meal.takePhoto")}</button><button className="secondary-action" type="button" onClick={props.onStopCamera}>{t("common.cancel")}</button></div>
          </dialog>
        ) : null}
        {props.cameraError ? <p className="quick-account-error" role="alert">{props.cameraError}</p> : null}
        {mealPhotoFiles.length > 0 ? (
          <ul className="photo-row" aria-label={t("meal.pickedPhotos")}>
            {mealPhotoFiles.map((file, index) => (
              <li key={`${file.name}:${file.size}:${file.lastModified}`}>
                <PhotoThumb url={pickedUrls[index]} name={file.name} />
                <button className="photo-remove" type="button" aria-label={t("meal.removePhoto", { name: file.name })} onClick={() => props.onRemovePhoto(file)}><X size={14} aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        ) : null}
        <button className="primary-action align-start" type="submit">{t("meal.save")}</button>
        {props.mealError ? <p className="quick-account-error" role="alert">{props.mealError}</p> : null}
        {props.mealSavedMessage ? <p className="auth-message" aria-live="polite">{props.mealSavedMessage}</p> : null}
      </form>
      <MealList meals={props.meals} previewUrls={props.previewUrls} onDeleteMeal={props.onDeleteMeal} />
    </MediaPanel>
  );
}

/** What has been recorded, newest first: a saved meal used to have no page at all. */
function MealList({ meals, previewUrls, onDeleteMeal }: Readonly<{ meals: MealEntry[]; previewUrls: PreviewUrls; onDeleteMeal: (meal: MealEntry) => void }>) {
  const { t } = useI18n();
  if (meals.length === 0) return null;
  const today = localToday();
  const sorted = [...meals].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  return (
    <section className="meal-list" aria-labelledby="meal-list-heading">
      <h3 id="meal-list-heading">{t("meal.listHeading")}</h3>
      <ul>
        {sorted.map((meal) => (
          <li className="meal-list-item" key={meal.id}>
            <div className="meal-list-copy">
              <strong>{friendlyDate(meal.occurredAt.slice(0, 10), today)} {meal.occurredAt.slice(11, 16)}</strong>
              {meal.note ? <p>{meal.note}</p> : null}
            </div>
            {meal.mediaAssetIds.length > 0 ? (
              <div className="photo-row">
                {meal.mediaAssetIds.map((id, index) => <PhotoThumb key={id} url={previewUrls[id]} name={t("meal.photoOf", { index: index + 1 })} />)}
              </div>
            ) : null}
            {/* A synced meal also lives in the cloud, where this page cannot delete it. */}
            {meal.status === "local-only" ? <ConfirmActionButton label={t("common.delete")} message={t("meal.deleteConfirm")} onConfirm={() => onDeleteMeal(meal)} /> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function scanStatus(scan: TemporaryScan, media: UploadQueueItem | undefined, t: (key: string) => string): string {
  if (media?.status !== "uploaded" && (!media || media.bytesStatus === "metadata-only")) return t("scan.reselectOriginal");
  return scan.state === "temporary" ? t("scan.tempStatus") : t("scan.retainedStatus");
}

export function ScanCapturePanel({ captureIntent, scanError, scans, uploadQueue, previewUrls, onAddScans, onRecordFromScan, onUpdateScan, onRemoveScan }: Readonly<{
  captureIntent: "scan-invoice" | "scan-receipt";
  scanError: string;
  scans: TemporaryScan[];
  uploadQueue: UploadQueueItem[];
  previewUrls: PreviewUrls;
  onAddScans: (files: File[]) => void;
  onRecordFromScan: (scan: TemporaryScan) => void;
  onUpdateScan: (scan: TemporaryScan) => void;
  onRemoveScan: (scan: TemporaryScan) => void;
}>) {
  const { t } = useI18n();
  const waiting = scans.filter((scan) => scan.intent === captureIntent && (scan.state === "temporary" || scan.state === "retained"));
  return (
    <MediaPanel title={captureIntentLabel(captureIntent)} hint={t("scan.hint")}>
      <ChoosePhotos id="scan-photos" label={t("scan.images")} onChoose={onAddScans} />
      {scanError ? <p className="quick-account-error" role="alert">{scanError}</p> : null}
      <div className="source-list" aria-label={t("scan.tempListAria")}>
        {waiting.map((scan) => (
          <article className="source-list-row" key={scan.id}>
            <PhotoThumb url={previewUrls[scan.id]} name={scan.fileName} />
            <div className="source-list-copy">
              <strong>{scan.fileName}</strong>
              <small>{scanStatus(scan, uploadQueue.find((item) => item.id === scan.id), t)}</small>
            </div>
            <div className="source-list-actions">
              <button className="secondary-action" type="button" onClick={() => onRecordFromScan(scan)}>{t("scan.recordFrom")}</button>
              {scan.state === "temporary" ? <button className="quiet-action" type="button" onClick={() => onUpdateScan(retainTemporaryScan(scan))}>{t("scan.keepSource")}</button> : null}
              <button className="quiet-action" type="button" onClick={() => onRemoveScan(scan)}>{t("scan.discard")}</button>
            </div>
          </article>
        ))}
      </div>
    </MediaPanel>
  );
}

/** The receipt being typed in, kept in view above the form. */
export function ReferencePhoto({ scan, url, onClose }: Readonly<{ scan: TemporaryScan; url?: string; onClose: () => void }>) {
  const { t } = useI18n();
  return (
    <figure className="reference-photo">
      {url
        // Focusable, so a keyboard can scroll it too.

        ? <div className="reference-photo-view" tabIndex={0} role="group" aria-label={t("scan.referenceAria")}><img src={url} alt={t("scan.previewAlt", { name: scan.fileName })} /></div>
        : <p className="field-help">{t("scan.noPreview")}</p>}
      <figcaption>
        <span>{scan.state === "temporary" ? t("scan.deletedAfterSave") : scan.fileName}</span>
        <button className="quiet-action" type="button" onClick={onClose}>{t("scan.stopReference")}</button>
      </figcaption>
    </figure>
  );
}

function attachmentStatus(item: UploadQueueItem, t: (key: string) => string): string {
  if (item.status === "failed") return t("attach.failed");
  if (item.status !== "uploaded" && item.bytesStatus === "metadata-only") return t("scan.reselectOriginal");
  return "";
}

export function AttachmentCapturePanel({ attachmentError, uploadQueue, previewUrls, onAddPhotos, onClearUploads }: Readonly<{
  attachmentError: string;
  uploadQueue: UploadQueueItem[];
  previewUrls: PreviewUrls;
  onAddPhotos: (files: File[]) => void;
  onClearUploads: (ids: string[]) => void;
}>) {
  const { t } = useI18n();
  const photos = uploadQueue.filter((item) => item.kind === "attachment");
  return (
    <MediaPanel title={t("attach.panelTitle")} hint={t("attach.hint")}>
      <ChoosePhotos id="attachment-photos" label={t("attach.photoAria")} onChoose={onAddPhotos} />
      {attachmentError ? <p className="quick-account-error" role="alert">{attachmentError}</p> : null}
      <div className="source-list" aria-label={t("attach.listAria")}>
        {photos.map((item) => {
          const status = attachmentStatus(item, t);
          return (
            <article className="source-list-row" key={item.id}>
              <PhotoThumb url={previewUrls[item.id]} name={item.name} />
              <div className="source-list-copy">
                <strong>{item.name}</strong>
                {status ? <small>{status}</small> : null}
              </div>
              {item.status === "uploaded" ? null : (
                <div className="source-list-actions">
                  <ConfirmActionButton label={t("common.delete")} message={t("attach.deleteConfirm")} onConfirm={() => onClearUploads([item.id])} />
                </div>
              )}
            </article>
          );
        })}
      </div>
    </MediaPanel>
  );
}
