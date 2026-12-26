export const normalizedImportFields = [
  "date",
  "kind",
  "account",
  "amount",
  "currency",
  "merchant",
  "item_name",
  "category",
  "source",
  "target_account",
  "target_amount",
  "target_currency",
  "fee_account",
  "fee_amount",
  "fee_currency",
  "fee_category",
  "refund_reason",
  "refund_subtype",
  "refund_linked_record_id",
  "refund_linked_record_ids",
  "refund_excess_handling",
  "reason",
  "time_precision",
  "period_start",
  "period_end",
  "tags",
  "event",
  "source_label",
  "notes",
  "recurrence_choice",
  "recurrence_amount_mode",
  "recurrence_status",
  "recurrence_day",
  "recurrence_next",
  "recurrence_every",
] as const;

export type NormalizedImportField = (typeof normalizedImportFields)[number];

const aliases: Record<NormalizedImportField, string[]> = {
  date: ["date", "日期", "交易日期", "消費日期", "記帳日期", "日期時間", "交易時間", "time", "時間"],
  kind: ["kind", "type", "類型", "交易類型", "收支", "收支類型", "收支類別", "收支別", "收/支", "交易類別", "型態"],
  account: ["account", "帳戶", "原帳戶", "帳戶名稱", "付款帳戶", "支出帳戶", "扣款帳戶", "轉出帳戶", "付款(轉出)", "付款方式", "支付方式", "付款工具", "錢包", "資產", "wallet"],
  amount: ["amount", "金額", "消費金額", "交易金額", "總金額", "台幣金額", "新台幣金額", "價格", "價錢", "total", "price"],
  currency: ["currency", "幣別", "貨幣", "幣種"],
  merchant: ["merchant", "counterparty", "店家", "商家", "商店", "店名", "商家名稱", "商店名稱", "商家(公司)", "特店名稱", "對象", "地點", "payee"],
  item_name: ["item_name", "item", "名稱", "項目", "品項", "品名", "項目名稱", "摘要", "標題", "內容", "交易說明", "說明", "描述", "title", "description"],
  category: ["category", "分類", "種類", "類別", "主分類", "主類別", "大類", "分類名稱", "類別名稱"],
  source: ["source", "來源"],
  target_account: ["target_account", "transfer_account", "後帳戶", "轉入帳戶", "存入帳戶", "收款帳戶", "收款(轉入)"],
  target_amount: ["target_amount", "destination_amount", "目的金額"],
  target_currency: ["target_currency", "destination_currency", "目的幣別"],
  fee_account: ["fee_account", "手續費帳戶"],
  fee_amount: ["fee_amount", "手續費金額"],
  fee_currency: ["fee_currency", "手續費幣別"],
  fee_category: ["fee_category", "手續費分類"],
  refund_reason: ["refund_reason", "退款原因"],
  refund_subtype: ["refund_subtype", "退款類型"],
  refund_linked_record_id: ["refund_linked_record_id", "關聯支出"],
  refund_linked_record_ids: ["refund_linked_record_ids", "關聯支出清單"],
  refund_excess_handling: ["refund_excess_handling", "退款差額處理"],
  reason: ["reason", "原因"],
  time_precision: ["time_precision", "時間精度"],
  period_start: ["period_start", "統計開始"],
  period_end: ["period_end", "統計結束"],
  tags: ["tags", "標籤", "標記", "tag"],
  event: ["event", "事件", "專案", "project"],
  source_label: ["source_label", "來源標籤"],
  notes: ["notes", "note", "備註", "備注", "註解", "附註", "註記", "memo"],
  // Only our own export writes these, so they have no other names.
  recurrence_choice: ["recurrence_choice"],
  recurrence_amount_mode: ["recurrence_amount_mode"],
  recurrence_status: ["recurrence_status"],
  recurrence_day: ["recurrence_day"],
  recurrence_next: ["recurrence_next"],
  recurrence_every: ["recurrence_every"],
};

export type HeaderMappingResult = {
  mapping: Record<NormalizedImportField, string>;
  unmappedHeaders: string[];
  conflicts: string[];
};

function normalizedHeader(header: string): string {
  return header.normalize("NFKC").trim().toLocaleLowerCase().replace(/\s+/g, "_");
}

function fieldForHeader(header: string): NormalizedImportField | undefined {
  const normalized = normalizedHeader(header);
  return normalizedImportFields.find((field) => aliases[field].some((alias) => normalizedHeader(alias) === normalized));
}

/** Whether a first row could be the names of columns. */
export function countKnownHeaders(headers: readonly string[]): number {
  return headers.filter((header) => fieldForHeader(header)).length;
}

/** The place of a name among the ones a field goes by: the earlier, the plainer. */
function rankOf(field: NormalizedImportField, header: string): number {
  return aliases[field].findIndex((alias) => normalizedHeader(alias) === normalizedHeader(header));
}

export function mapImportHeaders(headers: string[]): HeaderMappingResult {
  const mapping = {} as Record<NormalizedImportField, string>;
  const unmappedHeaders: string[] = [];
  const conflicts: string[] = [];

  for (const header of headers) {
    const field = fieldForHeader(header);
    if (!field) {
      unmappedHeaders.push(header);
      continue;
    }

    if (mapping[field]) {
      conflicts.push(`Multiple columns map to ${field}: ${mapping[field]} and ${header}.`);
      // 日期 says more than 時間, whichever column comes first.
      if (rankOf(field, header) < rankOf(field, mapping[field])) mapping[field] = header;
      continue;
    }

    mapping[field] = header;
  }

  return { mapping, unmappedHeaders, conflicts };
}

export function mapImportRow(headers: string[], row: string[], mapping = mapImportHeaders(headers)): Partial<Record<NormalizedImportField, string>> {
  const normalized: Partial<Record<NormalizedImportField, string>> = {};

  for (const [index, header] of headers.entries()) {
    const field = Object.entries(mapping.mapping).find(([, sourceHeader]) => sourceHeader === header)?.[0] as NormalizedImportField | undefined;
    if (field) {
      normalized[field] = row[index]?.trim() ?? "";
    }
  }

  return normalized;
}
