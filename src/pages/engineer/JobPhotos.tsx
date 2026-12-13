// Engineer custody / repair photos (12 Dec 2026, migration 046). Optional evidence: nothing is gated on them.
// POST /uploads -> POST /jobs/:id/photos { stage, file_uri, file_name }. GET /jobs/:id/photos is the server list
// (unit photos from verification + custody + inspection + repair), so the same photos show on every device and panel.
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/endpoints';
import { apiErrorText } from '../../api/http';
import type { JobDetail } from '../../api/types';
import { useMe } from '../../auth/AuthProvider';
import { Card } from '../../ui/primitives';
import { PhotoCapture, type Capture } from '../../ui/mobile';
import { PhotoStrip } from '../../ui/desktop/Evidence';
import { qk, useJobPhotos } from './data';

export type JobPhotoStage = 'CUSTODY' | 'REPAIR';

/** Upload each file and attach it to the job; reports progress through `onTile`. Returns how many failed. */
export async function saveJobPhotos(jobId: string, stage: JobPhotoStage, items: { key: string; file: File }[],
  onTile: (key: string, patch: Partial<Capture>) => void): Promise<number> {
  let failed = 0;
  for (const { key, file } of items) {
    onTile(key, { state: 'uploading' });
    try {
      const up = await api.upload(file);
      await api.addJobPhoto(jobId, { stage, file_uri: up.file_uri, file_name: up.original_name, media_type: file.type.startsWith('video/') ? 'VIDEO' : 'PHOTO' });
      onTile(key, { state: 'uploaded', fileUri: up.file_uri });
    } catch (e) {
      failed++;
      onTile(key, { state: 'failed', error: `Upload failed: ${apiErrorText(e)}` });
    }
  }
  return failed;
}

const STAGE_TITLE: Record<string, string> = { UNIT: 'At intake', CUSTODY: 'When taking custody', INSPECTION: 'Inspection', REPAIR: 'Repair' };

/** Photos of one stage (+ read-only groups) with "Take photo" / "Choose from gallery" for the engineer holding the job. */
export function JobPhotosCard({ job, stage, title, showStages }: {
  job: JobDetail; stage: JobPhotoStage; title: string; showStages?: string[];
}) {
  const me = useMe();
  const qc = useQueryClient();
  const photos = useJobPhotos(job.id);
  const [captures, setCaptures] = useState<Capture[]>([]);
  useEffect(() => () => captures.forEach((c) => c.previewUrl && URL.revokeObjectURL(c.previewUrl)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const canAdd = job.current_assignment?.engineer_id === me.id && job.current_assignment.response === 'ACCEPTED'
    && job.status !== 'CLOSED' && job.status !== 'CANCELLED';

  const visitUris = new Set(captures.map((c) => c.fileUri).filter(Boolean));
  const rows = photos.data ?? [];
  const mine = rows.filter((p) => p.stage === stage && !visitUris.has(p.file_uri));
  const others = (showStages ?? []).map((st) => ({ st, list: rows.filter((p) => p.stage === st) })).filter((g) => g.list.length);

  async function onFiles(files: File[]) {
    const items = files.map((file) => ({ key: crypto.randomUUID(), file }));
    setCaptures((cs) => [...cs, ...items.map(({ key, file }) => ({
      key, name: file.name, kind: file.type.startsWith('video/') ? 'VIDEO' as const : 'PHOTO' as const,
      previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined, state: 'queued' as const,
    }))]);
    await saveJobPhotos(job.id, stage, items, (key, patch) => setCaptures((cs) => cs.map((c) => (c.key === key ? { ...c, ...patch } : c))));
    void qc.invalidateQueries({ queryKey: qk.photos(job.id) });
  }

  const tiles: Capture[] = [
    ...mine.map((p) => ({ key: p.id, name: p.file_name, kind: p.media_type, fileUri: p.viewable ? p.file_uri : undefined, state: 'uploaded' as const })),
    ...captures,
  ];

  return (
    <Card>
      {canAdd ? (
        <PhotoCapture title={title} captures={tiles} onFiles={onFiles} required={false} />
      ) : (
        <section className="flex flex-col gap-2" aria-label={title}>
          <h2 className="text-base font-medium leading-6">{title}</h2>
          <PhotoStrip photos={mine} empty={<p className="text-sm text-fg-2">{photos.isPending ? 'Loading photos…' : 'No photos.'}</p>} />
        </section>
      )}
      {others.map((g) => (
        <section key={g.st} className="flex flex-col gap-2">
          <h3 className="text-sm font-medium leading-5 text-fg-2">{STAGE_TITLE[g.st] ?? g.st}</h3>
          <PhotoStrip photos={g.list} />
        </section>
      ))}
    </Card>
  );
}
