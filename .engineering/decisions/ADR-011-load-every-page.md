# ADR-011: Load every page of the view; scroll inside the chart

- **Status:** Accepted. Supersedes decision 9 (paging) of ADR-010; the rest of
  ADR-010 stands.
- **Date:** 2026-12-16
- **Deciders:** Yuri Porto
- **Context area:** pcf

## Context
A subgrid configured for 20 rows, over a view of 500 tasks, showed 20 tasks
and nothing said the rest existed.
- `init` called `setPageSize(5000)`, but the platform applies that only on the
  next data refresh, and nothing asked for one.
- `hasNextPage` was never read. ADR-010 had planned a notice; it was dropped
  when projects had about 119 tasks.
- A task whose parent is on a missing page renders as a root, so a partial
  page also shows a wrong tree.

## Decision
1. **Load every record automatically**, up to 5000. First `setPageSize` +
   `refresh()`; if pages are still missing, `loadNextPage()` until done.
2. **The rows move once per load:** the first page is drawn at once, then
   everything. In between the chart keeps what it shows and the toolbar says
   it is loading. Printing is disabled meanwhile. "Loading" is shown only while
   the host loads or a request with a timeout is pending, so it always ends.
3. **Say so when the list is incomplete**, on screen and on the print report.
4. **A subgrid keeps the height it has today** (its own row count) and the
   chart scrolls inside it. No new manifest property.
5. **Only the latest `updateView` draws**, because rendering awaits metadata.
6. The decisions live in `paging.ts`, pure and tested against fake hosts:
   hosts that ignore the page size, never answer, or replace rows. Rows the
   user changes mid-load (search, view switch, a save's refresh) start the load
   over; retries are limited so no host can cause endless requests.

## Alternatives considered
- **Infinite scroll** (the original request). Siblings are sorted by start
  date, so later pages insert rows in the middle; children jump under parents
  that arrive later; the time scale moves; the report prints only what was
  scrolled. Rejected.
- **Pager buttons, like the standard grid.** Splits the tree across pages.
  Rejected.
- **Raise the subgrid's row count.** The maximum is 250. A stopgap only.

## Consequences
- One extra request when the view has more than one page.
- The library draws every row, including those off screen, so cost grows with
  the number of records.
- To verify on deploy: whether a subgrid honours the page size after a
  refresh. If not, loading still completes, with more requests.

**Revisit if:** a view needs more than 5000 records, or drawing becomes slow
(then virtualize rows).
