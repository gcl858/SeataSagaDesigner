import { describe, expect, it } from 'bun:test';
import { ProjectSimulatorSession } from './projectSession';
import { inspectSpelRule } from './spelEngine';
import type { VirtualProjectFile } from './types';

function buildTravelBookingProjectFiles(): VirtualProjectFile[] {
  return [
    {
      path: 'feature.yaml',
      content: `id: travel-booking
name: Travel Booking Orchestration
businessKeyField: bookingId
businessKeyMode: unique
alertStatuses:
  - BOOKING_MANUAL_REVIEW
`,
    },
    {
      path: 'specs/internal/travel-booking.yaml',
      content: `openapi: 3.0.3
info:
  title: Travel Booking Entry API
  version: 1.0.0
servers:
  - url: https://travel.example.test
paths:
  /api/v1/bookings:
    post:
      operationId: createBooking
      x-workflow-id: travelBooking
      x-business-key-field: bookingId
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required:
                - bookingId
                - airlineCode
                - totalPrice
                - customer
                - segments
              properties:
                bookingId:
                  type: string
                  example: BK-2026-0001
                airlineCode:
                  type: string
                  example: EVA
                totalPrice:
                  type: number
                  example: 42000
                currency:
                  type: string
                  enum: [TWD, USD, JPY]
                  example: TWD
                customer:
                  type: object
                  required: [name, email]
                  properties:
                    name:
                      type: string
                      example: Alice Chen
                    email:
                      type: string
                      format: email
                      example: alice@example.com
                segments:
                  type: array
                  minItems: 1
                  items:
                    type: object
                    properties:
                      from:
                        type: string
                        example: TPE
                      to:
                        type: string
                        example: NRT
      responses:
        '200':
          description: OK
  /api/v1/bookings/{bookingId}:
    get:
      operationId: queryBooking
      x-workflow-id: travelBooking
      x-query-mode: by-business-key
      x-business-key-param: bookingId
      parameters:
        - name: bookingId
          in: path
          required: true
          schema:
            type: string
      responses:
        '200':
          description: Booking status
    delete:
      operationId: cancelBooking
      x-workflow-id: travelBookingCancel
      x-business-key-field: bookingId
      x-business-key-mode: append-uuid
      parameters:
        - name: bookingId
          in: path
          required: true
          schema:
            type: string
        - name: reason
          in: query
          required: false
          schema:
            type: string
            example: CUSTOMER_REQUEST
      responses:
        '200':
          description: Cancelled
`,
    },
    {
      path: 'specs/external/airline.yaml',
      content: `openapi: 3.0.3
info:
  title: Airline Reservation Host
  version: 1.0.0
servers:
  - url: https://airline-host.example.test
paths:
  /airlines/{airlineCode}/reservations:
    post:
      operationId: reserveFlight
      x-mock-rules: ./_mocks/reserveFlight.rules.yaml
      parameters:
        - name: airlineCode
          in: path
          required: true
          schema:
            type: string
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                bookingId:
                  type: string
                totalPrice:
                  type: number
      responses:
        '200':
          description: Reserved
  /airlines/{airlineCode}/reservations/release:
    post:
      operationId: releaseFlight
      parameters:
        - name: airlineCode
          in: path
          required: true
          schema:
            type: string
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                bookingId:
                  type: string
      responses:
        '200':
          description: Released
          content:
            application/json:
              example:
                code: '100'
                released: true
`,
    },
    {
      path: 'specs/external/_mocks/reserveFlight.rules.yaml',
      content: `rules:
  - name: Blocked Airline Sentinel
    when: "#path['airlineCode'] == 'BLOCKED' || #root['totalPrice'] == 999999"
    httpcode: 200
    body:
      code: 'E_FLIGHT_FULL'
      message: Flight seat unavailable
  - name: Default Flight Success
    when: 'true'
    httpcode: 200
    body:
      code: '100'
      pnr: "PNR-\${#path['airlineCode']}-\${#root['bookingId']}"
`,
    },
    {
      path: 'specs/external/hotel.yaml',
      content: `openapi: 3.0.3
info:
  title: Hotel Partner API
  version: 1.0.0
paths:
  /hotels/reserve:
    post:
      operationId: reserveHotel
      x-mock-rules: ./_mocks/reserveHotel.rules.yaml
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                bookingId:
                  type: string
                totalPrice:
                  type: number
      responses:
        '200':
          description: OK
`,
    },
    {
      path: 'specs/external/_mocks/reserveHotel.rules.yaml',
      content: `rules:
  - name: Hotel Sold Out
    when: "#root['totalPrice'] == 888888"
    httpcode: 200
    body:
      code: 'E_HOTEL_FULL'
      message: Hotel sold out
  - name: Default Hotel Success
    when: 'true'
    httpcode: 200
    body:
      code: '100'
      hotelVoucher: "HTL-\${#root['bookingId']}"
`,
    },
    {
      path: 'statelang/travelBooking.saga.yaml',
      content: `Name: travelBooking
Comment: Non-financial multi-host Travel Booking Saga
StartState: ReserveFlight
Version: 1.0.0
States:
  ReserveFlight:
    Type: ServiceTask
    ServiceName: myOpenApiService
    ServiceMethod: callOpenApi
    CompensateState: ReleaseFlight
    Input:
      - reserveFlight
      - bookingId: $.bookingId
        airlineCode: $.airlineCode
        totalPrice: $.totalPrice
    Output:
      flightRes: $.$
    Status:
      "$Return.httpStatus == 200 && $Return.code == '100'": SU
      "$Return.httpStatus == 200 && $Return.code != '100'": FA
    Next: CheckFlightResult

  ReleaseFlight:
    Type: ServiceTask
    ServiceName: myOpenApiService
    ServiceMethod: callOpenApi
    Input:
      - releaseFlight
      - bookingId: $.bookingId
        airlineCode: $.airlineCode
    Output:
      releaseRes: $.$

  CheckFlightResult:
    Type: Choice
    Choices:
      - Expression: "[flightRes]['code'] == '100'"
        Next: ReserveHotel
    Default: FlightFailed

  ReserveHotel:
    Type: ServiceTask
    ServiceName: hotelGateway
    ServiceMethod: reserveHotel
    Input:
      - bookingId: $.bookingId
        totalPrice: $.totalPrice
    Output:
      hotelRes: $.$
    Status:
      "$Return.httpStatus == 200 && $Return.code == '100'": SU
      "$Return.httpStatus == 200 && $Return.code != '100'": FA
    Next: CheckHotelResult

  CheckHotelResult:
    Type: Choice
    Choices:
      - Expression: "[hotelRes]['code'] == '100'"
        Next: BuildSuccess
    Default: TriggerCompensate

  TriggerCompensate:
    Type: CompensationTrigger
    Next: RaiseReviewAlert

  RaiseReviewAlert:
    Type: ServiceTask
    ServiceName: opsAlertService
    ServiceMethod: raise
    Input:
      - workflowId: travelBooking
        businessKey: $.bookingId
        finalStatus: BOOKING_MANUAL_REVIEW
        message: Hotel reservation failed; flight released and flagged for review
    Output:
      alertRes: $.$
    Next: BuildCompensated

  BuildSuccess:
    Type: ScriptTask
    ScriptType: groovy
    ScriptContent: |
      return [
        finalStatus: 'CONFIRMED',
        bookingId: bookingId,
        airlineCode: airlineCode,
        totalPrice: totalPrice,
        pnr: flightRes.pnr,
        hotelVoucher: hotelRes.hotelVoucher,
        _finalHttpCode: 200
      ]
    Output:
      workflowdata: $.$
    Next: Succeed

  FlightFailed:
    Type: ScriptTask
    ScriptType: groovy
    ScriptContent: |
      return [
        finalStatus: 'FLIGHT_REJECTED',
        bookingId: bookingId,
        _finalHttpCode: 422
      ]
    Output:
      workflowdata: $.$
    Next: Succeed

  BuildCompensated:
    Type: ScriptTask
    ScriptType: groovy
    ScriptContent: |
      return [
        finalStatus: 'BOOKING_MANUAL_REVIEW',
        bookingId: bookingId,
        compensated: true,
        _finalHttpCode: 202
      ]
    Output:
      workflowdata: $.$
    Next: Succeed

  Succeed:
    Type: Succeed
`,
    },
    {
      path: 'statelang/travelBookingCancel.saga.yaml',
      content: `Name: travelBookingCancel
Comment: Looks up prior booking via auditLogService and verifies dynamic fields
StartState: LookupOriginal
Version: 1.0.0
States:
  LookupOriginal:
    Type: ServiceTask
    ServiceName: auditLogService
    ServiceMethod: findLatestExecution
    Input:
      - travelBooking
      - $.bookingId
    Output:
      orig: $.$
    Next: BuildCancelReply

  BuildCancelReply:
    Type: ScriptTask
    ScriptType: groovy
    ScriptContent: |
      return [
        finalStatus: orig.found ? 'CANCELLED' : 'NOT_FOUND',
        bookingId: bookingId,
        reason: reason,
        originalCustomer: orig.customer,
        originalPrice: orig.totalPrice,
        _finalHttpCode: orig.found ? 200 : 404
      ]
    Output:
      workflowdata: $.$
    Next: End

  End:
    Type: Succeed
`,
    },
    {
      path: 'reconciliation/profiles/travel-recon.yaml',
      content: `featureId: travel-booking
businessKeyField: bookingId
hosts:
  - hostId: AIRLINE_HOST
    label: Airline Flight Host
    format: csv
    keyColumn: bookingId
    amountColumn: totalPrice
    statusColumn: status
  - hostId: HOTEL_HOST
    label: Hotel Partner Host
    format: csv
    keyColumn: bookingId
    amountColumn: totalPrice
    statusColumn: status
`,
    },
  ];
}

