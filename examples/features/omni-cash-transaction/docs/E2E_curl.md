# omni-cash-transaction E2E curl 測試案例全集

> 對應特徵：`features/omni-cash-transaction`（信用卡臨櫃現金繳款 / 主動取消，Seata Saga Zero-TC）
> 對應自動化測試：[OmniCashTransactionWorkflowTest.java](../tests/OmniCashTransactionWorkflowTest.java)
> 對應狀態機：[omni_cash_transaction.saga.yaml](../statelang/omni_cash_transaction.saga.yaml)、[repayment_cash_deposit.saga.yaml](../statelang/repayment_cash_deposit.saga.yaml)、[repayment_cash_cancellation.saga.yaml](../statelang/repayment_cash_cancellation.saga.yaml)
> 對應 Mock 規則：`specs/external/_mocks/*.rules.yaml`

---

## 0. 前置條件

### 0.1 啟動順序（三服務）

```bash
# 終端機 1：外部下游 OpenAPI Mock Server (:8091) —— 必須先啟動
java -jar distribution/mock-server/target/mock-server-1.0.0-SNAPSHOT.jar

# 終端機 2：線上交易微服務 (:8080)
java -jar distribution/transfer-app/target/transfer-app-1.0.0-SNAPSHOT.jar

# 終端機 3：獨立對帳監控微服務 (:8090)
java -jar distribution/reconciliation-app/target/reconciliation-app-1.0.0-SNAPSHOT.jar
```

或使用一鍵腳本（可保留服務供手動操作）：

```bash
SKIP_BUILD=1 KEEP_RUNNING=1 bash scripts/verify.sh
```

### 0.2 環境變數

```bash
export BASE=http://localhost:8080
export MOCK=http://localhost:8091
export RECON=http://localhost:8090
export CARD=4111222233334444
export TOKEN=your-internal-token   # myhello.admin.internal-token
```

### 0.3 共用 Payload 範本

```bash
# 正向繳款 (operationType=A)
cat > /tmp/a.json <<'EOF'
{
  "creditcardid": "4111222233334444",
  "partyId": "A123456789",
  "branchCode": "070",
  "transactionDate": "20260805",
  "transactionDateTime": "15061655",
  "postingDayType": "A",
  "postingDate": "20260805",
  "paymentSourceCode": "2500P",
  "operationType": "A",
  "amount": "0000011758",
  "sequenceNumber": "SEQE2E0000000001"
}
EOF
```

---

## 1. Mock 哨兵金額對照表

所有下游行為由 `specs/external/_mocks/*.rules.yaml` 依 `amount` 決定（規則由上而下第一條命中者勝，末條 catch-all 為成功）。

| amount | 核心入帳 Execute | 信用卡 Repayment Execute | 信用卡 Repayment Query | 核心 Rollback | 信用卡 Repayment Rollback | 核心 Restore |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `0000010000`（一般） | 200 成功 | 200 成功 | — | — | — | — |
| `0000000001` | **200 拒絕 E0024** | — | — | — | — | — |
| `0000000002` | 200 成功 | **200 拒絕 E0031** | — | 200 成功 | — | 200 成功 |
| `0000000003` | 200 成功 | **200 拒絕 E0031** | — | **200 失敗 E0050** | — | 200 成功 |
| `0000000004` | 200 成功 | 200 成功 | — | **200 失敗 E0051** | — | 200 成功 |
| `0000000005` | 200 成功 | 200 成功 | — | 200 成功 | **200 失敗 E0032** | 200 成功 |
| `0000000006` | 200 成功 | 200 成功 | — | 200 成功 | **200 失敗 E0032** | **200 失敗 E0052** |
| `0000000007` | 200 成功 | **503 UN** | **SUCCESS** | — | — | — |
| `0000000008` | 200 成功 | **503 UN** | **NOT_FOUND** | 200 成功 | — | — |
| `0000000009` | 200 成功 | **503 UN** | **503 逾時** | — | — | — |
| `999999999500` | **500 E9000** | **500 E9001** | — | — | — | — |

---

## 2. 場景總覽

