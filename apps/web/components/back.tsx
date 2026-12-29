"use client";

import { Icon } from "@/lib/icons";

/** Back beside the path of every page (ADR 0213, P7): the browser's own, where a non-technical educator looks for it. Forward went with ADR 0295: one more button on every page for what the browser has. */
export function Back() {
  return (
    <span className="b-hist" data-block="HistoryNav">
      <button type="button" aria-label="Back" onClick={() => history.back()}>
        <Icon name="previous" size={16} />
      </button>
    </span>
  );
}
