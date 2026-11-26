"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

export function PaginationControls({ page, pageSize, total, hasMore, onPageChange }: {
  page: number;
  pageSize: number;
  total: number;
  hasMore?: boolean;
  onPageChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return <nav className="admin-toolbar" aria-label="Pagination">
    <span className="admin-result-count">{total === 0 ? "0 records" : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total}`}</span>
    <div className="admin-row-actions">
      <button className="admin-button admin-button-quiet admin-button-small" onClick={() => onPageChange(page - 1)} disabled={page <= 1} aria-label="Previous page"><ChevronLeft size={15}/>Previous</button>
      <span className="admin-result-count">Page {page} of {pages}</span>
      <button className="admin-button admin-button-quiet admin-button-small" onClick={() => onPageChange(page + 1)} disabled={hasMore === undefined ? page >= pages : !hasMore} aria-label="Next page">Next<ChevronRight size={15}/></button>
    </div>
  </nav>;
}