| 編號 | 層級 | 情境 | 觸發條件 | 預期 HTTP | 預期 finalStatus |
| :---: | :---: | :--- | :--- | :---: | :--- |
| P1 | Parent | 無效 operationType | `operationType: "Z"` | 400 | `REJECTED_VALIDATION` |
| P2 | Parent | 取消缺原序號 | `B` + `originalSequenceNumber: null` | 400 | `REJECTED_VALIDATION` (E0002) |
| P3 | Parent | 繳款夾帶原序號 | `A` + 填 `originalSequenceNumber` | 400 | `REJECTED_VALIDATION` (E0002) |
| P4 | Parent | 身分證格式錯誤 | `partyId: "INVALID_ID"` | 400 | `REJECTED_VALIDATION` |
| P4a | Parent | 金額必須 > 0 | `amount: "0000000000"` | 400 | `REJECTED_VALIDATION` (E0003) |
| P4b | Parent | 非法公曆日期 | `transactionDate: "20260230"` | 400 | `REJECTED_VALIDATION` (E0004) |
| P4c | Parent | 入帳日早於交易日 | `postingDate: "20260801"` | 400 | `REJECTED_VALIDATION` (E0005) |
| P4d | Parent | 契約型別不符 | `amount: "NOT_A_NUMBER"` | 400 | `REJECTED_VALIDATION` |
| P5 | Parent | 重複業務鍵 | 同 `sequenceNumber` 二次送出 | 409 | `DUPLICATE_BUSINESS_KEY` |
| A1 | Child A | 正向繳款成功 | 正常金額 | 200 | `SUCCESS` |
| A2 | Child A | 核心業務拒絕 | `0000000001` | 200 | `FAILED` (E0024) |
| A3 | Child A | 信用卡拒絕→LIFO 回沖 | `0000000002` | 200 | `ROLLED_BACK` (E0031) |
| A4 | Child A | 信用卡拒絕→回沖亦失敗 | `0000000003` | 409 | `ROLLBACK_FAILED` |
| A5 | Child A | 核心主機 500 | `999999999500` | 202 | `PENDING_RECONCILIATION` |
| U1 | Child A | UN 逾時→反查成功 | `0000000007` | 200 | `SUCCESS` |
| U2 | Child A | UN 逾時→反查查無→回沖 | `0000000008` | 200 | `ROLLED_BACK` |
| U3 | Child A | UN 逾時→反查亦逾時 | `0000000009` | 202 | `PENDING_RECONCILIATION` |
| B1 | Child B | 主動取消成功 | 對 A1 成功交易取消 | 200 | `CANCELLED` |
| B2 | Child B | 原交易查無 | 虛構 `originalSequenceNumber` | 500 | `LOOKUP_FAILED` |
| B3 | Child B | 原交易非 SUCCESS | 對 A2 失敗交易取消 | 403 | `CANCEL_REJECTED` |
| B4 | Child B | 重複取消 | 對同一筆已取消交易再取消 | 403 | `CANCEL_REJECTED` |
| B5 | Child B | 取消時核心沖正失敗 | `0000000004` | 200 | `CANCEL_FAILED` |
| B6 | Child B | 信用卡沖銷失敗→還原成功 | `0000000005` | 200 | `CANCEL_ROLLED_BACK` |
| B7 | Child B | 信用卡沖銷失敗→還原亦失敗 | `0000000006` | 409 | `CANCEL_ROLLBACK_FAILED` |
| B8 | Child B | 取消金額不符 | 金額與原交易不同 | 403 | `CANCEL_REJECTED` (E0041) |
| B9 | Child B | 跨營業日取消 | 交易日與原交易不同 | 403 | `CANCEL_REJECTED` (E0043) |
| B10 | Child B | 取消序號 == 原序號 | 同一序號 | 400 | `REJECTED_VALIDATION` (E0006) |
| Q1 | API | 單筆交易狀態查詢 | `GET .../{seq}` | 200 | `SUCCESS` |
| Q2 | API | 查詢不存在序號 | `GET .../NOT_EXIST` | 404 | `NOT_FOUND` |
| R1 | API | 三態冪等重放（同指紋） | `X-Idempotency-Mode: replay` | 200 | `SUCCESS` + `X-Idempotent-Replay: true` |
| R2 | API | 冪等指紋衝突 | 同序號不同金額 | 409 | `IDEMPOTENCY_CONFLICT` |
| M1 | 治理 | 異常工單查詢 | `GET /internal/admin/cases` | 200 | — |
| M2 | 治理 | 四眼覆核（Maker 提交） | `POST .../submit` | 200 | `PENDING_APPROVAL` |
| M3 | 治理 | 同人自核禁止 | `POST .../approve` 同 makerId | 400 | — |
| M4 | 治理 | 四眼覆核（Checker 核准） | `POST .../approve` 異人 | 200 | `WRITTEN_OFF` |
| M5 | 治理 | 特徵熱重載 | `POST /internal/admin/features/reload` | 200 | `reloaded: true` |