describe('Universal non-financial project simulation', () => {
  it('extracts multi-branch OR and #path/#query sentinels in inspectSpelRule', () => {
    const insp = inspectSpelRule("#path['airlineCode'] == 'BLOCKED' || #root['totalPrice'] == 999999");
    expect(insp.valid).toBe(true);
    expect(insp.sentinelVariants?.length).toBe(2);
    expect(insp.sentinelVariants?.[0].path.airlineCode).toBe('BLOCKED');
    expect(insp.sentinelVariants?.[1].body.totalPrice).toBe(999999);
  });

  it('executes a complex Travel Booking Saga with 2-arg myOpenApiService, direct serviceMethod routing, dynamic audit lookup, custom alertStatuses, and dynamic reconciliation columns', async () => {
    const session = new ProjectSimulatorSession(buildTravelBookingProjectFiles(), {
      sourceLabel: 'travel-booking',
    });

    // Contract validation: 0 errors, and hotelGateway.reserveHotel gets EXT-03 info instead of warning
    const report = session.validateContracts();
    expect(report.errorCount).toBe(0);
    expect(report.issues.some((i) => i.ruleId === 'EXT-03' && i.target === 'travelBooking.ReserveHotel')).toBe(true);

    // Auto-synthesized scenarios include HAPPY + both OR branches + hotel sentinel
    expect(session.scenarios.some((s) => s.id === 'AUTO_HAPPY')).toBe(true);
    expect(session.scenarios.some((s) => s.steps[0]?.pathParams?.airlineCode === 'BLOCKED')).toBe(true);
    expect(session.scenarios.some((s) => s.steps[0]?.payload?.totalPrice === 999999)).toBe(true);
    expect(session.scenarios.some((s) => s.steps[0]?.payload?.totalPrice === 888888)).toBe(true);

    // 1. Happy Path via POST /api/v1/bookings with nested customer + segments[]
    const createOp = session.getEffectiveEntryOps().find((o) => o.opId === 'createBooking')!;
    const happyRes = await session.executeEntry({
      op: createOp,
      body: {
        bookingId: 'BK-HAPPY-001',
        airlineCode: 'EVA',
        totalPrice: 42000,
        currency: 'TWD',
        customer: { name: 'Alice Chen', email: 'alice@example.com' },
        segments: [{ from: 'TPE', to: 'NRT' }],
      },
    });
    expect(happyRes.httpStatus).toBe(200);
    expect((happyRes.responseBody as any).finalStatus).toBe('CONFIRMED');
    expect((happyRes.responseBody as any).pnr).toBe('PNR-EVA-BK-HAPPY-001');
    expect((happyRes.responseBody as any).hotelVoucher).toBe('HTL-BK-HAPPY-001');

    // 2. Query via GET /api/v1/bookings/{bookingId} (non-sequenceNumber businessKeyParam!)
    const queryOp = session.getEffectiveEntryOps().find((o) => o.opId === 'queryBooking')!;
    const queryRes = await session.executeEntry({
      op: queryOp,
      pathParams: { bookingId: 'BK-HAPPY-001' },
    });
    expect(queryRes.httpStatus).toBe(200);
    expect((queryRes.responseBody as any).found).toBe(true);
    expect((queryRes.responseBody as any).pnr).toBe('PNR-EVA-BK-HAPPY-001');

    // 3. Cancel via DELETE /api/v1/bookings/{bookingId}?reason=CHANGE_PLANS (dynamic auditLogService lookup)
    const cancelOp = session.getEffectiveEntryOps().find((o) => o.opId === 'cancelBooking')!;
    const cancelRes = await session.executeEntry({
      op: cancelOp,
      pathParams: { bookingId: 'BK-HAPPY-001' },
      queryParams: { reason: 'CHANGE_PLANS' },
    });
    expect(cancelRes.httpStatus).toBe(200);
    expect((cancelRes.responseBody as any).finalStatus).toBe('CANCELLED');
    expect((cancelRes.responseBody as any).reason).toBe('CHANGE_PLANS');
    expect((cancelRes.responseBody as any).originalCustomer?.name).toBe('Alice Chen');
    expect((cancelRes.responseBody as any).originalPrice).toBe(42000);

    // 4. Hotel failure triggers Compensation (ReleaseFlight) + Custom Alert Status (BOOKING_MANUAL_REVIEW)
    const compRes = await session.executeEntry({
      op: createOp,
      body: {
        bookingId: 'BK-COMP-002',
        airlineCode: 'JAL',
        totalPrice: 888888,
        currency: 'JPY',
        customer: { name: 'Bob Lin', email: 'bob@example.com' },
        segments: [{ from: 'TSA', to: 'HND' }],
      },
    });
    expect(compRes.httpStatus).toBe(202);
    expect((compRes.responseBody as any).finalStatus).toBe('BOOKING_MANUAL_REVIEW');
    expect(session.stateStore.exceptionCases.some((c) => c.businessKey === 'BK-COMP-002')).toBe(true);

    // 5. Dynamic Reconciliation rows & CSV use totalPrice + AIRLINE_HOST / HOTEL_HOST (zero banking hardcoding)
    const rows = session.stateStore.buildReconciliationRows(session.bundle.reconciliationProfiles);
    const happyRow = rows.find((r) => r.businessKey === 'BK-HAPPY-001');
    expect(happyRow).toBeDefined();
    expect(happyRow?.summaryFields.totalPrice).toBe('42000');
    expect(happyRow?.hostStatuses.AIRLINE_HOST).toBe('SUCCESS');
    expect(happyRow?.hostStatuses.HOTEL_HOST).toBe('SUCCESS');

    const compRow = rows.find((r) => r.businessKey === 'BK-COMP-002');
    expect(compRow?.hasCompensation).toBe(true);
    expect(compRow?.hasExceptionCase).toBe(true);
    expect(compRow?.hostStatuses.AIRLINE_HOST).toBe('ROLLED_BACK');

    const csv = session.stateStore.exportReconciliationCsv(session.bundle.reconciliationProfiles);
    expect(csv).toContain('totalPrice');
    expect(csv).toContain('AIRLINE_HOST');
    expect(csv).toContain('HOTEL_HOST');
  });

  it('supports projects with NO feature.yaml and NO specs/internal/ via auto-synthesized Direct Workflow Entrypoint', async () => {
    const minimalFiles: VirtualProjectFile[] = [
      {
        path: 'specs/external/inventory.yaml',
        content: `openapi: 3.0.3
info:
  title: Inventory Service
  version: 1.0.0
paths:
  /inventory/lock:
    post:
      operationId: lockInventory
      x-mock-rules: ./_mocks/lockInventory.rules.yaml
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                sku:
                  type: string
                  example: SKU-100
      responses:
        '200':
          description: OK
`,
      },
      {
        path: 'specs/external/_mocks/lockInventory.rules.yaml',
        content: `rules:
  - name: Out of Stock
    when: "#root['sku'] == 'SKU-OOS'"
    httpcode: 200
    body:
      code: 'E_OOS'
      locked: false
  - name: Default Lock OK
    when: 'true'
    httpcode: 200
    body:
      code: '100'
      locked: true
`,
      },
      {
        path: 'statelang/orderFulfillment.saga.yaml',
        content: `Name: orderFulfillment
StartState: LockStock
States:
  LockStock:
    Type: ServiceTask
    ServiceName: inventoryClient
    ServiceMethod: lockInventory
    Input:
      - sku: $.sku
        orderId: $.orderId
    Output:
      stockRes: $.$
    Next: Done
  Done:
    Type: ScriptTask
    ScriptType: groovy
    ScriptContent: |
      return [
        finalStatus: stockRes.locked ? 'FULFILLED' : 'OUT_OF_STOCK',
        sku: sku,
        _finalHttpCode: stockRes.locked ? 200 : 409
      ]
    Output:
      workflowdata: $.$
    Next: Succeed
  Succeed:
    Type: Succeed
`,
      },
    ];

    const session = new ProjectSimulatorSession(minimalFiles, { sourceLabel: 'minimal-order' });
    const entryOps = session.getEffectiveEntryOps();
    expect(entryOps.length).toBe(1);
    expect(entryOps[0].isSyntheticDirect).toBe(true);
    expect(entryOps[0].path).toBe('/_direct/orderFulfillment');

    // Auto-synthesized scenarios include happy + SKU-OOS sentinel
    expect(session.scenarios.length).toBe(2);

    const matrix = await session.runAllScenarios();
    expect(matrix.failed).toBe(0);
    expect(matrix.passed).toBe(2);

    // Explicitly verify the OOS sentinel returned HTTP 409
    const oosRes = await session.executeEntry({
      op: entryOps[0],
      body: { orderId: 'ORD-OOS-1', sku: 'SKU-OOS' },
    });
    expect(oosRes.httpStatus).toBe(409);
    expect((oosRes.responseBody as any).finalStatus).toBe('OUT_OF_STOCK');
  });

  it('supports zero-vendor-extension standard OpenAPI + Apache Seata JSON in custom directories (api/ + workflows/) with standard REST responses and no workflowdata', async () => {
    const standardRestProject: VirtualProjectFile[] = [
      {
        path: 'my-checkout/api/internal/orders.yaml',
        content: `openapi: 3.0.3
info:
  title: Checkout API
  version: 1.0.0
paths:
  /orders:
    post:
      operationId: submitOrder
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [orderId, amountCents]
              properties:
                orderId:
                  type: string
                  example: ORD-9001
                amountCents:
                  type: integer
                  example: 2500
      responses:
        '200':
          description: Order created
`,
      },
      {
        path: 'my-checkout/api/external/stripe.yaml',
        content: `openapi: 3.0.3
info:
  title: Stripe Payments
  version: 1.0.0
paths:
  /v1/charges:
    post:
      operationId: chargeCard
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                orderId:
                  type: string
                amountCents:
                  type: integer
      responses:
        '200':
          description: Charge object
`,
      },
      {
        // Discovered purely by convention (_mocks/<operationId>.rules.yaml) without x-mock-rules!
        path: 'my-checkout/api/external/_mocks/chargeCard.rules.yaml',
        content: `rules:
  - name: Declined card
    when: "#root['amountCents'] == 99999"
    httpcode: 200
    body:
      id: ch_declined
      status: DECLINED
      reason: insufficient_funds
  - name: Healthy REST charge
    when: 'true'
    httpcode: 200
    body:
      id: "ch_\${#root['orderId']}"
      status: SUCCEEDED
      code: OK
`,
      },
      {
        // Plain Apache Seata JSON in workflows/ folder (no statelang/, no .saga.yaml, no workflowdata!)
        path: 'my-checkout/workflows/order_payment.json',
        content: JSON.stringify(
          {
            Name: 'order_payment',
            StartState: 'ChargeCard',
            Version: '1.0.0',
            States: {
              ChargeCard: {
                Type: 'ServiceTask',
                ServiceName: 'stripeClient',
                ServiceMethod: 'chargeCard',
                Input: [
                  {
                    orderId: '$.orderId',
                    amountCents: '$.amountCents',
                  },
                ],
                Output: {
                  chargeResult: '$.#root',
                },
                Next: 'Done',
              },
              Done: {
                Type: 'Succeed',
              },
            },
          },
          null,
          2
        ),
      },
    ];

    const session = new ProjectSimulatorSession(standardRestProject);
    const report = session.validateContracts();
    expect(report.errorCount).toBe(0);

    // Entry op had NO x-workflow-id, yet auto-bound to rootMachineName ('order_payment')
    const entryOp = session.getEffectiveEntryOps().find((o) => o.opId === 'submitOrder');
    expect(entryOp).toBeDefined();
    expect(entryOp?.workflowId).toBe('order_payment');

    // Mock rule file discovered purely by _mocks/chargeCard.rules.yaml convention
    expect(session.mockServer.getRulesForOp('chargeCard').length).toBe(2);

    // 1. Healthy standard REST response ({ status: 'SUCCEEDED', code: 'OK' }) is NOT flagged as BUSINESS error
    const okRes = await session.executeEntry({
      op: entryOp!,
      body: { orderId: 'ORD-REST-1', amountCents: 2500 },
    });
    expect(okRes.httpStatus).toBe(200);
    const okBody = okRes.responseBody as Record<string, any>;
    expect(okBody.chargeResult?.id).toBe('ch_ORD-REST-1');
    expect(okBody.chargeResult?.status).toBe('SUCCEEDED');
    expect(okBody.chargeResult?.errorType).toBeUndefined();
    // Internal engine keys are stripped cleanly even when Saga doesn't emit `workflowdata`
    expect(okBody._business_key_).toBeUndefined();
    expect(okBody._preflight_validated).toBeUndefined();

    // Re-running the same orderId on a project that didn't opt into `businessKeyMode: unique` succeeds (no unexpected 409)
    const repeatRes = await session.executeEntry({
      op: entryOp!,
      body: { orderId: 'ORD-REST-1', amountCents: 2500 },
    });
    expect(repeatRes.httpStatus).toBe(200);

    // Explicitly passing X-Idempotency-Mode: unique enforces 409 on demand
    const uniqueRes = await session.executeEntry({
      op: entryOp!,
      headers: { 'X-Idempotency-Mode': 'unique' },
      body: { orderId: 'ORD-REST-1', amountCents: 2500 },
    });
    expect(uniqueRes.httpStatus).toBe(409);

    // 2. REST business decline ({ status: 'DECLINED' }) IS properly tagged as errorType: 'BUSINESS'
    const failRes = await session.executeEntry({
      op: entryOp!,
      body: { orderId: 'ORD-REST-2', amountCents: 99999 },
    });
    const failBody = failRes.responseBody as Record<string, any>;
    expect(failBody.chargeResult?.status).toBe('DECLINED');
    expect(failBody.chargeResult?.errorType).toBe('BUSINESS');

    // 3. Generic severity inference for custom non-banking alert statuses
    const p0 = session.stateStore.recordAlertAndCase({
      workflowId: 'order_payment',
      businessKey: 'ORD-P0',
      sequenceNumber: 'ORD-P0',
      finalStatus: 'PAYMENT_COMPENSATION_FAILED',
      message: 'Refund failed',
    });
    expect(p0.alert.severity).toBe('P0');
    const p1 = session.stateStore.recordAlertAndCase({
      workflowId: 'order_payment',
      businessKey: 'ORD-P1',
      sequenceNumber: 'ORD-P1',
      finalStatus: 'MANUAL_REVIEW_NEEDED',
      message: 'Needs ops review',
    });
    expect(p1.alert.severity).toBe('P1');
  });

  it('supports Apache Seata parent+child SubStateMachine with Fail state, Catch->CompensationTrigger, positional Input args, HTTP 201/204, and Custom Bean Stubs resolving validator warnings', async () => {
    const apacheSeataFiles: VirtualProjectFile[] = [
      {
        path: 'seata-native/specs/internal/orders.yaml',
        content: `openapi: 3.0.3
info:
  title: Native Seata Orders
  version: 1.0.0
paths:
  /api/orders:
    post:
      operationId: createSeataOrder
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [orderId, qty]
              properties:
                orderId:
                  type: string
                  example: ORD-SEATA-1
                qty:
                  type: integer
                  example: 2
      responses:
        '201':
          description: Created
`,
      },
      {
        path: 'seata-native/specs/external/warehouse.yaml',
        content: `openapi: 3.0.3
info:
  title: Warehouse API
  version: 1.0.0
paths:
  /warehouse/reserve:
    post:
      operationId: reserveStock
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                orderId:
                  type: string
                qty:
                  type: integer
      responses:
        '201':
          description: Reserved
          content:
            application/json:
              example:
                reservationId: RSV-001
                status: CREATED
  /warehouse/release/{orderId}:
    delete:
      operationId: releaseStock
      parameters:
        - name: orderId
          in: path
          required: true
          schema:
            type: string
      responses:
        '204':
          description: Released with no content
`,
      },
      {
        path: 'seata-native/statelang/parentOrder.json',
        content: JSON.stringify(
          {
            Name: 'parentOrder',
            StartState: 'ReserveInventory',
            Version: '1.0.0',
            States: {
              ReserveInventory: {
                Type: 'ServiceTask',
                ServiceName: 'warehouseClient',
                ServiceMethod: 'reserveStock',
                CompensateState: 'ReleaseInventory',
                Input: ['$.[orderId]', '$.[qty]'],
                Output: {
                  reserveOut: '$.#root',
                },
                Next: 'RunBillingSub',
              },
              ReleaseInventory: {
                Type: 'ServiceTask',
                ServiceName: 'warehouseClient',
                ServiceMethod: 'releaseStock',
                IsForCompensation: true,
                Input: ['$.[orderId]'],
                Output: {
                  releaseOut: '$.#root',
                },
              },
              RunBillingSub: {
                Type: 'SubStateMachine',
                StateMachineName: 'childBilling',
                Input: [{ orderId: '$.[orderId]', qty: '$.[qty]' }],
                Output: {
                  billingOut: '$.#root',
                },
                Catch: [
                  {
                    Exceptions: ['java.lang.Throwable'],
                    Next: 'CompensateAll',
                  },
                ],
                Next: 'OrderDone',
              },
              CompensateAll: {
                Type: 'CompensationTrigger',
                Next: 'OrderFailed',
              },
              OrderFailed: {
                Type: 'Fail',
                ErrorCode: 'BILLING_ABORTED',
                Message: 'Order compensated after billing failure',
              },
              OrderDone: {
                Type: 'Succeed',
              },
            },
          },
          null,
          2
        ),
      },
      {
        path: 'seata-native/statelang/childBilling.json',
        content: JSON.stringify(
          {
            Name: 'childBilling',
            StartState: 'CheckRiskBean',
            Version: '1.0.0',
            States: {
              CheckRiskBean: {
                Type: 'ServiceTask',
                ServiceName: 'riskEngine',
                ServiceMethod: 'scoreOrder',
                Input: ['$.[orderId]', '$.[qty]'],
                Output: {
                  riskScore: '$.#root',
                },
                Next: 'CheckQty',
              },
              CheckQty: {
                Type: 'Choice',
                Choices: [
                  {
                    Expression: '[qty] > 10',
                    Next: 'BillingFail',
                  },
                ],
                Default: 'BillingOk',
              },
              BillingFail: {
                Type: 'Fail',
                ErrorCode: 'LIMIT_EXCEEDED',
                Message: 'Quantity exceeds billing limit',
              },
              BillingOk: {
                Type: 'Succeed',
              },
            },
          },
          null,
          2
        ),
      },
    ];

    const session = new ProjectSimulatorSession(apacheSeataFiles);

    // Before adding stub, contract validator reports SV-03 warning for riskEngine.scoreOrder
    const reportBefore = session.validateContracts();
    expect(reportBefore.issues.some((i) => i.ruleId === 'SV-03' && i.missingBean?.serviceName === 'riskEngine')).toBe(true);

    // Registering a Custom Bean Stub clears SV-03 warning immediately
    session.setCustomBeanStub('riskEngine', 'scoreOrder', { risk: 'LOW' });
    const reportAfter = session.validateContracts();
    expect(reportAfter.issues.some((i) => i.ruleId === 'SV-03')).toBe(false);

    const createOp = session.getEffectiveEntryOps()[0];

    // 1. Happy path: positional Input args mapped to External OpenAPI -> HTTP 201 from OpenAPI spec!
    const okRes = await session.executeEntry({
      op: createOp,
      body: { orderId: 'ORD-S-1', qty: 2 },
    });
    expect(okRes.httpStatus).toBe(201);
    expect(okRes.externalTraffic[0].responseStatus).toBe(201);
    expect((okRes.externalTraffic[0].requestBody as Record<string, unknown>).orderId).toBe('ORD-S-1');
    expect((okRes.externalTraffic[0].requestBody as Record<string, unknown>).qty).toBe(2);

    // 2. Child Fail state -> Parent SubStateMachine Catch -> CompensationTrigger -> External 204 DELETE releaseStock -> Parent Fail state returns HTTP 500 + errorCode!
    const failRes = await session.executeEntry({
      op: createOp,
      body: { orderId: 'ORD-S-2', qty: 50 },
    });
    expect(failRes.httpStatus).toBe(500);
    expect((failRes.responseBody as Record<string, unknown>).errorCode).toBe('BILLING_ABORTED');
    expect((failRes.responseBody as Record<string, unknown>).finalStatus).toBe('COMPENSATED');
    expect(failRes.simulationResult?.compensatedStates).toContain('ReleaseInventory');
    const releaseCall = failRes.externalTraffic.find((t) => t.opId === 'releaseStock');
    expect(releaseCall).toBeDefined();
    expect(releaseCall?.responseStatus).toBe(204);
    expect(releaseCall?.path).toBe('/warehouse/release/ORD-S-2');
  });

  it('disambiguates duplicate operationIds across multiple external specs and supports arbitrary OpenAPI wrapper bean names', async () => {
    const multiSpecFiles: VirtualProjectFile[] = [
      {
        path: 'specs/external/svcA.yaml',
        content: `openapi: 3.0.3
info:
  title: Service A
  version: 1.0.0
paths:
  /a/run:
    post:
      operationId: execute
      x-mock-rules:
        - when: 'true'
          httpcode: 200
          body:
            provider: SERVICE_A
            ok: true
      responses:
        '200':
          description: OK
`,
      },
      {
        path: 'specs/external/svcB.yaml',
        content: `openapi: 3.0.3
info:
  title: Service B
  version: 1.0.0
paths:
  /b/run:
    post:
      operationId: execute
      x-mock-rules:
        - when: 'true'
          httpcode: 200
          body:
            provider: SERVICE_B
            ok: true
      responses:
        '200':
          description: OK
`,
      },
      {
        path: 'statelang/dualCall.saga.yaml',
        content: `Name: dualCall
StartState: CallA
States:
  CallA:
    Type: ServiceTask
    ServiceName: customHttpClient
    ServiceMethod: invoke
    Input:
      - specs/external/svcA.yaml#execute
      - reqId: $.reqId
    Output:
      resA: $.$
    Next: CallB
  CallB:
    Type: ServiceTask
    ServiceName: customHttpClient
    ServiceMethod: invoke
    Input:
      - specs/external/svcB.yaml#execute
      - reqId: $.reqId
    Output:
      resB: $.$
    Next: Done
  Done:
    Type: Succeed
`,
      },
    ];

    const session = new ProjectSimulatorSession(multiSpecFiles);
    const report = session.validateContracts();
    expect(report.errorCount).toBe(0);
    expect(report.warningCount).toBe(0);
    expect(report.issues.filter((i) => i.ruleId === 'EXT-03').length).toBe(2);

    const directOp = session.getEffectiveEntryOps()[0];
    const res = await session.executeEntry({
      op: directOp,
      body: { reqId: 'REQ-DUAL-1' },
    });
    expect(res.httpStatus).toBe(200);
    const body = res.responseBody as Record<string, any>;
    expect(body.resA?.provider).toBe('SERVICE_A');
    expect(body.resB?.provider).toBe('SERVICE_B');
    expect(res.externalTraffic.map((t) => t.path)).toEqual(['/a/run', '/b/run']);
  });
});
