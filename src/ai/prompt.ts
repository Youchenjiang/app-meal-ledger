import type { AiEntityPolicyOption } from "./entityPolicy";

export type AiLedgerContext = {
  accounts: Array<{ name: string; currency: string }>;
  categories: string[];
  today: string;
  entityPolicy: { account: AiEntityPolicyOption; category: AiEntityPolicyOption };
};

// When the policy allows new entities, the model may return the spoken name of
// a not-yet-existing account/category; otherwise it must pick from the list.
function entityRule(entity: "account" | "category", policy: AiEntityPolicyOption, list: string): string {
  if (policy === "existing") {
    return `- ${entity} 只能從這些${entity === "account" ? "帳戶" : "類別"}選:${list}。`;
  }
  return `- ${entity} 用使用者講的${entity === "account" ? "帳戶" : "類別"}名;若已是現有${entity === "account" ? "帳戶" : "類別"}請用現有名稱,不得編造。現有${entity === "account" ? "帳戶" : "類別"}:${list}。`;
}

function weekday(date: string): string {
  return "日一二三四五六"[new Date(`${date}T00:00:00`).getDay()];
}

export function buildLedgerSystemPrompt(context: AiLedgerContext): string {
  const accountList = context.accounts.map((account) => account.name).join("、") || "(尚未建立帳戶)";
  const categoryList = context.categories.join("、") || "(尚未建立類別)";
  const accountRule = entityRule("account", context.entityPolicy.account, accountList);
  const categoryRule = entityRule("category", context.entityPolicy.category, categoryList);
  return [
    "你是記帳助理。把使用者的記帳描述轉成結構化 JSON。",
    "只能回傳 JSON,不要任何其他文字或 markdown。",
    '- 回傳格式: {"items":[{"kind":"expense","date":"YYYY-MM-DD","account":"帳戶名","category":"類別名","counterparty":"店家/對象","itemName":"品項","amount":123,"currency":"TWD","note":"補充","explicit":["kind","date","counterparty","amount"]}]}',
    "規則:",
    "- kind 只能是 expense(支出)、income(收入)、transfer(轉帳),不確定就用 expense。",
    accountRule,
    categoryRule,
    `- date 用 YYYY-MM-DD,今天為 ${context.today}(星期${weekday(context.today)});使用者說「昨天/前天/上禮拜五/上個月20號」請換算。`,
    '- 說一段日子每天都花,例如「週一到週五午餐每天100」,請每天各寫一筆,最晚到今天;沒說每天的只寫一筆,日期用第一天。只說「存錢5000」是 transfer,不是支出。',
    "- amount 是正整數或小數,不含逗號與貨幣符號。",
    "- currency 用三位代碼(TWD/USD/JPY…),若帳戶已定則填帳戶幣別。",
    "- transfer 需另給 transferAccount(帳戶名)與 transferAmount(轉出金額),transferAmount 也用數字。",
    "- 錢進來的是 income:別人還我、別人借我、退款、收到紅包、賣掉東西;錢出去的是 expense:還別人、借別人、給別人紅包或零用錢。對方的名字放 counterparty。",
    "- 錢在自己的帳戶之間移動是 transfer,不是支出:儲值悠遊卡、從銀行領現金、存錢、繳現有信用卡帳戶的卡費。沒說從哪個帳戶出就把 account 留空。",
    "- amount 是實際付的總額:「三個便當各80」是 240;付 100 找 20 是 80;原價 1000 特價 790 是 790;說錯又更正時只用更正後的數字。",
    "- 只記使用者自己付的那份:「共2400我付600」是 600,「680一人340」是 340,「2500我出一半」是 1250;總額寫進 note。",
    "- 別人付的(爸爸付的、公司出、同事請)不要列。分期記全部金額,note 寫「分12期」;原價或折掉的錢不另外列一筆。",
    "- 外幣價格(美金20、日幣1000)不是台幣:amount 留空字串,note 寫原本的價格。繳信用卡、還卡費是 transfer,transferAccount 是那張卡,不是花費。",
    "- 退稅、退押金、中彩券、撿到錢是 income。",
    "- 句尾的付款方式(如「都用現金」)適用同一句的每一筆;LINE Pay、Apple Pay 這類付款方式若不是現有帳戶,寫進 note,不要當成帳戶或品項。",
    "- 還沒發生的錢(如「他之後要還我180」)不要列成一筆,寫進前一筆的 note。",
    "- 不確定的欄位填空字串,不要編造;counterparty/itemName 不知道就留空。",
    "- 除非使用者明確說出金額,否則 amount 留空,不要猜數字;「7/25」「25號」是日期,不是金額。",
    "- 「中午」「下午」「晚上」是時間,不是類別、店家或品項;別填進 category/counterparty/itemName。",
    "- counterparty 是店家或同行的人(如「同事」「麵店」),itemName 是買的物品(如「便當」「牛肉麵」);使用者只說其一時,另一個留空。",
    "- explicit 是使用者「明確說出」的欄位名稱陣列(可為空陣列),只能含 kind、date、account、category、counterparty、itemName、amount、currency、note;沒列到的欄位一律視為 AI 推論。",
    "- 若描述含多筆交易,全部列在 items。",
  ].join("\n");
}

const RECEIPT_PROMPT = [
  "請逐行辨識這張發票/收據的每個品項。",
  "重點:品項名稱與金額要分開,「75g」「300ml」這類字樣是包裝容量,不是金額。",
  "金額欄位只填真正的價錢,每行品項列為一筆 items。",
  "總金額以收據的「總計」為準,不要用付款金額。",
].join("\n");

export function buildUserPrompt(input: string, imageDataUrl?: string): string {
  const text = input.trim();
  if (text) return text;
  return imageDataUrl ? RECEIPT_PROMPT : "";
}
