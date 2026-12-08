import React from "react";
import { prisma } from "@/lib/prisma";
import { withResolvedTenant } from "@/lib/tenantRequest";
import { CreditCard, CheckCircle2, Clock, XCircle, Building2, ShieldCheck } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function PublicPaymentLinkPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams?: Promise<{ t?: string; tenant?: string }>;
}) {
  const { code } = await params;
  const sp = searchParams ? await searchParams : {};
  const tenantHint = sp?.t || sp?.tenant || null;

  const { record, brand } = await withResolvedTenant(tenantHint, async () => {
    const foundRecord = await prisma.paymentLinkRecord
      .findUnique({ where: { referenceCode: code } })
      .catch(() => null);
    const foundBrand = foundRecord?.brandId
      ? await prisma.brand.findUnique({ where: { id: foundRecord.brandId } }).catch(() => null)
      : null;
    return { record: foundRecord, brand: foundBrand };
  });

  if (!record) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 max-w-md w-full text-center space-y-2 shadow-sm">
          <XCircle className="w-10 h-10 text-rose-500 mx-auto" />
          <h1 className="text-base font-bold text-slate-900">Payment Link Not Found</h1>
          <p className="text-xs text-slate-500">
            Reference <span className="font-mono">{code}</span> does not match an active invoice.
          </p>
        </div>
      </div>
    );
  }

  const accent = brand?.primaryColor || "#0f172a";

  let lineItems: Array<{ id?: string; service: string; description?: string; price: number }> = [];
  try {
    const parsed = JSON.parse((record as any).lineItemsJson || "[]");
    if (Array.isArray(parsed)) lineItems = parsed;
  } catch {}

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full overflow-hidden shadow-lg">
        <div
          className="px-6 py-5 text-white flex items-center justify-between gap-3"
          style={{ backgroundColor: accent }}
        >
          <div>
            <div className="text-[11px] uppercase tracking-wider opacity-80 font-bold flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5" />
              <span>{brand?.legalEntityName || record.brandName}</span>
            </div>
            <h1 className="text-lg font-extrabold mt-0.5">{record.title}</h1>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-white/15 text-[11px] font-mono font-bold">
            {record.referenceCode}
          </span>
        </div>

        <div className="p-6 space-y-5 text-sm">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div>
              <div className="text-xs text-slate-500">Amount Due</div>
              <div className="text-3xl font-extrabold text-slate-900 mt-0.5">
                ${record.amount.toLocaleString()}{" "}
                <span className="text-xs font-bold text-slate-400">{record.currency}</span>
              </div>
            </div>
            <div>
              {record.status === "paid" ? (
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
                  <CheckCircle2 className="w-4 h-4" />
                  Paid
                </span>
              ) : record.status === "cancelled" || record.status === "expired" ? (
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold capitalize">
                  <XCircle className="w-4 h-4" />
                  {record.status}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold">
                  <Clock className="w-4 h-4" />
                  Awaiting Payment
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div>
              <span className="text-slate-400 block">Prepared For</span>
              <strong className="text-slate-900">{record.clientName}</strong>
              {record.clientEmail && (
                <div className="text-[11px] text-slate-500">{record.clientEmail}</div>
              )}
            </div>
            <div>
              <span className="text-slate-400 block">Account Representative</span>
              <strong className="text-slate-900">{record.repPseudonym}</strong>
              <div className="text-[11px] text-slate-500">{record.brandName}</div>
            </div>
          </div>

          {lineItems.length > 0 && (
            <div className="rounded-xl border border-slate-200 overflow-hidden text-xs">
              <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                Itemized Service Breakdown
              </div>
              <div className="divide-y divide-slate-100 bg-white">
                {lineItems.map((li, i) => (
                  <div key={li.id || i} className="px-3.5 py-2 flex items-start justify-between gap-3">
                    <div>
                      <div className="font-semibold text-slate-900">{li.service}</div>
                      {li.description && (
                        <div className="text-[11px] text-slate-500">{li.description}</div>
                      )}
                    </div>
                    <div className="font-bold text-slate-900 shrink-0">
                      ${Number(li.price || 0).toLocaleString()}
                    </div>
                  </div>
                ))}
                <div className="px-3.5 py-2 bg-emerald-50/70 flex items-center justify-between font-extrabold text-emerald-900">
                  <span>Total</span>
                  <span>
                    ${record.amount.toLocaleString()} {record.currency}
                  </span>
                </div>
              </div>
            </div>
          )}

          {record.notes && (
            <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200">
              <strong className="text-slate-800 block mb-1">Payment Notes:</strong>
              {record.notes}
            </div>
          )}

          <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-900 space-y-1.5">
            <div className="font-bold flex items-center gap-1.5">
              <CreditCard className="w-4 h-4 text-indigo-600" />
              <span>Preview Payment Link ({record.merchantProvider})</span>
            </div>
            <p className="text-[11px] text-indigo-800 leading-relaxed">
              This is a CRM preview invoice page. Once your live merchant processor (Stripe, Square, NMI, Authorize.Net, PayPal) is connected, clicking Pay will launch the live hosted checkout and mark this invoice Paid automatically.
            </p>
          </div>

          <div className="pt-2 flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            <span>Issued securely via {record.brandName}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
