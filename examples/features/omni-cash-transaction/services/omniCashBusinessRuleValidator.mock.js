/**
 * Feature-local mock bean & business rule validator plugin for `omni-cash-transaction`.
 * Mirrors `OmniCashBusinessRuleValidator.java` so `seata-mock` core stays feature-agnostic.
 */

function maskSensitiveString(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return raw;
  const len = trimmed.length;
  if (len <= 4) return '****';
  if (len <= 8) return trimmed.slice(0, 2) + '****' + trimmed.slice(len - 2);
  return trimmed.slice(0, 4) + '****' + trimmed.slice(len - 4);
}

function matchesPossiblyMasked(rawReq, storedOrig) {
  if (rawReq === storedOrig) return true;
  return maskSensitiveString(rawReq) === storedOrig;
}

function isStrictValidYyyyMmDd(raw) {
  if (!/^[0-9]{8}$/.test(raw)) return false;
  const year = Number(raw.slice(0, 4));
  const month = Number(raw.slice(4, 6));
  const day = Number(raw.slice(6, 8));
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

function validateOmniCashPreFlight(payload) {
  const errors = [];
  const opType = String(payload.operationType ?? '');
  const seqNo = String(payload.sequenceNumber ?? '').trim();
  const origRaw = payload.originalSequenceNumber;
  const hasOrig = origRaw !== undefined && origRaw !== null && String(origRaw).trim() !== '';
  const origSeqNo = hasOrig ? String(origRaw).trim() : '';

  if (opType === 'B' && !hasOrig) {
    errors.push({
      field: 'originalSequenceNumber',
      error_code: 'E0002',
      message: 'operationType=B 時 originalSequenceNumber 為必填',
    });
  } else if (opType === 'A' && hasOrig) {
    errors.push({
      field: 'originalSequenceNumber',
      error_code: 'E0002',
      message: 'operationType=A 時不得填寫 originalSequenceNumber',
    });
  }

  if (opType === 'B' && hasOrig && seqNo && seqNo === origSeqNo) {
    errors.push({
      field: 'originalSequenceNumber',
      error_code: 'E0006',
      message: '取消交易序號不得與原交易序號相同',
    });
  }

  const amountStr = payload.amount !== undefined && payload.amount !== null ? String(payload.amount).trim() : '';
  if (/^[0-9]+$/.test(amountStr)) {
    const parsedAmount = Number(amountStr);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      errors.push({
        field: 'amount',
        error_code: 'E0003',
        message: '交易金額不可為 0 或負數',
      });
    }
  }

  const txDate = String(payload.transactionDate ?? '').trim();
  const postDate = String(payload.postingDate ?? '').trim();
  const txOk = txDate ? isStrictValidYyyyMmDd(txDate) : false;
  const postOk = postDate ? isStrictValidYyyyMmDd(postDate) : false;

  if (txDate && !txOk) {
    errors.push({
      field: 'transactionDate',
      error_code: 'E0004',
      message: `transactionDate (${txDate}) 非有效西曆日期`,
    });
  }
  if (postDate && !postOk) {
    errors.push({
      field: 'postingDate',
      error_code: 'E0004',
      message: `postingDate (${postDate}) 非有效西曆日期`,
    });
  }
  if (txOk && postOk && postDate < txDate) {
    errors.push({
      field: 'postingDate',
      error_code: 'E0005',
      message: `入帳日 (${postDate}) 不可早於交易日 (${txDate})`,
    });
  }

  if (errors.some((e) => !e.error_code)) {
    errors.forEach((e) => {
      if (!e.error_code) e.error_code = 'E0001';
    });
  }
  return errors;
}

function validateCancellationMatch(req = {}, orig = {}) {
  const errors = [];
  if (!orig || orig.found !== true) {
    const msg = '查無原交易紀錄';
    return { valid: false, message: msg, errors: [{ error_code: 'E0044', message: msg }] };
  }
  if (orig.alreadyCancelled === true) {
    const msg = '原交易已完成或正在取消，禁止重複取消';
    return { valid: false, message: msg, errors: [{ error_code: 'E0044', message: msg }] };
  }
  if (orig.finalStatus !== 'SUCCESS') {
    const msg = `原交易狀態非 SUCCESS (${orig.finalStatus})，不得執行取消`;
    return { valid: false, message: msg, errors: [{ error_code: 'E0044', message: msg }] };
  }

  const origInput =
    orig.inputData && typeof orig.inputData === 'object' ? orig.inputData : orig;
  const origOpType = origInput.operationType ?? orig.operationType;
  if (origOpType && origOpType !== 'A') {
    const msg = '原交易非正向繳款 (operationType != A)，禁止取消';
    return { valid: false, message: msg, errors: [{ error_code: 'E0044', message: msg }] };
  }

  if (origInput.amount && req.amount && String(req.amount).trim() !== String(origInput.amount).trim()) {
    errors.push({
      error_code: 'E0041',
      message: `取消金額 (${req.amount}) 與原交易金額 (${origInput.amount}) 不符`,
    });
  }
  if (
    origInput.partyId &&
    req.partyId &&
    !matchesPossiblyMasked(String(req.partyId).trim(), String(origInput.partyId).trim())
  ) {
    errors.push({
      error_code: 'E0042',
      message: '取消交易身分證字號 (partyId) 與原交易不符',
    });
  }
  if (
    origInput.creditcardid &&
    req.creditcardid &&
    !matchesPossiblyMasked(String(req.creditcardid).trim(), String(origInput.creditcardid).trim())
  ) {
    errors.push({
      error_code: 'E0042',
      message: '取消交易信用卡號 (creditcardid) 與原交易不符',
    });
  }
  if (
    origInput.transactionDate &&
    req.transactionDate &&
    String(req.transactionDate).trim() !== String(origInput.transactionDate).trim()
  ) {
    errors.push({
      error_code: 'E0043',
      message: `跨營業日交易不得執行當日臨櫃取消 (原交易日=${origInput.transactionDate})`,
    });
  }

  if (errors.length > 0) {
    return { valid: false, message: errors[0].message, errors };
  }
  return { valid: true, message: '', errors: [] };
}

module.exports = {
  register(registry, beanCtx) {
    registry.register('omniCashBusinessRuleValidator', {
      validateCancellationMatch,
    });
    if (beanCtx && typeof beanCtx.registerBusinessRuleValidator === 'function') {
      beanCtx.registerBusinessRuleValidator('omni_cash_transaction', validateOmniCashPreFlight);
    }
  },
};
