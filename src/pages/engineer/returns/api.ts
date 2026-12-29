// Engineer returns (mobile, kit-built — no Figma frames). Data:
//   GET  /engineer/returns?kind&search&sort&page&page_size worklist: BR12_INSPECTION (quarantined RMA receipt line, not inspected)
//                                                       + BR13_OPINION (WARRANTY_DEFECT supplier-return line, no opinion)
//   GET  /return-cases/:id · GET /supplier-returns/:id   context + photos (ENGINEER may read both)
//   POST /return-receipt-lines/:id/inspection           { outcome, observed_fault, evidence_uri? }   (BR-12, once per line)
//   POST /supplier-return-lines/:id/engineer-opinion     { opinion, notes }                            (BR-13)
//   POST /supplier-returns/:id/evidence                  TEST_REPORT on the case line (optional attachment, after the opinion)
//   POST /uploads                                        photo / report bytes → file_uri
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from '../../../api/http';
import type { components } from '../../../api/schema';
import type { ListSort } from '../../../ui/desktop/SortMenu';

type Sc = components['schemas'];
export type WorkRow = Sc['EngineerReturnRow'];
export type WorkPage = Sc['EngineerReturnsPage'];
export type WorkKind = 'BR12_INSPECTION' | 'BR13_OPINION';
export type InspectionOutcome = Sc['InspectionDto']['outcome'];
export type Opinion = Sc['EngineerOpinionDto']['opinion'];

const post = <T>(url: string, body: unknown) => http.post<T>(url, body).then((r) => r.data);

export const engReturnsApi = {
  list: (p: { kind?: WorkKind; search?: string; sort?: ListSort }) =>
    http.get<WorkPage>('/engineer/returns', { params: { page_size: 100, ...(p.kind ? { kind: p.kind } : {}), ...(p.search ? { search: p.search } : {}), ...(p.sort ? { sort: p.sort } : {}) } })
      .then((r) => r.data),
  inspect: (receiptLineId: string, b: Sc['InspectionDto']) => post<Sc['ReturnCaseDetail']>(`/return-receipt-lines/${receiptLineId}/inspection`, b),
  opinion: (caseLineId: string, b: Sc['EngineerOpinionDto']) => post<Sc['SupplierReturnDetail']>(`/supplier-return-lines/${caseLineId}/engineer-opinion`, b),
  testReport: (caseId: string, caseLineId: string, file_uri: string, file_name: string) =>
    post<Sc['SupplierReturnDetail']>(`/supplier-returns/${caseId}/evidence`, { evidence_kind: 'TEST_REPORT', case_line_id: caseLineId, file_uri, file_name }),
};

export const ek = { all: ['engineer-returns'] as const, list: (p: object) => ['engineer-returns', 'list', p] as const };

export const useEngineerReturns = (p: { kind?: WorkKind; search?: string; sort?: ListSort }) =>
  useQuery({ queryKey: ek.list(p), queryFn: () => engReturnsApi.list(p), placeholderData: keepPreviousData });

/** Engineer writes refresh the worklist and the case reads they change. */
export function useEngineerMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: ek.all }),
      qc.invalidateQueries({ queryKey: ['returns'] }),
      qc.invalidateQueries({ queryKey: ['supplier-returns'] }),
    ]),
  });
}
