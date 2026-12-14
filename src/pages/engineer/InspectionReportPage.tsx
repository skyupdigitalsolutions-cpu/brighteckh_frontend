// E4a photo gate blocked (16:291) · E4b ready (16:402) · E4c submitted/locked (16:541) · E4d returned → next version (16:634).
// POST /jobs/{id}/inspection-reports (get-or-create) → POST /inspection-reports/{id}/media → POST …/submit.
// Server rules: ≥1 PHOTO on the report (VIDEO doesn't count); every version after the first needs amendment_reason;
// versions are numbered from 0 by the API.
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { IconInfoCircle, IconLock, IconPackage, IconSend } from '@tabler/icons-react';
import { api } from '../../api/endpoints';
import { apiErrorText } from '../../api/http';
import type { InspectionOutcome, InspectionReport, JobDetail } from '../../api/types';
import { useMe } from '../../auth/AuthProvider';
import { formatDateTime } from '../../lib/format';
import { Button, Card, cx, ErrorState, FormError, InlineAlert, SkeletonCard, StatusBadge, TextArea } from '../../ui/primitives';
import { RequiredLabel, useRequired } from '../../ui/forms/required';
import { GatedAction, PhotoCapture, type Capture } from '../../ui/mobile';
import { useInspectionReport, useInspectionStarted, useInvalidateJob, useReportMedia } from './data';
import { PhotoStrip } from '../../ui/desktop/Evidence';
import { JobFrame, useJobAction } from './JobFrame';

export const OUTCOMES: { value: InspectionOutcome; label: string; hint: string }[] = [
  { value: 'REPAIR_REQUIRED', label: 'Repair required', hint: 'Fault found and repairable here' },
  { value: 'NO_FAULT_FOUND', label: 'No fault found', hint: 'Unit works as specified' },
  { value: 'NOT_REPAIRABLE', label: 'Not repairable', hint: 'Beyond economic or technical repair' },
  { value: 'EXTERNAL_REPAIR_REQUIRED', label: 'Send for external repair', hint: 'Needs a specialist outside Brightech' },
  { value: 'FURTHER_INSPECTION_REQUIRED', label: 'Needs further inspection', hint: 'More tests before a decision' },
];

export function InspectionReportPage() {
  const { jobId = '' } = useParams();
  return (
    <JobFrame jobId={jobId} title="Report" flow="br03" step="report">
      {(job) => <Report job={job} />}
    </JobFrame>
  );
}

function Report({ job }: { job: JobDetail }) {
  const me = useMe();
  const report = useInspectionReport(job.id);
  const canAct = job.current_assignment?.engineer_id === me.id && job.current_assignment.response === 'ACCEPTED';
  const started = useInspectionStarted(job.id, job.current_assignment?.id);

  if (report.isPending || (canAct && started === null)) return <><SkeletonCard /><SkeletonCard /></>;
  if (report.error) return <ErrorState title="Couldn't load the inspection report" onRetry={() => void report.refetch()} />;

  const r = report.data;
  const latest = r?.versions[r.versions.length - 1] ?? null;
  const locked = r?.status === 'SUBMITTED' || r?.status === 'ACCEPTED';

  if (r && latest && locked) return <LockedReport job={job} report={r} />;
  if (!canAct) {
    return (
      <InlineAlert tone="neutral" title={r ? `Report is ${r.status.replace(/_/g, ' ')}` : 'No report yet'}>
        Only the engineer holding custody of this job can write the inspection report.
      </InlineAlert>
    );
  }
  if (!started) {
    // E1 (14 Dec 2026): disabled until the inspection timer is started (the server refuses a submit without a session).
    return (
      <InlineAlert tone="neutral" title="Start the inspection first">
        <span data-testid="report-locked">The inspection report opens once you start the inspection timer.</span>{' '}
        <Link className="font-medium underline" to={`/jobs/${job.id}/inspect`}>Go to the inspection timer</Link>
      </InlineAlert>
    );
  }
  return <ReportForm job={job} report={r} />;
}

