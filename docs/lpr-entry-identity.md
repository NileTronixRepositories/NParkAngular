# LPR entry identity

The entrance cashier screen trusts `lprVehicleDetected.vehicleNumber` for the
selected gate. It sends the received value to
`GET /api/ParkingMemberships/IsMemberShip?VehicleNumber=…`. Only the editable
field and header use display formatting. The backend owns normalization and
exact matching. Report any mismatch between the captured and delivered
identity separately.

## Entry decisions

- A positive lookup starts a subscriber request through `AddTicketV2` with
  `IsSubscriber=true`, the vehicle number and a card number when available.
  The backend validates eligibility, conflicting tickets and reservations,
  and sets the zero base price. The cashier supplies no tariff or payment.
- A negative camera lookup leaves visitor issuance to the cashier. The
  existing automatic exit-collection behavior for typed plates is unchanged.
  Submitting from the screen checks the current plate again.
- A failed or malformed lookup blocks issuance. An eligibility rejection
  displays the backend error. Neither path creates a visitor ticket.
- Gates requiring a scanner still require a scanner attachment. If the
  photo was missing, submit the plate again after scanning.

## Concurrency and recovery

Only the latest plate survives gate setup or a pending lookup. Editing the
plate cancels its prior lookup and clears the previous tariff and card data.
The existing identity key suppresses duplicates without changing the lookup
value. The ten-second subscriber duplicate window starts on confirmed issuance.

An unresolved submission blocks a new ticket. Replay an uncertain HTTP
submission with its original client request ID and attachments. Retry a
failed gate attempt only when authorized, using the existing entry request.
The screen never sends a separate gate-open command for subscriber entry.
A hardware acknowledgement alone does not display success. The backend
must confirm issuance with a ticket ID.

## Verification

Run the entry, membership, gate and finance contract suites with

```sh
npm test -- --watch=false --browsers=ChromeHeadless --include="src/app/Feature/Entry-Component/**/*.spec.ts" --include="src/app/Services/Tickets/membership-card.service.spec.ts" --include="src/app/Services/Finance/finance-v2-api.spec.ts" --include="src/app/Services/Tickets/entry-ack-issuance.spec.ts" --include="src/app/Services/Gate/gate-operation-v2.spec.ts"
```

The browser integration test uses the Angular template, HTTP services and
multipart serialization with simulated SignalR and HTTP responses. On a
designated test gate, also verify Arabic spacing, English case variants,
expired and active-ticket rejections, required scans, a delayed ACK and a
timeout followed by an authorized retry. Check the backend for one ticket
at zero base price and one gate operation per authorized attempt.
