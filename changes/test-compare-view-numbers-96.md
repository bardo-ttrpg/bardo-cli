### Fixed

- A player's `bardo spotlight` (and the spotlight in `brief`) names the event its count starts after by the view's own numbering, not the campaign's counter, so a GM-only event no longer shifts `sinceEvent` (#96). The twin-campaign tests now compare event, roll and revision numbers as printed instead of masking them.