---

## 3. Parent 層防呆與契約驗證（P1 ~ P5）

### P1 無效 operationType（不佔用唯一業務鍵）

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"Z","amount":"0000010000","sequenceNumber":"SEQE2EP10000001"}'
```

**預期**：`HTTP 400`、`X-Final-Http-Code: 400`、`finalStatus: REJECTED_VALIDATION`、`status: 1`

> Pre-Flight 攔截不佔用 business key，修正後可用同一序號重送成功：

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000010000","sequenceNumber":"SEQE2EP10000001"}'
```

**預期**：`HTTP 200`、`finalStatus: SUCCESS`

---

### P2 operationType=B 未填 originalSequenceNumber（E0002）

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"B","amount":"0000010000","sequenceNumber":"SEQE2EP20000001","originalSequenceNumber":null}'
```

**預期**：`HTTP 400`、`finalStatus: REJECTED_VALIDATION`、`errors[0].error_code: E0002`

---

### P3 operationType=A 夾帶 originalSequenceNumber（E0002）

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000010000","sequenceNumber":"SEQE2EP30000001","originalSequenceNumber":"SEQE2EORIG00001"}'
```

**預期**：`HTTP 400`、`finalStatus: REJECTED_VALIDATION`、`errors[0].error_code: E0002`

---

### P4 身分證號格式錯誤

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"INVALID_ID","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000010000","sequenceNumber":"SEQE2EP40000001"}'
```

**預期**：`HTTP 400`、`finalStatus: REJECTED_VALIDATION`

---

### P4a 交易金額必須大於 0（E0003）

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000000000","sequenceNumber":"SEQE2EAMT000001"}'
```

**預期**：`HTTP 400`、`errors[0].error_code: E0003`

---

### P4b 非合法公曆日期（E0004）

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260230","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000010000","sequenceNumber":"SEQE2EDATE00001"}'
```

**預期**：`HTTP 400`、`errors[0].error_code: E0004`

---

### P4c postingDate 不得早於 transactionDate（E0005）

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260801","paymentSourceCode":"2500P","operationType":"A","amount":"0000010000","sequenceNumber":"SEQE2EPOST00001"}'
```

**預期**：`HTTP 400`、`errors[0].error_code: E0005`

---

### P4d 契約型別不符（amount 非數字）

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"NOT_A_NUMBER","sequenceNumber":"SEQE2EP40000002"}'
```

**預期**：`HTTP 400`、`finalStatus: REJECTED_VALIDATION`

---

### P5 重複業務鍵（409 DUPLICATE_BUSINESS_KEY）

```bash
# 第一次
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000010000","sequenceNumber":"SEQE2EDUP000001"}'
# → HTTP 200 SUCCESS

# 第二次（相同序號）
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000010000","sequenceNumber":"SEQE2EDUP000001"}'
```

**預期**：第二次 `HTTP 409`、`finalStatus: DUPLICATE_BUSINESS_KEY`

---

## 4. Child A 正向繳款（A1 ~ A5）

### A1 正向繳款成功

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000011758","sequenceNumber":"SEQE2EA10000001"}'
```

**預期**：`HTTP 200`、`X-Final-Http-Code: 200`、`status: 0`、`finalStatus: SUCCESS`，且回應 **不含** `message` / `errors` 欄位

驗證下游確實走完核心入帳 + 信用卡還款：

```bash
curl -s "$MOCK/_mock/api/logs?limit=20" | python3 -c "import json,sys;d=json.load(sys.stdin);[print(e.get('method'),e.get('path')) for e in d.get('entries',[])]"
```

**預期路徑序列**：`POST /CoreAccount/.../CashDeposit/Execute` → `POST /CreditCard/.../Repayment/Execute`

---

