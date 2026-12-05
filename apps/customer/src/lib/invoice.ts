import { renderInvoiceHtml, t } from '@eze/client';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { api } from './supabase';

/** Print the job's invoice (or save it as PDF from the print dialog). */
export async function printInvoice(jobId: string) {
  const inv = await api.invoices.forJob(jobId);
  await Print.printAsync({ html: renderInvoiceHtml(inv) });
}

/** Make a PDF of the invoice and open the share sheet: email, messages, files, etc. */
export async function shareInvoice(jobId: string) {
  const inv = await api.invoices.forJob(jobId);
  const { uri } = await Print.printToFileAsync({ html: renderInvoiceHtml(inv) });
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: t('Invoice {number}', { number: inv.number }), UTI: 'com.adobe.pdf' });
}
