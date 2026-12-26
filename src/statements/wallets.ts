// A wallet pays for something, but a bank statement does not say for what: every
// row reads 街口支付扣款. Its name is no shop, so nothing may be learned from it.
const WALLETS = /^(街口(?:支付|電支)?|line ?pay(?: ?money)?|連加(?:電支|支付)?|一卡通(?:money)?|悠遊付|全支付|全盈\+?(?:pay|支付)?|icash ?pay|愛金卡|pi ?(?:拍錢包|錢包)|橘子支付|歐付寶|簡單付|台灣 ?pay|電子支付|apple ?pay|google ?pay|samsung ?pay)$/iu;
const HOW = /[\s*-]*(?:扣款|付款|儲值|交易|消費|扣帳)+$/u;

/** The wallet a name stands for, without the bank's word for the payment, or "". */
export function walletIn(name: string): string {
  const plain = name.trim().replace(HOW, "");
  return WALLETS.test(plain) ? plain : "";
}