// ------------------------------------------------------------------ editable (E4a / E4b / E4d)
function ReportForm({ job, report }: { job: JobDetail; report: InspectionReport | null }) {
  const invalidate = useInvalidateJob(job.id);
  const latest = report?.versions[report.versions.length - 1] ?? null;
  const returned = report?.status === 'RETURNED' || report?.status === 'AMENDMENT_REQUIRED';
  const isAmendment = (report?.versions.length ?? 0) > 0;

  const [outcome, setOutcome] = useState<InspectionOutcome | null>(returned ? latest?.outcome ?? null : null);
  const [description, setDescription] = useState(returned ? latest?.inspection_description ?? '' : '');
  const [amendment, setAmendment] = useState('');
  const [customerVisible, setCustomerVisible] = useState(false);
  const [captures, setCaptures] = useState<Capture[]>([]);
  const reportIdRef = useRef<string | null>(report?.id ?? null);
  useEffect(() => { reportIdRef.current = report?.id ?? reportIdRef.current; }, [report?.id]);
  useEffect(() => () => captures.forEach((c) => c.previewUrl && URL.revokeObjectURL(c.previewUrl)), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Photos stored on the report (GET /inspection-reports/:id/media: the same list on every device and panel). Photos added
  // in THIS visit stay in `captures` (with their local preview) and are left out of the server list to avoid doubles.
  const media = useReportMedia(job.id, report?.id);
  const visitUris = new Set(captures.map((c) => c.fileUri).filter(Boolean));
  const serverPhotos = (media.data ?? []).filter((m) => m.media_type === 'PHOTO' && !visitUris.has(m.file_uri));
  const uploadedPhotos = serverPhotos.length + captures.filter((c) => c.state === 'uploaded' && c.kind === 'PHOTO').length;
  // A submitted version proves a PHOTO already exists on the report (media is never tied to a version).
  const photoGateMet = uploadedPhotos > 0 || isAmendment;

  async function ensureReport(): Promise<string> {
    if (reportIdRef.current) return reportIdRef.current;
    const created = await api.createInspectionReport(job.id); // get-or-create
    reportIdRef.current = created.id;
    return created.id;
  }

  async function onFiles(files: File[]) {
    for (const file of files) {
      const key = crypto.randomUUID();
      const isVideo = file.type.startsWith('video/');
      setCaptures((cs) => [...cs, { key, name: file.name, kind: isVideo ? 'VIDEO' : 'PHOTO', previewUrl: isVideo ? undefined : URL.createObjectURL(file), state: 'uploading' }]);
      try {
        const reportId = await ensureReport();
        const stored = await api.upload(file); // bytes stored on the server, viewable from every panel
        const row = await api.addInspectionMedia(reportId, {
          media_type: isVideo ? 'VIDEO' : 'PHOTO',
          file_uri: stored.file_uri,
          file_name: stored.original_name,
          customer_visible: customerVisible,
        });
        setCaptures((cs) => cs.map((c) => (c.key === key ? { ...c, name: row.file_name, fileUri: row.file_uri, state: 'uploaded' } : c)));
      } catch (e) {
        setCaptures((cs) => cs.map((c) => (c.key === key ? { ...c, state: 'failed', error: `Upload failed: ${apiErrorText(e)}` } : c)));
      }
    }
    void invalidate();
  }

  const submit = useJobAction(job.id, async () => {
    const reportId = await ensureReport();
    return api.submitInspection(reportId, {
      inspection_description: description.trim(),
      outcome: outcome!,
      ...(isAmendment ? { amendment_reason: amendment.trim() } : {}),
    });
  });

  // Mandatory (SubmitInspectionVersionDto + DB CHECKs): outcome, description; amendment reason on every later version.
  const req = useRequired({
    amendment: { label: 'What changed in this version?', value: amendment, when: isAmendment, message: 'Say what changed in this version' },
    outcome: { label: 'Outcome', value: outcome, message: 'Choose an outcome' },
    description: { label: 'What did you find?', value: description, message: 'Describe what you found' },
  });

  const blocked = !photoGateMet ? 'Add at least one photo to submit'
    : !outcome ? 'Choose an outcome'
    : !description.trim() ? 'Describe what you found'
    : isAmendment && !amendment.trim() ? 'Say what changed in this version'
    : null;

  const photoTiles: Capture[] = [
    ...serverPhotos.map((m) => ({ key: m.id, name: m.file_name, kind: 'PHOTO' as const, fileUri: m.file_uri, state: 'uploaded' as const })),
    ...captures,
  ];

  return (
    <>
      {returned && (
        <InlineAlert tone="blocked" title={`Returned by Purchase — version ${latest?.version_no}`}>
          Fix what Purchase asked for and submit a new version. Your previous answers are filled in.
        </InlineAlert>
      )}
      {returned && (() => {
        const ret = [...(report?.reviews ?? [])].reverse().find((v) => v.review_decision === 'RETURN');
        return ret?.review_comment ? <InlineAlert tone="neutral" title="Purchase's comment">{ret.review_comment}</InlineAlert> : null;
      })()}
      {isAmendment && (
        <TextArea
          label="What changed in this version?"
          value={amendment}
          onChange={(e) => setAmendment(e.target.value)}
          {...req.bind('amendment')}
          helper="Required for every version after the first."
        />
      )}

      <PhotoCapture title="Photos" captures={photoTiles} onFiles={onFiles} />
      {isAmendment && uploadedPhotos === 0 && (
        <p className="text-sm text-fg-2">Photos from your earlier version still count. Add more if Purchase asked for them.</p>
      )}

      <label className="flex items-center gap-3">
        <span className="flex-1 text-base leading-6">Show new photos to the customer</span>
        <button
          type="button"
          role="switch"
          aria-checked={customerVisible}
          onClick={() => setCustomerVisible((v) => !v)}
          className={cx('relative h-8 w-[52px] shrink-0 rounded-full transition-colors', customerVisible ? 'bg-accent' : 'bg-line-strong')}
        >
          <span className={cx('absolute top-1 h-6 w-6 rounded-full bg-fg-on-accent transition-all', customerVisible ? 'left-6' : 'left-1')} />
        </button>
      </label>

      <Card title={<RequiredLabel required>Outcome</RequiredLabel>}>
        <div className="flex flex-col gap-3" role="radiogroup" aria-label="Outcome" aria-required>
          {OUTCOMES.map((o) => {
            const on = outcome === o.value;
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setOutcome(o.value)}
                className={cx('flex items-center gap-3 rounded-lg border px-3.5 py-3 text-left',
                  on ? 'border-accent bg-brand-subtle' : 'border-line bg-surface hover:border-line-strong')}
              >
                <span className={cx('flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2', on ? 'border-accent' : 'border-line-strong')}>
                  {on && <span className="h-2.5 w-2.5 rounded-full bg-accent" />}
                </span>
                <span className="min-w-0">
                  <span className="block text-base font-medium leading-6">{o.label}</span>
                  <span className="block text-sm leading-5 text-fg-2">{o.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Card>

      <TextArea
        label="What did you find?"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        rows={4}
        {...req.bind('description')}
        helper="Describe the fault, readings and evidence."
      />

      <FormError messages={submit.errors} />
      <div className="rounded-[10px] border border-line bg-surface p-4">
        <GatedAction
          blockedReason={blocked}
          readyNote={uploadedPhotos > 0 ? `${uploadedPhotos} photo${uploadedPhotos === 1 ? '' : 's'} attached` : undefined}
          primaryLabel={isAmendment ? 'Submit new version' : 'Submit report'}
          primaryIcon={<IconSend size={20} />}
          busy={submit.busy}
          onPrimary={() => submit.run(undefined)}
        />
      </div>
    </>
  );
}

// ------------------------------------------------------------------ locked (E4c) + accepted
function LockedReport({ job, report }: { job: JobDetail; report: InspectionReport }) {
  const latest = report.versions[report.versions.length - 1]!;
  const outcome = OUTCOMES.find((o) => o.value === latest.outcome);
  const media = useReportMedia(job.id, report.id);
  const photos = (media.data ?? []).filter((m) => m.media_type === 'PHOTO');
  return (
    <>
      {report.status === 'SUBMITTED' ? (
        <InlineAlert tone="progress" title="Waiting for Purchase review" icon={<IconInfoCircle size={20} />}>
          Version {latest.version_no} was sent on {formatDateTime(latest.submitted_at)}. You'll be able to request parts once it's accepted.
        </InlineAlert>
      ) : (
        <InlineAlert tone="success" title="Accepted by Purchase">
          Version {latest.version_no} was accepted. You can now request parts.
        </InlineAlert>
      )}

      <Card>
        {report.versions.map((v) => (
          <div key={v.id} className="flex items-center gap-2">
            <span className="text-base font-medium leading-6">Version {v.version_no}</span>
            <StatusBadge domain="reportVersion" value={v.version_status} />
            <span className="ml-auto text-sm text-fg-2">{formatDateTime(v.submitted_at)}</span>
          </div>
        ))}
        <PhotoStrip photos={photos} empty={media.isPending ? <p className="text-sm text-fg-2">Loading photos…</p> : null} />
      </Card>

      <Card title="Outcome">
        <div className="flex items-center gap-3 rounded-lg border border-accent bg-brand-subtle px-3.5 py-3">
          <IconLock size={18} className="shrink-0 text-fg-muted" />
          <span>
            <span className="block text-base font-medium leading-6">{outcome?.label ?? latest.outcome}</span>
            <span className="block text-sm leading-5 text-fg-2">{outcome?.hint}</span>
          </span>
        </div>
      </Card>
      <TextArea label="What did you find?" value={latest.inspection_description} readOnlyLocked />
      {latest.amendment_reason && <TextArea label="What changed" value={latest.amendment_reason} readOnlyLocked />}
      <p className="text-sm text-fg-2">Locked after submit</p>

      {report.status === 'ACCEPTED' && (
        <Link to={`/jobs/${job.id}/material`} className="self-start">
          <Button icon={<IconPackage size={20} />}>Request parts</Button>
        </Link>
      )}
    </>
  );
}
