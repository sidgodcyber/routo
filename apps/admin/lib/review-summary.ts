import { type ChecklistItem, KYC_DOCS, type KycDocument, allApproved } from '@routo/shared';

/** "2 of 3 documents approved", and why approving is not possible yet, in words. */
export function approvalSummary(items: readonly ChecklistItem[]): { line: string; blocked: string | undefined } {
  const approved = items.filter((i) => i.state === 'approved').length;
  const line = `${approved} of ${items.length} documents approved`;
  if (allApproved(items)) return { line, blocked: undefined };
  const waiting = items.filter((i) => i.state !== 'approved').map((i) => KYC_DOCS[i.docType].label);
  return { line, blocked: `Still to approve: ${waiting.join(', ')}.` };
}

/** How many uploads of this document came before the one shown. */
export function earlierUploads(documents: readonly KycDocument[], item: ChecklistItem, vehicleId: string | null): number {
  const all = documents.filter((d) => d.doc_type === item.docType && d.vehicle_id === vehicleId).length;
  return Math.max(0, all - 1);
}
