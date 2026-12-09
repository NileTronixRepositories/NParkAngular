# LPR entry identity

`lprVehicleDetected.vehicleNumber` is display text. It may omit characters
from the original capture. The entry screen fills the editable LPR field.
Selecting a tariff submits a regular ticket with the current field value.
A plate entered in a separate manual entry can be checked for membership
through the vehicle-only endpoint. Ticket submission goes through the
existing AddTicket and hardware acknowledgment workflow.

## Backend follow-up for automatic camera entry

Before re-enabling automatic subscriber entry from camera events, agree on
a versioned contract that carries the original captured plate alongside
the display text, or a capture reference that the backend can resolve to
the original plate and gate. Confirm that the backend uses the same
identity for membership lookup, subscriber button-lock eligibility, and
ticket submission. The backend must recheck expiry and active tickets or
conflicting reservations at entry submission.

Verify the contract against the deployed backend using Arabic and English
plates, spacing and English case variants, punctuation, different digit
systems, and zero-width characters. Include duplicate events, events
from another gate, and correlated hardware acknowledgment and timeout.
Events carrying only display text are eligible for regular ticket issuance.
