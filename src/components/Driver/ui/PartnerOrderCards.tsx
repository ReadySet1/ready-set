"use client";

import { ClipboardList, FileText, MessageSquareText } from "lucide-react";

import { DriverCard } from "./Card";
import { driverButtonClassName } from "./DriverButton";
import { cn } from "@/lib/utils";
import {
  checkInSmsHref,
  formatPhoneForDisplay,
  type PartnerOrderItem,
} from "@/types/partner-order";

const LABEL_CLASS =
  "text-[11px] font-semibold uppercase tracking-[0.06em] text-driver-subtle";

/** Links styled as outline DriverButtons, with a visible keyboard focus ring. */
const LINK_FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-driver-brand focus-visible:ring-offset-2";

/** Partner check-in: the code the driver texts on the way, and where to send it. */
export function DriverCheckInCard({ code, phone }: { code: string; phone: string }) {
  return (
    <DriverCard className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <MessageSquareText className="h-4 w-4 text-driver-brand" strokeWidth={2.4} />
        <span className={LABEL_CLASS}>Check-in</span>
      </div>
      <div className="text-[13.5px] font-medium text-driver-muted">
        When you head out, text the code{" "}
        <span className="font-semibold text-driver-text">{code}</span> to{" "}
        <span className="font-semibold text-driver-text">{formatPhoneForDisplay(phone)}</span>.
      </div>
      <a
        href={checkInSmsHref(phone, code)}
        className={cn(driverButtonClassName({ variant: "outline", full: true }), LINK_FOCUS)}
      >
        <MessageSquareText className="h-4 w-4" strokeWidth={2.6} />
        Text the code
      </a>
    </DriverCard>
  );
}

/** Manifest lines to check at pickup, plus the manifest PDF when we hold a copy. */
export function DriverItemsCard({
  items,
  manifestUrl,
}: {
  items: PartnerOrderItem[];
  manifestUrl: string | null;
}) {
  return (
    <DriverCard className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <ClipboardList className="h-4 w-4 text-driver-subtle" strokeWidth={2.4} />
        <span className={LABEL_CLASS}>Items to check at pickup</span>
        {items.length > 0 ? (
          <span className="ml-auto text-[11px] font-semibold text-driver-subtle">
            {items.length} {items.length === 1 ? "line" : "lines"}
          </span>
        ) : null}
      </div>
      {items.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {items.map((item, index) => (
            <li
              key={`${index}-${item.name}`}
              className="flex items-baseline gap-2 text-[13.5px] font-medium text-driver-text"
            >
              <span className="min-w-[2.5rem] font-semibold tabular-nums text-driver-muted">
                {item.quantity} ×
              </span>
              <span>{item.name}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {manifestUrl ? (
        <a
          href={manifestUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(driverButtonClassName({ variant: "outline" }), "self-start", LINK_FOCUS)}
        >
          <FileText className="h-4 w-4" strokeWidth={2.6} />
          Manifest (PDF)
        </a>
      ) : null}
    </DriverCard>
  );
}
