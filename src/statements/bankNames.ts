/** What a bank is called in full, by the short name it is recognized under. */
const BANK_NAMES: Record<string, string> = { 台銀: "臺灣銀行", 中信: "中國信託", 合庫: "合作金庫", 一銀: "第一銀行", 彰銀: "彰化銀行", 土銀: "土地銀行", 遠銀: "遠東銀行", 台新: "台新銀行", 玉山: "玉山銀行", 國泰: "國泰世華", 富邦: "台北富邦", 永豐: "永豐銀行" };

export function bankTitle(bank: string): string {
  return BANK_NAMES[bank] ?? bank;
}
