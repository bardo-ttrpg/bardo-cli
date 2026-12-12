### Fixed

- CI: Windows process tests no longer fail when a spawn stalls past 20 s, the check-advice concurrency test now sets BARDO_TESTING so its 30 s lock wait applies, and a failing noninterference part reports its seed and play at once instead of timing out.
