// Viewing server-stored files from any panel (12 Dec 2026).
// Files live behind GET /api/uploads/:id, which needs the bearer token: a plain <a href> / <img src> to "/api/uploads/<id>"
// opens a 401 page (that was why photos "couldn't be viewed" anywhere except the device that took them). Everything here
// fetches the bytes through the authed client and shows them as an object URL:
//   <EvidenceThumb>  a square tile: image preview (click = full-size lightbox), PDF / video tile (click = opens in a new tab),
//                    or "Not uploaded" for a reference that has no stored bytes (old device placeholders, s3:// fixtures).
//   <EvidenceLink>   the same as a text link (for tables / fact rows).
//   <PhotoStrip>     a row of thumbs for a list of { file_uri, file_name } rows.
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconFileText, IconPhoto, IconPhotoOff, IconPlayerPlay, IconX } from '@tabler/icons-react';
import { http } from '../../api/http';
import { uploadPath } from './AuthedImage';
import { cx, Ic } from './Icon';

type Loaded = { url: string | null; type: string | null; failed: boolean };

/** Bytes of a server upload as an object URL + its content type (null url while loading / not an upload / failed). */
export function useUploadBlob(fileUri: string | null | undefined): Loaded {
  const path = uploadPath(fileUri);
  const [s, setS] = useState<Loaded>({ url: null, type: null, failed: false });
  useEffect(() => {
    if (!path) { setS({ url: null, type: null, failed: false }); return; }
    let url: string | null = null;
    let live = true;
    http.get<Blob>(path, { responseType: 'blob' })
      .then((r) => { if (!live) return; url = URL.createObjectURL(r.data); setS({ url, type: r.data.type || null, failed: false }); })
      .catch(() => { if (live) setS({ url: null, type: null, failed: true }); });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [path]);
  return s;
}

/** Opens a server upload in a new tab (the tab is opened inside the click, so it is not popup-blocked). */
export async function openUpload(fileUri: string): Promise<void> {
  const path = uploadPath(fileUri);
  if (!path) return;
  const w = window.open('', '_blank');
  try {
    const r = await http.get<Blob>(path, { responseType: 'blob' });
    const url = URL.createObjectURL(r.data);
    if (w) w.location.href = url; else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch {
    w?.close();
  }
}

export const isServerUpload = (fileUri: string | null | undefined) => uploadPath(fileUri) !== null;

function Lightbox({ url, name, onClose }: { url: string; name: string; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-black/80 p-4" role="dialog" aria-label={name} onClick={onClose}>
      <button type="button" aria-label="Close photo" onClick={onClose} className="absolute right-4 top-4 rounded-full bg-black/60 p-2 text-white hover:bg-black">
        <Ic icon={IconX} size={22} />
      </button>
      <img src={url} alt={name} className="max-h-[85vh] max-w-full rounded-lg object-contain" onClick={(e) => e.stopPropagation()} />
      <p className="max-w-full truncate text-sm text-white/80">{name}</p>
    </div>,
    document.body,
  );
}

export function EvidenceThumb({ fileUri, name, size = 72, className, badge }: {
  fileUri: string | null | undefined; name: string; size?: number; className?: string; badge?: ReactNode;
}) {
  const server = isServerUpload(fileUri);
  const { url, type, failed } = useUploadBlob(fileUri);
  const [open, setOpen] = useState(false);
  const image = !!url && (type ?? '').startsWith('image/');
  const video = (type ?? '').startsWith('video/');
  const box = cx('relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-subtle', className);
  const style = { width: size, height: size };
  if (!server || failed) {
    return (
      <div className={box} style={style} title={`${name}: ${failed ? 'the file could not be loaded' : 'not uploaded (no file stored on the server)'}`}>
        <span className="flex w-full min-w-0 flex-col items-center gap-0.5 break-words px-0.5 text-center text-[10px] leading-[12px] text-fg-2">
          <Ic icon={IconPhotoOff} size={18} className="text-fg-muted" />{failed ? 'Unavailable' : 'Not uploaded'}
        </span>
        {badge}
      </div>
    );
  }
  return (
    <>
      <button type="button" className={cx(box, 'hover:border-line-strong')} style={style} title={name} aria-label={`Open ${name}`}
        onClick={() => { if (image) setOpen(true); else if (fileUri) void openUpload(fileUri); }}>
        {image ? <img src={url!} alt={name} className="h-full w-full object-cover" />
          : <Ic icon={!url ? IconPhoto : video ? IconPlayerPlay : IconFileText} size={24} className="text-fg-muted" />}
        {badge}
      </button>
      {open && url && <Lightbox url={url} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}

export function EvidenceLink({ fileUri, children, className }: { fileUri: string | null | undefined; children: ReactNode; className?: string }) {
  if (!isServerUpload(fileUri)) {
    return <span className={cx('text-fg-2', className)} title="Not uploaded: no file is stored on the server">{children} (not uploaded)</span>;
  }
  return (
    <button type="button" className={cx('text-left underline underline-offset-2 hover:text-brand-text', className)} onClick={() => void openUpload(fileUri!)}>
      {children}
    </button>
  );
}

export function PhotoStrip({ photos, size = 72, empty }: {
  photos: { id?: string; file_uri: string; file_name?: string | null }[]; size?: number; empty?: ReactNode;
}) {
  if (!photos.length) return <>{empty ?? null}</>;
  return (
    <ul className="flex flex-wrap gap-2">
      {photos.map((p, i) => (
        <li key={p.id ?? `${p.file_uri}-${i}`}><EvidenceThumb fileUri={p.file_uri} name={p.file_name || 'photo'} size={size} /></li>
      ))}
    </ul>
  );
}