### A2 核心入帳業務拒絕（E0024）

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000000001","sequenceNumber":"SEQE2EA20000001"}'
```

**預期**：`HTTP 200`、`status: 1`、`finalStatus: FAILED`、`message: 核心入帳失敗`、`errors[0].error_code: E0024`

---

### A3 信用卡還款拒絕 → Seata LIFO 自動回沖核心

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000000002","sequenceNumber":"SEQE2EA30000001"}'
```

**預期**：`HTTP 200`、`status: 1`、`finalStatus: ROLLED_BACK`、`message: 信用卡入帳失敗，已自動沖正核心入帳`、`errors[0].error_code: E0031`

**下游路徑驗證**：必須出現 `/CashDeposit/Rollback`（核心回沖）

```bash
curl -s "$MOCK/_mock/api/logs?limit=20" | grep -o '"/CoreAccount/[^"]*"' | sort -u
```

---

### A4 信用卡拒絕 + 核心回沖亦失敗（409 ROLLBACK_FAILED）

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000000003","sequenceNumber":"SEQE2EA40000001"}'
```

**預期**：`HTTP 409`、`X-Final-Http-Code: 409`、`finalStatus: ROLLBACK_FAILED`、`message` 非空、`errors` 為陣列

**自動開立異常工單驗證**（見 M1）

---

### A5 核心主機系統異常（HTTP 500）

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"999999999500","sequenceNumber":"SEQE2EA50000001"}'
```

**預期**：`HTTP 202`、`X-Final-Http-Code: 202`、`finalStatus: PENDING_RECONCILIATION`、`message` 非空

> 核心主機回應 HTTP 5xx 屬「結果不確定」，為避免誤判造成單邊帳，流程不直接判定失敗或回沖，
> 而是轉入待查證平帳佇列（`PENDING_RECONCILIATION`）並自動開立 `saga_exception_case`。

---

## 5. UN 逾時「先查證後補償」（U1 ~ U3）

### U1 信用卡 503 → 反查 SUCCESS → 直接收斂（免誤回沖）

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000000007","sequenceNumber":"SEQE2EUN0000007"}'
```

**預期**：`HTTP 200`、`finalStatus: SUCCESS`

**下游路徑驗證**：出現 `/Repayment/Query`，且 **不得** 出現 `/CashDeposit/Rollback`

```bash
curl -s "$MOCK/_mock/api/logs?limit=20" | grep -c "CashDeposit/Rollback"   # 期望 0
```

---

### U2 信用卡 503 → 反查 NOT_FOUND → 安全回沖

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000000008","sequenceNumber":"SEQE2EUN0000008"}'
```

**預期**：`HTTP 200`、`finalStatus: ROLLED_BACK`

**下游路徑驗證**：`/Repayment/Query` 與 `/CashDeposit/Rollback` **皆**出現

---

### U3 信用卡 503 → 反查亦 503 → 轉待查證平帳（HTTP 202）

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000000009","sequenceNumber":"SEQE2EUN0000009"}'
```

**預期**：`HTTP 202`、`X-Final-Http-Code: 202`、`finalStatus: PENDING_RECONCILIATION`、`message` 非空

**自動開立 `PENDING_RECONCILIATION` 工單驗證**（見 M1）

---

## 6. Child B 主動取消（B1 ~ B10）

> 取消流程一律使用 `operationType: "B"` 並帶入 `originalSequenceNumber`。
> 下列案例多需「先建立一筆成功的正向繳款」作為原交易。

### B1 主動取消成功

```bash
# Step 1：建立原交易
curl -s -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000010000","sequenceNumber":"SEQE2EB1ORIG001"}'
# → SUCCESS

# Step 2：發起取消
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"B","amount":"0000010000","sequenceNumber":"SEQE2EB1CANC001","originalSequenceNumber":"SEQE2EB1ORIG001"}'
```

**預期**：`HTTP 200`、`status: 0`、`finalStatus: CANCELLED`

---

### B2 原交易查無資料（HTTP 500 LOOKUP_FAILED）

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"B","amount":"0000010000","sequenceNumber":"SEQE2EB2CANC001","originalSequenceNumber":"NONEXISTORIG0001"}'
```

**預期**：`HTTP 500`、`X-Final-Http-Code: 500`、`finalStatus: LOOKUP_FAILED`

---

