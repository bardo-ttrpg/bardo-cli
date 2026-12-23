### Changed

- Release downloads (the five programs, `SHA256SUMS` and `bardo.mcpb`) carry GitHub build provenance, checked with `gh attestation verify <file> -R bardo-ttrpg/bardo-cli`.
- A GitHub release stays a draft until every download is attached, then is published as the latest.
