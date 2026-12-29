import { expect, test } from "vitest";
import { walletIn } from "./wallets";

test.each([["街口支付扣款", "街口支付"], ["LINE Pay 付款", "LINE Pay"], ["全支付扣款", "全支付"], ["電子支付扣款", "電子支付"], ["悠遊付儲值", "悠遊付"]])("%s is the wallet %s", (name, wallet) => {
  expect(walletIn(name)).toBe(wallet);
});

test.each(["全聯", "街口牛肉麵", "全聯支付扣款", "王大同", "扣款", ""])("%s is no wallet", (name) => {
  expect(walletIn(name)).toBe("");
});
