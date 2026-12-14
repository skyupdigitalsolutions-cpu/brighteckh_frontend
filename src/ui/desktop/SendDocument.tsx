// "Send via WhatsApp" / "Send via Email" on customer documents (client feedback S2, 14 Dec 2026).
// POST /notifications/send-document {document_kind, document_id, channel} writes ONE outbox row for that channel (backend 042
// outbox). External sending stays OFF until the client supplies WhatsApp Business API + SMTP credentials and approves the
// templates: the row is logged SUPPRESSED and the response lists what still blocks delivery, which we show as-is.
// Kinds: REPAIR_QUOTE (BR-04 quote id), PRODUCT_QUOTE (BR-11 quotation id), INVOICE (any BR-08 invoice / cash bill id).
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { IconBrandWhatsapp, IconMail } from '@tabler/icons-react';
import { http } from '../../api/http';
import type { S } from '../../api/types';
import { Button } from './Button';
import { FormErrors, InlineAlert } from './Feedback';
import { Ic } from './Icon';

export type SendDocumentKind = 'REPAIR_QUOTE' | 'PRODUCT_QUOTE' | 'INVOICE';
type Result = S<'SendDocumentResult'>;
type Channel = 'WHATSAPP' | 'EMAIL';

export function SendDocumentActions({ kind, documentId, disabled }: { kind: SendDocumentKind; documentId: string; disabled?: boolean }) {
  const [last, setLast] = useState<Result | null>(null);
  const m = useMutation({
    mutationFn: (channel: Channel) => http.post<Result>('/notifications/send-document', { document_kind: kind, document_id: documentId, channel })
      .then((r) => r.data),
    onSuccess: setLast,
  });
  const busy = (c: Channel) => m.isPending && m.variables === c;
  const via = (c: string) => (c === 'EMAIL' ? 'Email' : 'WhatsApp');
  return (
    <div className="flex w-full flex-col gap-[8px]" data-testid="send-document">
      <div className="flex flex-wrap items-center gap-[8px]">
        <Button kind="secondary" busy={busy('WHATSAPP')} disabled={disabled || m.isPending} icon={<Ic icon={IconBrandWhatsapp} size={18} />}
          onClick={() => m.mutate('WHATSAPP')}>Send via WhatsApp</Button>
        <Button kind="secondary" busy={busy('EMAIL')} disabled={disabled || m.isPending} icon={<Ic icon={IconMail} size={18} />}
          onClick={() => m.mutate('EMAIL')}>Send via Email</Button>
      </div>
      {last && (last.will_send ? (
        <InlineAlert tone="success" title={`${via(last.channel)} queued · ${last.document_number}`}>
          It goes to {last.recipient_address ?? last.recipient_name ?? 'the customer'} on the next send cycle.
        </InlineAlert>
      ) : (
        <InlineAlert tone="neutral" title={`${via(last.channel)} request logged · not sent yet`}>
          <span className="block">External messages are not switched on yet, so nothing was sent to the customer.</span>
          <ul className="mt-[4px] list-disc pl-[18px]">
            {last.blockers.map((b) => <li key={b}>{b}</li>)}
          </ul>
        </InlineAlert>
      ))}
      <FormErrors error={m.error} title="The request wasn't logged" />
    </div>
  );
}

/** Card wrapper for a document page. */
export function SendDocumentCard(props: { kind: SendDocumentKind; documentId: string; disabled?: boolean }) {
  return (
    <section className="glass-strong flex w-full flex-col gap-[12px] rounded-[24px] p-[18px]" aria-label="Send to the customer">
      <p className="text-[15px] font-semibold leading-[20px] text-fg">Send to the customer</p>
      <SendDocumentActions {...props} />
    </section>
  );
}