### B3 原交易非 SUCCESS（403 CANCEL_REJECTED）

```bash
# Step 1：建立一筆失敗的原交易（核心拒絕）
curl -s -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000000001","sequenceNumber":"SEQE2EB3FAIL001"}'
# → FAILED

# Step 2：對失敗交易發起取消
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"B","amount":"0000000001","sequenceNumber":"SEQE2EB3CANC001","originalSequenceNumber":"SEQE2EB3FAIL001"}'
```

**預期**：`HTTP 403`、`finalStatus: CANCEL_REJECTED`

---

### B4 重複取消（403 CANCEL_REJECTED，防併發雙重取消鎖）

```bash
# Step 1：原交易
curl -s -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000010000","sequenceNumber":"SEQE2EB4ORIG001"}'

# Step 2：第一次取消 → CANCELLED
curl -s -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"B","amount":"0000010000","sequenceNumber":"SEQE2EB4CANC001","originalSequenceNumber":"SEQE2EB4ORIG001"}'

# Step 3：第二次取消 → 403
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"B","amount":"0000010000","sequenceNumber":"SEQE2EB4CANC002","originalSequenceNumber":"SEQE2EB4ORIG001"}'
```

**預期**：Step 3 為 `HTTP 403`、`X-Final-Http-Code: 403`、`finalStatus: CANCEL_REJECTED`

---

### B5 取消時核心沖正失敗（200 CANCEL_FAILED，鎖自動釋放）

```bash
# Step 1：原交易
curl -s -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000000004","sequenceNumber":"SEQE2EB5ORIG001"}'

# Step 2：取消 → 核心 Rollback 失敗
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"B","amount":"0000000004","sequenceNumber":"SEQE2EB5CANC001","originalSequenceNumber":"SEQE2EB5ORIG001"}'
```

**預期**：`HTTP 200`、`finalStatus: CANCEL_FAILED`、`message: 核心沖正失敗`

---

### B6 信用卡沖銷失敗 → 呼叫獨立 `/CashDeposit/Restore` 還原核心（200 CANCEL_ROLLED_BACK）

```bash
# Step 1：原交易
curl -s -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000000005","sequenceNumber":"SEQE2EB6ORIG001"}'

# Step 2：取消 → 信用卡沖銷失敗 → 觸發 Restore 還原
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"B","amount":"0000000005","sequenceNumber":"SEQE2EB6CANC001","originalSequenceNumber":"SEQE2EB6ORIG001"}'
```

**預期**：`HTTP 200`、`finalStatus: CANCEL_ROLLED_BACK`、`message: 信用卡沖銷失敗，已自動回補核心沖正`

**下游路徑驗證**：補償呼叫的是 `/CashDeposit/Restore`（**不是**二次 `/CashDeposit/Rollback`）

```bash
curl -s "$MOCK/_mock/api/logs?limit=30" | grep -c "CashDeposit/Restore"   # 期望 ≥ 1
```

---

### B7 信用卡沖銷失敗 + 還原亦失敗（409 CANCEL_ROLLBACK_FAILED）

```bash
# Step 1：原交易
curl -s -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000000006","sequenceNumber":"SEQE2EB7ORIG001"}'

# Step 2：取消 → 沖銷失敗 + 還原失敗
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"B","amount":"0000000006","sequenceNumber":"SEQE2EB7CANC001","originalSequenceNumber":"SEQE2EB7ORIG001"}'
```

**預期**：`HTTP 409`、`X-Final-Http-Code: 409`、`finalStatus: CANCEL_ROLLBACK_FAILED`、`message` 非空；自動開立 `saga_exception_case`

---

### B8 取消金額與原交易不符（403 CANCEL_REJECTED, E0041）

```bash
# Step 1：原交易
curl -s -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000010000","sequenceNumber":"SEQE2EB8ORIG001"}'

# Step 2：取消時金額不同
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"B","amount":"0000099999","sequenceNumber":"SEQE2EB8BADAMT1","originalSequenceNumber":"SEQE2EB8ORIG001"}'
```

**預期**：`HTTP 403`、`finalStatus: CANCEL_REJECTED`、`errors[0].error_code: E0041`

---

### B9 跨營業日取消（403 CANCEL_REJECTED, E0043）

