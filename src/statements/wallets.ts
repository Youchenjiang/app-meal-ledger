// A wallet pays for something, but a bank statement does not say for what: every
// row reads 街口支付扣款. Its name is no shop, so nothing may be learned from it.
const WALLETS = new Set([
  "街口", "街口支付", "街口電支", "一卡通", "一卡通money", "悠遊付", "全支付", "全盈", "全盈+", "全盈pay", "全盈+pay", "全盈支付", "全盈+支付", "愛金卡", "icashpay",
  "linepay", "linepaymoney", "連加", "連加電支", "連加支付", "pi拍錢包", "pi錢包", "橘子支付", "歐付寶", "簡單付", "台灣pay", "電子支付", "applepay", "googlepay", "samsungpay",
]);
const HOW = /[\s*-]*(?:扣款|付款|儲值|交易|消費|扣帳)+$/u;

/** The wallet a name stands for, without the bank's word for the payment, or "". */
export function walletIn(name: string): string {
  const plain = name.trim().replace(HOW, "");
  return WALLETS.has(plain.toLocaleLowerCase().replace(/ /gu, "")) ? plain : "";
}
