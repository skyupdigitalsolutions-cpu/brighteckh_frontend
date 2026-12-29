// One evidence file per field: POST /uploads (purchaseApi.upload) as soon as it's picked; pass `uri` (file_uri) to the write.
import { useState } from 'react';
import { apiErrorText } from '../../../api/http';
import { purchaseApi } from '../../purchase/api';

export type Evidence = { name: string; state: 'uploading' | 'uploaded' | 'failed'; progress: number; uri?: string; error?: string; file?: File };

/** One evidence file: POST /uploads immediately; pass `ev.uri` (the file_uri) to the write. */
export function useEvidence() {
  const [ev, setEv] = useState<Evidence | null>(null);
  const upload = (file: File) => {
    setEv({ name: file.name, state: 'uploading', progress: 0, file });
    purchaseApi.upload(file, (pct) => setEv((e) => (e && e.file === file ? { ...e, progress: pct } : e)))
      .then((r) => setEv((e) => (e && e.file === file ? { ...e, state: 'uploaded', progress: 100, uri: r.file_uri } : e)))
      .catch((err) => setEv((e) => (e && e.file === file ? { ...e, state: 'failed', error: apiErrorText(err) } : e)));
  };
  /** Carry-forward: reuse a file already uploaded on this record (e.g. the customer PO) instead of uploading it again. */
  const reuse = (uri: string, name: string) => setEv({ name, state: 'uploaded', progress: 100, uri });
  return { ev, upload, reuse, clear: () => setEv(null), busy: ev?.state === 'uploading', uri: ev?.state === 'uploaded' ? ev.uri : undefined };
}


/**
 * One evidence file per KEY (e.g. per line: the mandatory condition / defect photo of each returned line, 29 Dec 2026).
 * `slot(key)` has the same shape as useEvidence(), so it plugs into <EvidenceUpload evidence=…>.
 */
export function useEvidenceMap() {
  const [map, setMap] = useState<Record<string, Evidence>>({});
  const patch = (key: string, file: File, p: Partial<Evidence>) =>
    setMap((m) => (m[key] && m[key].file === file ? { ...m, [key]: { ...m[key], ...p } } : m));
  const upload = (key: string, file: File) => {
    setMap((m) => ({ ...m, [key]: { name: file.name, state: 'uploading', progress: 0, file } }));
    purchaseApi.upload(file, (pct) => patch(key, file, { progress: pct }))
      .then((r) => patch(key, file, { state: 'uploaded', progress: 100, uri: r.file_uri }))
      .catch((err) => patch(key, file, { state: 'failed', error: apiErrorText(err) }));
  };
  const slot = (key: string) => {
    const ev = map[key] ?? null;
    return {
      ev, upload: (file: File) => upload(key, file),
      reuse: (uri: string, name: string) => setMap((m) => ({ ...m, [key]: { name, state: 'uploaded', progress: 100, uri } })),
      clear: () => setMap((m) => { const { [key]: _drop, ...rest } = m; return rest; }),
      busy: ev?.state === 'uploading', uri: ev?.state === 'uploaded' ? ev.uri : undefined,
    };
  };
  const anyBusy = Object.values(map).some((e) => e.state === 'uploading');
  return { slot, anyBusy, clearAll: () => setMap({}), uriOf: (key: string) => (map[key]?.state === 'uploaded' ? map[key].uri : undefined),
    nameOf: (key: string) => map[key]?.name };
}