```bash
# Step 1：原交易（交易日 20260805）
curl -s -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000010000","sequenceNumber":"SEQE2EB9ORIG001"}'

# Step 2：取消（交易日 20260806）
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260806","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260806","paymentSourceCode":"2500P","operationType":"B","amount":"0000010000","sequenceNumber":"SEQE2EB9CROSSD1","originalSequenceNumber":"SEQE2EB9ORIG001"}'
```

**預期**：`HTTP 403`、`finalStatus: CANCEL_REJECTED`、`errors[0].error_code: E0043`

---

### B10 取消序號不得等於原序號（400 REJECTED_VALIDATION, E0006）

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"B","amount":"0000010000","sequenceNumber":"SEQE2EB10ORIG001","originalSequenceNumber":"SEQE2EB10ORIG001"}'
```

**預期**：`HTTP 400`、`errors[0].error_code: E0006`

---

## 7. 查詢 API（Q1 ~ Q2）

### Q1 單筆交易即時狀態查詢

```bash
curl -i "$BASE/Omni/$CARD/Repayment/SEQE2EA10000001"
```

**預期**：`HTTP 200`、`found: true`、`finalStatus: SUCCESS`、`businessKey: SEQE2EA10000001`

---

### Q2 查詢不存在的序號

```bash
curl -i "$BASE/Omni/$CARD/Repayment/SEQ_NOT_EXIST_999"
```

**預期**：`HTTP 404`、`finalStatus: NOT_FOUND`

---

## 8. 三態冪等重放（R1 ~ R2）

> 需 `X-Idempotency-Mode: replay` 標頭，或 feature 宣告 `businessKeyMode: idempotent-replay`。

### R1 同序號 + 同指紋 → 原樣重放

```bash
# 第一次
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -H "X-Idempotency-Mode: replay" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000010000","sequenceNumber":"SEQE2EREPLAY001"}'

# 第二次（同內容）→ 應見 X-Idempotent-Replay: true
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -H "X-Idempotency-Mode: replay" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000010000","sequenceNumber":"SEQE2EREPLAY001"}'
```

**預期**：第二次 `HTTP 200`、Header `X-Idempotent-Replay: true`、`finalStatus: SUCCESS`

---

### R2 同序號 + 不同金額指紋 → 409 IDEMPOTENCY_CONFLICT

```bash
curl -i -X POST "$BASE/Omni/$CARD/Repayment/Execute" \
  -H "Content-Type: application/json" \
  -H "X-Idempotency-Mode: replay" \
  -d '{"creditcardid":"4111222233334444","partyId":"A123456789","branchCode":"070","transactionDate":"20260805","transactionDateTime":"15061655","postingDayType":"A","postingDate":"20260805","paymentSourceCode":"2500P","operationType":"A","amount":"0000020000","sequenceNumber":"SEQE2EREPLAY001"}'
```

**預期**：`HTTP 409`、`finalStatus: IDEMPOTENCY_CONFLICT`

---

## 9. 治理與內部管理 API（M1 ~ M5）

> 需帶 `X-Internal-Token`（值 = `myhello.admin.internal-token`）。未帶時回 `401`。

### M1 異常工單查詢（驗證 A4 / U3 / B7 已自動開立工單）

```bash
# 未帶 Token → 401
curl -i "$BASE/internal/admin/cases"

# 帶 Token
curl -s "$BASE/internal/admin/cases?status=OPEN" -H "X-Internal-Token: $TOKEN"
```

**預期**：A4 產生 `exception_type=ROLLBACK_FAILED`、U3 產生 `PENDING_RECONCILIATION`、B7 產生 `CANCEL_ROLLBACK_FAILED`，且 `case_status=OPEN`

單筆查詢：

```bash
curl -s "$BASE/internal/admin/cases/<CASE_ID>" -H "X-Internal-Token: $TOKEN"
```

---

### M2 ~ M4 四眼覆核（Maker-Checker）

```bash
# M2：Maker 提交人工平帳
curl -i -X POST "$BASE/internal/admin/cases/<CASE_ID>/submit" \
  -H "Content-Type: application/json" \
  -H "X-Internal-Token: $TOKEN" \
  -d '{"action":"MANUAL_RECONCILE","makerId":"ops_alice","voucherNo":"VCH-20261124-01","note":"已於主機手工沖正"}'
