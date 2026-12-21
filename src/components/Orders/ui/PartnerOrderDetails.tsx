// src/components/Orders/ui/PartnerOrderDetails.tsx
import React from "react";
import { ClipboardList, FileText, MessageSquareText } from "lucide-react";
import { formatPhoneForDisplay, parsePartnerItems } from "@/types/partner-order";

interface PartnerOrderDetailsProps {
  driverCheckInCode?: string | null;
  driverCheckInPhone?: string | null;
  partnerItems?: unknown;
  /** Partner's source link for the manifest PDF. */
  manifestUrl?: string | null;
  /** Signed URL of our stored copy, when the download succeeded. */
  storedManifestUrl?: string | null;
}

/** True when the order carries any partner field this panel renders. */
export function hasPartnerOrderDetails(props: PartnerOrderDetailsProps): boolean {
  return Boolean(
    props.driverCheckInCode ||
      props.driverCheckInPhone ||
      props.manifestUrl ||
      props.storedManifestUrl ||
      parsePartnerItems(props.partnerItems).length > 0,
  );
}

/**
 * Partner order fields (contract v0.5) for dispatch: driver check-in, the
 * manifest lines, and the manifest PDF (our copy, or the partner's link
 * while the copy is missing).
 */
const PartnerOrderDetails: React.FC<PartnerOrderDetailsProps> = ({
  driverCheckInCode,
  driverCheckInPhone,
  partnerItems,
  manifestUrl,
  storedManifestUrl,
}) => {
  const items = parsePartnerItems(partnerItems);

  return (
    <div className="space-y-5">
      {driverCheckInCode || driverCheckInPhone ? (
        <div className="flex items-start gap-3">
          <MessageSquareText className="mt-0.5 h-5 w-5 text-purple-600" />
          <div>
            <p className="font-medium text-slate-800">Driver check-in</p>
            <p className="text-slate-600">
              Code <span className="font-semibold text-slate-800">{driverCheckInCode || "-"}</span>{" "}
              texted to{" "}
              <span className="font-semibold text-slate-800">
                {driverCheckInPhone ? formatPhoneForDisplay(driverCheckInPhone) : "-"}
              </span>
            </p>
          </div>
        </div>
      ) : null}

      {items.length > 0 ? (
        <div className="flex items-start gap-3">
          <ClipboardList className="mt-0.5 h-5 w-5 text-purple-600" />
          <div className="flex-1">
            <p className="font-medium text-slate-800">
              Manifest items ({items.length} {items.length === 1 ? "line" : "lines"})
            </p>
            <ul className="mt-1 space-y-1 text-slate-700">
              {items.map((item, index) => (
                <li key={`${index}-${item.name}`} className="flex gap-2">
                  <span className="min-w-[2.5rem] font-semibold tabular-nums text-slate-500">
                    {item.quantity} ×
                  </span>
                  <span>{item.name}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {storedManifestUrl || manifestUrl ? (
        <div className="flex items-start gap-3">
          <FileText className="mt-0.5 h-5 w-5 text-purple-600" />
          <div>
            <p className="font-medium text-slate-800">Manifest</p>
            {storedManifestUrl ? (
              <a
                href={storedManifestUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 underline"
              >
                Open manifest (PDF)
              </a>
            ) : (
              <div className="text-slate-600">
                <p>Stored copy unavailable.</p>
                <a
                  href={manifestUrl ?? undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 underline"
                >
                  Open partner manifest (PDF)
                </a>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default PartnerOrderDetails;