```
**預期**：`HTTP 200`、`caseStatus: PENDING_APPROVAL`

```bash
# M3：同人自核 → 400（違反四眼原則）
curl -i -X POST "$BASE/internal/admin/cases/<CASE_ID>/approve" \
  -H "Content-Type: application/json" \
  -H "X-Internal-Token: $TOKEN" \
  -d '{"checkerId":"ops_alice"}'
```
**預期**：`HTTP 400`

```bash
# M4：另一位主管核准 → 200 WRITTEN_OFF
curl -i -X POST "$BASE/internal/admin/cases/<CASE_ID>/approve" \
  -H "Content-Type: application/json" \
  -H "X-Internal-Token: $TOKEN" \
  -d '{"checkerId":"ops_bob"}'
```
**預期**：`HTTP 200`、`caseStatus: WRITTEN_OFF`

其他可選處置動作（同一組 API）：

```bash
curl -i -X POST "$BASE/internal/admin/cases/<CASE_ID>/reject" \
  -H "Content-Type: application/json" -H "X-Internal-Token: $TOKEN" \
  -d '{"checkerId":"ops_bob","reason":"證據不足，退回補件"}'

curl -i -X POST "$BASE/internal/admin/cases/<CASE_ID>/reset-retry" \
  -H "Content-Type: application/json" -H "X-Internal-Token: $TOKEN" \
  -d '{"operatorId":"ops_alice","note":"重置恢復重試計數"}'

curl -i -X POST "$BASE/internal/admin/cases/<CASE_ID>/execute" \
  -H "Content-Type: application/json" -H "X-Internal-Token: $TOKEN" \
  -d '{"action":"COMPENSATE","operatorId":"ops_bob","note":"人工觸發補償"}'
```

---

### M5 特徵線上熱重載

```bash
curl -i -X POST "$BASE/internal/admin/features/reload" -H "X-Internal-Token: $TOKEN"
```

**預期**：`HTTP 200`、`reloaded: true`

特徵清單：

```bash
curl -s "$BASE/internal/admin/features" -H "X-Internal-Token: $TOKEN"
```

---

## 10. 對帳與稽核驗證（:8090）

### 10.1 查詢對帳稽核紀錄

```bash
curl -s "$RECON/api/reconciliation/records?size=20"
```

### 10.2 查詢單筆交易全鏈路 Trace

```bash
curl -s "$RECON/api/reconciliation/workflows/trace/SEQE2EA10000001"
```

### 10.3 Saga 步驟日誌（驗證 L3 根因透傳）

```bash
curl -s "$RECON/api/saga/journal/business-key/SEQE2EA40000001"
curl -s "$RECON/api/saga/journal/detailed/business-key/SEQE2EA40000001"
```

### 10.4 對帳 CSV 串流匯出

```bash
curl -s -o /tmp/reconciliation.csv -w "HTTP %{http_code}\n" "$RECON/reconciliation/export-csv"
```

### 10.5 異常處置中心 API（:8090 代理 :8080 內部面）

```bash
curl -s "$RECON/api/v1/console/exceptions"
curl -s "$RECON/api/v1/console/dashboard/overview"
curl -s "$RECON/api/v1/console/workbench/features"
```

### 10.6 Mock 主機流量檢視

```bash
curl -s "$MOCK/_mock/api/logs?limit=50"
curl -s "$MOCK/_mock/api/counters"
```

---

## 11. PII 個資保護與資料淨化驗證

### 11.1 L2 稽核紀錄應已遮罩（`A123****6789`）

```bash
curl -s "$RECON/api/reconciliation/records?size=5" | grep -o "A123[^\"]*" | sort -u
```

**預期**：僅出現 `A123****6789`，不得出現明文 `A123456789`

### 11.2 輸出資料不得含 Seata 內部欄位（`@type` / `_global_transaction_`）

```bash
curl -s "$RECON/api/reconciliation/records?size=5" | grep -c "@type\|_global_transaction_"
```

**預期**：`0`

---

## 12. 快速回歸腳本（一鍵跑完核心 12 案）

```bash
#!/usr/bin/env bash
set -u
BASE=http://localhost:8080
CARD=4111222233334444
pass=0; fail=0

assert() { # $1=label $2=expected_http $3=expected_finalStatus $4=payload
  local out code fs
  out="$(curl -s -i -m 60 -X POST "$BASE/Omni/$CARD/Repayment/Execute" -H 'Content-Type: application/json' -d "$4")"
  code="$(echo "$out" | head -n1 | awk '{print $2}')"
  fs="$(echo "$out" | grep -o '"finalStatus":"[A-Z_]*"' | head -1 | cut -d'"' -f4)"
  if [[ "$code" == "$2" && "$fs" == "$3" ]]; then
    echo "PASS  $1 (HTTP $code / $fs)"; pass=$((pass+1))
  else
    echo "FAIL  $1 (got HTTP $code / $fs, expect $2 / $3)"; fail=$((fail+1))
  fi
}

P() { echo "{\"creditcardid\":\"$CARD\",\"partyId\":\"A123456789\",\"branchCode\":\"070\",\"transactionDate\":\"20260805\",\"transactionDateTime\":\"15061655\",\"postingDayType\":\"A\",\"postingDate\":\"20260805\",\"paymentSourceCode\":\"2500P\",\"operationType\":\"$1\",\"amount\":\"$2\",\"sequenceNumber\":\"$3\",\"originalSequenceNumber\":$4}"; }

assert "A1  繳款成功"        200 SUCCESS              "$(P A 0000011758 SEQREG0000001 null)"
assert "A2  核心拒絕"        200 FAILED               "$(P A 0000000001 SEQREG0000002 null)"
assert "A3  CC拒絕→回沖"    200 ROLLED_BACK          "$(P A 0000000002 SEQREG0000003 null)"
assert "A4  回沖失敗"        409 ROLLBACK_FAILED      "$(P A 0000000003 SEQREG0000004 null)"
assert "A5  核心500"         202 PENDING_RECONCILIATION "$(P A 999999999500 SEQREG0000005 null)"
assert "U1  反查成功"        200 SUCCESS              "$(P A 0000000007 SEQREG0000007 null)"
assert "U2  反查查無"        200 ROLLED_BACK          "$(P A 0000000008 SEQREG0000008 null)"
assert "U3  反查逾時"        202 PENDING_RECONCILIATION "$(P A 0000000009 SEQREG0000009 null)"
assert "P1  非法 opType"     400 REJECTED_VALIDATION  "$(P Z 0000010000 SEQREG0000010 null)"
assert "P2  取消缺原序號"    400 REJECTED_VALIDATION  "$(P B 0000010000 SEQREG0000011 null)"
assert "B2  查無原交易"      500 LOOKUP_FAILED        "$(P B 0000010000 SEQREG0000012 \"NONEXISTORIG0001\")"

echo "----"
echo "PASS=$pass FAIL=$fail"
[[ $fail -eq 0 ]]
```

---

## 13. 終點狀態碼對照表（`AssembleOutputAndEnd`）

| finalStatus | HTTP | 說明 |
| :--- | :---: | :--- |
| `SUCCESS` / `CANCELLED` | 200 | 業務成功（`status=0`，省略 `message`/`errors`） |
| `FAILED` / `ROLLED_BACK` / `CANCEL_FAILED` / `CANCEL_ROLLED_BACK` | 200 | 業務失敗（保留完整診斷資訊） |
| `PENDING_RECONCILIATION` | 202 | 逾時且反查未果，已轉待查證平帳佇列 |
| `REJECTED_VALIDATION` | 400 | 輸入欄位格式錯誤或條件必填不符 |
| `CANCEL_REJECTED` / `IDEMPOTENT_REPLAY` | 403 | 取消資格不符或重複取消作業 |
| `ROLLBACK_FAILED` / `CANCEL_ROLLBACK_FAILED` / `DUPLICATE_BUSINESS_KEY` / `TRANSACTION_IN_PROGRESS` / `IDEMPOTENCY_CONFLICT` | 409 | 補償失敗或鍵衝突 |
| `LOOKUP_FAILED` | 500 | 原交易查無或底庫異常 |

> 回應標頭 `X-Final-Http-Code` 與 HTTP 狀態碼一致。

---

## 14. 相關文件

- [業務流程與系統架構規格書](omni_cash_transaction_business_process_spec.md)
- [E2E 驗證說明（整體機制）](../../../docs/E2E驗證說明.md)
- [安裝與操作手冊](../../../docs/myhello_platform_安裝與操作手冊.md)
